"use client";

import { useCallback, useEffect, useRef, type PointerEvent as ReactPointerEvent } from "react";
import * as THREE from "three";
import {
  BAINTPALL_DEFAULT_MAP_ID,
  BAINTPALL_DEFAULT_MARKER_ID,
  BAINTPALL_EYE_HEIGHT,
  BAINTPALL_MAPS,
  BAINTPALL_MARKERS,
  BAINTPALL_MAX_PITCH,
  BAINTPALL_PLAYER_HEIGHT,
  BAINTPALL_PLAYER_RADIUS,
  getBaintpallPlayerColor,
  type BaintpallInput,
  type BaintpallMap,
  type BaintpallMapId,
  type BaintpallPlayer,
  type BaintpallShot,
  type BaintpallState,
} from "@/lib/baintpall";
import "./arena.css";

type Aim = Pick<BaintpallInput, "yaw" | "pitch">;

type Props = {
  state: BaintpallState;
  playerId: string;
  onInput: (input: BaintpallInput) => void;
  onFire: (aim: Aim) => void;
  shot: BaintpallShot | null;
  disabled?: boolean;
};

type AimPointer = {
  id: number;
  x: number;
  y: number;
  distance: number;
};

const MOVEMENT_KEYS = new Set(["KeyW", "KeyS", "KeyA", "KeyD"]);
const MOUSE_SENSITIVITY = 0.0025;
const TOUCH_SENSITIVITY = 0.005;
const FIRE_INTERVAL_MARGIN_MS = 16;
const MAX_SHOT_TRAILS = Math.max(...Object.values(BAINTPALL_MARKERS).map(({ rays }) => rays.length));

function buildArena(scene: THREE.Scene, map: BaintpallMap) {
  const { width, depth, wallHeight, cover } = map;
  const floorMaterial = new THREE.MeshLambertMaterial({ color: 0xf1f2f3 });
  const wallMaterial = new THREE.MeshLambertMaterial({ color: 0xfafafa });
  const coverMaterial = new THREE.MeshLambertMaterial({ color: 0xdde1e4 });

  function box(x: number, y: number, z: number, w: number, h: number, d: number, material: THREE.Material) {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), material);
    mesh.position.set(x, y, z);
    scene.add(mesh);
  }

  box(0, -0.08, 0, width + 0.82, 0.16, depth + 0.82, floorMaterial);
  for (const side of [-1, 1]) {
    box(side * (width / 2 + 0.2), wallHeight / 2, 0, 0.4, wallHeight, depth + 0.8, wallMaterial);
    box(0, wallHeight / 2, side * (depth / 2 + 0.2), width, wallHeight, 0.4, wallMaterial);
  }
  for (const block of cover) {
    box(block.x, block.height / 2, block.z, block.width, block.height, block.depth, coverMaterial);
  }

  const grid = new THREE.GridHelper(depth, Math.round(depth / 2), 0xdce1e5, 0xdce1e5);
  grid.scale.x = width / depth;
  grid.position.y = 0.012;
  scene.add(grid);
}

function makeAvatar(color: string) {
  const group = new THREE.Group();
  const bodyMaterial = new THREE.MeshLambertMaterial({ color });
  const bodyHeight = BAINTPALL_PLAYER_HEIGHT * 0.72;
  const body = new THREE.Mesh(
    new THREE.ConeGeometry(BAINTPALL_PLAYER_RADIUS, bodyHeight, 12),
    bodyMaterial,
  );
  body.position.y = bodyHeight / 2;

  const headRadius = 0.28;
  const head = new THREE.Mesh(
    new THREE.SphereGeometry(headRadius, 12, 8),
    new THREE.MeshLambertMaterial({ color: 0xfcfcfc }),
  );
  head.position.y = BAINTPALL_PLAYER_HEIGHT - headRadius;
  group.add(body, head);
  return { group, bodyMaterial, color };
}

function disposeScene(scene: THREE.Object3D) {
  const geometries = new Set<THREE.BufferGeometry>();
  const materials = new Set<THREE.Material>();
  scene.traverse((object) => {
    if (!(object instanceof THREE.Mesh || object instanceof THREE.Line)) return;
    geometries.add(object.geometry);
    for (const material of [object.material].flat()) materials.add(material);
  });
  for (const geometry of geometries) geometry.dispose();
  for (const material of materials) material.dispose();
}

function capturePointer(element: Element, id: number) {
  if (element.hasPointerCapture(id)) return;
  try {
    element.setPointerCapture(id);
  } catch {
    // Some browsers cancel a pointer before capture can complete.
  }
}

function Minimap({ map, mapId, state, player }: {
  map: BaintpallMap;
  mapId: BaintpallMapId;
  state: BaintpallState;
  player: BaintpallPlayer;
}) {
  const { width, depth, cover } = map;
  const horizontal = (x: number) => `${(x / width + 0.5) * 100}%`;
  const vertical = (z: number) => `${(z / depth + 0.5) * 100}%`;
  const teammates = state.mode === "teams" && player.team
    ? state.players.filter((seat) => seat.id !== player.id && seat.team === player.team && seat.alive && seat.connected && !seat.waiting)
    : [];

  return (
    <div className="baintpall-minimap" role="img" aria-label="Minikarte" data-testid="baintpall-minimap" data-map-id={mapId}
      style={{ aspectRatio: `${width} / ${depth}` }}>
      {cover.map(({ x, z, width: blockWidth, depth: blockDepth }, index) => (
        <span key={index} className="baintpall-minimap-cover" data-testid="baintpall-minimap-cover" style={{
          left: horizontal(x - blockWidth / 2),
          top: vertical(z - blockDepth / 2),
          width: `${blockWidth / width * 100}%`,
          height: `${blockDepth / depth * 100}%`,
        }} />
      ))}
      {[...teammates, player].map((seat) => {
        const own = seat.id === player.id;
        return (
          <span key={seat.id} className="baintpall-minimap-marker" data-testid="baintpall-minimap-marker" data-player-id={seat.id}
            data-marker={own ? "own" : "teammate"} style={{
              left: horizontal(seat.x),
              top: vertical(seat.z),
              color: own ? undefined : getBaintpallPlayerColor(state.mode, seat.team, 0),
            }}>
            {own && <span className="baintpall-minimap-heading" style={{ rotate: `${-seat.yaw}rad` }} />}
          </span>
        );
      })}
    </div>
  );
}

export function BaintpallArena({ state, playerId, onInput, onFire, shot, disabled = false }: Props) {
  const root = useRef<HTMLDivElement>(null);
  const surface = useRef<HTMLDivElement>(null);
  const player = state.players.find(({ id }) => id === playerId);
  const mapId = state.mapId ?? BAINTPALL_DEFAULT_MAP_ID;
  const map = BAINTPALL_MAPS[mapId];
  const marker = BAINTPALL_MARKERS[player?.markerId ?? BAINTPALL_DEFAULT_MARKER_ID];
  const running = state.phase === "playing" && !disabled && player?.connected === true && !player.waiting;
  const canPlay = running && player?.alive === true;
  const latest = useRef({ state, shot, canPlay, running, onInput, onFire, marker });
  const aim = useRef<Aim>({ yaw: player?.yaw ?? 0, pitch: player?.pitch ?? 0 });
  const keys = useRef(new Set<string>());
  const pad = useRef({ id: null as number | null, forward: 0, strafe: 0 });
  const touchAim = useRef<AimPointer | null>(null);
  const mouseDrag = useRef<AimPointer | null>(null);
  const mouseMode = useRef<"off" | "locked" | "drag">("off");
  const requestingLock = useRef(false);
  const heldFire = useRef<{ pointerId: number; interval: number } | null>(null);

  const publishInput = useCallback(() => {
    const input: BaintpallInput = { ...aim.current, forward: 0, strafe: 0 };
    if (latest.current.canPlay) {
      const pressed = (code: string) => Number(keys.current.has(code));
      input.forward = Math.sign(pad.current.forward + pressed("KeyW") - pressed("KeyS"));
      input.strafe = Math.sign(pad.current.strafe + pressed("KeyD") - pressed("KeyA"));
    }

    if (root.current) {
      root.current.dataset.forward = String(input.forward);
      root.current.dataset.strafe = String(input.strafe);
    }
    latest.current.onInput(input);
  }, []);

  const stopHeldFire = useCallback((pointerId?: number) => {
    if (!heldFire.current || (pointerId !== undefined && heldFire.current.pointerId !== pointerId)) return;
    window.clearInterval(heldFire.current.interval);
    heldFire.current = null;
  }, []);

  const clearInput = useCallback(() => {
    keys.current.clear();
    pad.current = { id: null, forward: 0, strafe: 0 };
    touchAim.current = null;
    mouseDrag.current = null;
    stopHeldFire();
    publishInput();
  }, [publishInput, stopHeldFire]);

  const look = useCallback((dx: number, dy: number, sensitivity: number) => {
    if (!latest.current.canPlay) return;
    aim.current.yaw = THREE.MathUtils.euclideanModulo(aim.current.yaw - dx * sensitivity + Math.PI, Math.PI * 2) - Math.PI;
    aim.current.pitch = THREE.MathUtils.clamp(aim.current.pitch - dy * sensitivity, -BAINTPALL_MAX_PITCH, BAINTPALL_MAX_PITCH);
    publishInput();
  }, [publishInput]);

  const fire = useCallback(() => {
    if (latest.current.canPlay) latest.current.onFire({ ...aim.current });
  }, []);

  const beginFire = useCallback((pointerId: number) => {
    if (!latest.current.canPlay || heldFire.current) return;
    fire();
    const { automatic, cooldownMs } = latest.current.marker;
    if (automatic) {
      // Leave one frame for browser scheduling and transport jitter.
      heldFire.current = { pointerId, interval: window.setInterval(fire, cooldownMs + FIRE_INTERVAL_MARGIN_MS) };
    }
  }, [fire]);

  const setMouseMode = useCallback((mode: typeof mouseMode.current) => {
    mouseMode.current = mode;
    if (root.current) root.current.dataset.mouseMode = mode;
  }, []);

  useEffect(() => {
    const previous = latest.current;
    latest.current = { state, shot, canPlay, running, onInput, onFire, marker };
    if (canPlay && !previous.canPlay && player) {
      aim.current = { yaw: player.yaw, pitch: player.pitch };
      publishInput();
    }
    if (!canPlay && previous.canPlay) clearInput();
    if (!running && previous.running) {
      if (root.current && document.pointerLockElement === root.current) document.exitPointerLock();
      setMouseMode("off");
    }
  }, [canPlay, clearInput, marker, onFire, onInput, player, publishInput, running, setMouseMode, shot, state]);

  useEffect(() => {
    const element = root.current;
    const container = surface.current;
    if (!element || !container) return;

    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: "low-power" });
    } catch {
      element.dataset.graphics = "unavailable";
      return;
    }

    const scene = new THREE.Scene();
    const diagonal = Math.hypot(map.width, map.depth);
    scene.background = new THREE.Color(0xe6edf1);
    scene.fog = new THREE.Fog(0xe6edf1, Math.max(21, diagonal * 0.5), Math.max(46, diagonal + 3));
    scene.add(new THREE.HemisphereLight(0xffffff, 0x8d969f, 2.2));
    const sun = new THREE.DirectionalLight(0xffffff, 1.4);
    sun.position.set(-7, 12, 5);
    scene.add(sun);
    buildArena(scene, map);

    const camera = new THREE.PerspectiveCamera(65, 1, 0.035, Math.max(55, diagonal + 6));
    const avatars = new Map<string, ReturnType<typeof makeAvatar>>();
    const tracePositions = new THREE.BufferAttribute(new Float32Array(MAX_SHOT_TRAILS * 6), 3);
    const trace = new THREE.LineSegments(
      new THREE.BufferGeometry().setAttribute("position", tracePositions),
      new THREE.LineBasicMaterial({ color: 0xf36c44 }),
    );
    trace.visible = false;
    trace.frustumCulled = false;
    scene.add(trace);
    const paint = new THREE.InstancedMesh(
      new THREE.SphereGeometry(0.13, 8, 6),
      new THREE.MeshBasicMaterial({ color: 0xf36c44 }),
      MAX_SHOT_TRAILS,
    );
    paint.visible = false;
    paint.frustumCulled = false;
    scene.add(paint);
    const impact = new THREE.Object3D();

    const resize = () => {
      const { clientWidth, clientHeight } = container;
      if (clientWidth === 0 || clientHeight === 0) return;
      camera.aspect = clientWidth / clientHeight;
      camera.fov = camera.aspect < 0.9 ? 77 : 65;
      camera.updateProjectionMatrix();
      renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.5, Math.sqrt(1_400_000 / (clientWidth * clientHeight))));
      renderer.setSize(clientWidth, clientHeight, false);
    };

    const unavailable = () => {
      element.dataset.graphics = "unavailable";
      if (document.pointerLockElement === element) document.exitPointerLock();
      setMouseMode("off");
      clearInput();
    };
    const ready = () => { element.dataset.graphics = "ready"; };
    renderer.domElement.addEventListener("webglcontextlost", unavailable);
    renderer.domElement.addEventListener("webglcontextrestored", ready);
    container.appendChild(renderer.domElement);
    resize();
    ready();
    const observer = new ResizeObserver(resize);
    observer.observe(container);

    let previousTime = 0;
    let hasCameraPosition = false;
    let renderedShot: BaintpallShot | null = null;
    let shotAt = -Infinity;
    let raf = 0;

    function frame(now: number) {
      const seconds = Math.min((now - previousTime) / 1000, 0.05);
      const blend = 1 - Math.exp(-23 * seconds);
      previousTime = now;
      const snapshot = latest.current.state;
      const activePlayers = new Set<string>();
      for (const [index, seat] of snapshot.players.entries()) {
        if (seat.id === playerId) {
          const deltaX = seat.x - camera.position.x;
          const deltaZ = seat.z - camera.position.z;
          const snap = !hasCameraPosition || deltaX * deltaX + deltaZ * deltaZ > 9;
          camera.position.set(camera.position.x + deltaX * (snap ? 1 : blend), BAINTPALL_EYE_HEIGHT,
            camera.position.z + deltaZ * (snap ? 1 : blend));
          camera.rotation.set(aim.current.pitch, aim.current.yaw, 0, "YXZ");
          hasCameraPosition = true;
          continue;
        }

        if (seat.waiting) continue;
        activePlayers.add(seat.id);
        const color = getBaintpallPlayerColor(snapshot.mode, seat.team, index);
        let avatar = avatars.get(seat.id);
        if (!avatar) {
          avatar = makeAvatar(color);
          avatar.group.position.set(seat.x, 0, seat.z);
          avatars.set(seat.id, avatar);
          scene.add(avatar.group);
        } else if (avatar.color !== color) {
          avatar.bodyMaterial.color.set(color);
          avatar.color = color;
        }
        const { group } = avatar;
        const dx = seat.x - group.position.x;
        const dz = seat.z - group.position.z;
        const fraction = !group.visible || dx * dx + dz * dz > 9 ? 1 : blend;
        group.position.x += dx * fraction;
        group.position.z += dz * fraction;
        group.visible = seat.alive && seat.connected;
      }
      for (const [id, { group }] of avatars) {
        if (activePlayers.has(id)) continue;
        scene.remove(group);
        disposeScene(group);
        avatars.delete(id);
      }

      const shot = latest.current.shot;
      if (shot && shot !== renderedShot) {
        renderedShot = shot;
        shotAt = now;
        const { from } = shot;
        const trails = [shot, ...(shot.trails ?? [])].slice(0, MAX_SHOT_TRAILS);
        for (const [index, { to, hit }] of trails.entries()) {
          tracePositions.setXYZ(index * 2, from.x, from.y, from.z);
          tracePositions.setXYZ(index * 2 + 1, to.x, to.y, to.z);
          impact.position.set(to.x, to.y, to.z);
          impact.scale.setScalar(hit ? 1.65 : 0.68);
          impact.updateMatrix();
          paint.setMatrixAt(index, impact.matrix);
        }
        tracePositions.needsUpdate = true;
        trace.geometry.setDrawRange(0, trails.length * 2);
        paint.count = trails.length;
        paint.instanceMatrix.needsUpdate = true;
      }
      trace.visible = now - shotAt < 95;
      paint.visible = now - shotAt < 225;
      renderer.render(scene, camera);
      raf = requestAnimationFrame(frame);
    }
    raf = requestAnimationFrame(frame);

    return () => {
      cancelAnimationFrame(raf);
      observer.disconnect();
      renderer.domElement.removeEventListener("webglcontextlost", unavailable);
      renderer.domElement.removeEventListener("webglcontextrestored", ready);
      renderer.domElement.remove();
      paint.dispose();
      disposeScene(scene);
      renderer.dispose();
    };
  }, [clearInput, map, playerId, setMouseMode]);

  useEffect(() => {
    const element = root.current;
    if (!element) return;

    function handleLockChange() {
      if (document.pointerLockElement === element) {
        requestingLock.current = false;
        if (latest.current.running) setMouseMode("locked");
        else document.exitPointerLock();
      } else if (mouseMode.current === "locked") {
        setMouseMode("off");
        clearInput();
      }
    }

    function handleLockError() {
      if (!requestingLock.current) return;
      requestingLock.current = false;
      if (latest.current.running) setMouseMode("drag");
    }

    function handleKeyDown(event: KeyboardEvent) {
      if (event.code === "Escape" && mouseMode.current === "drag") {
        setMouseMode("off");
        clearInput();
        return;
      }
      if (!latest.current.canPlay || mouseMode.current === "off" || !MOVEMENT_KEYS.has(event.code)) return;
      event.preventDefault();
      if (!keys.current.has(event.code)) {
        keys.current.add(event.code);
        publishInput();
      }
    }

    function handleKeyUp(event: KeyboardEvent) {
      if (keys.current.delete(event.code)) publishInput();
    }

    function handleMouseMove(event: MouseEvent) {
      if (document.pointerLockElement === element) look(event.movementX, event.movementY, MOUSE_SENSITIVITY);
    }

    function handleMouseDown(event: PointerEvent) {
      if (document.pointerLockElement === element && event.pointerType === "mouse" && event.button === 0) beginFire(event.pointerId);
    }

    function handlePointerRelease(event: PointerEvent) {
      stopHeldFire(event.pointerId);
    }

    function handleVisibility() {
      if (document.hidden) clearInput();
    }

    document.addEventListener("pointerlockchange", handleLockChange);
    document.addEventListener("pointerlockerror", handleLockError);
    document.addEventListener("mousemove", handleMouseMove);
    document.addEventListener("pointerdown", handleMouseDown);
    document.addEventListener("pointerup", handlePointerRelease);
    document.addEventListener("pointercancel", handlePointerRelease);
    document.addEventListener("visibilitychange", handleVisibility);
    window.addEventListener("keydown", handleKeyDown);
    window.addEventListener("keyup", handleKeyUp);
    window.addEventListener("blur", clearInput);
    window.addEventListener("orientationchange", clearInput);
    return () => {
      document.removeEventListener("pointerlockchange", handleLockChange);
      document.removeEventListener("pointerlockerror", handleLockError);
      document.removeEventListener("mousemove", handleMouseMove);
      document.removeEventListener("pointerdown", handleMouseDown);
      document.removeEventListener("pointerup", handlePointerRelease);
      document.removeEventListener("pointercancel", handlePointerRelease);
      document.removeEventListener("visibilitychange", handleVisibility);
      window.removeEventListener("keydown", handleKeyDown);
      window.removeEventListener("keyup", handleKeyUp);
      window.removeEventListener("blur", clearInput);
      window.removeEventListener("orientationchange", clearInput);
      if (document.pointerLockElement === element) document.exitPointerLock();
      clearInput();
    };
  }, [beginFire, clearInput, look, publishInput, setMouseMode, stopHeldFire]);

  function enableMouse() {
    const element = root.current;
    if (!element || !latest.current.canPlay) return;
    const fallbackToDrag = () => {
      requestingLock.current = false;
      if (latest.current.running) setMouseMode("drag");
    };
    if (!element.requestPointerLock) {
      fallbackToDrag();
      return;
    }
    requestingLock.current = true;
    try {
      void Promise.resolve(element.requestPointerLock()).catch(fallbackToDrag);
    } catch {
      fallbackToDrag();
    }
  }

  function updatePad(event: ReactPointerEvent<HTMLDivElement>) {
    if (pad.current.id !== event.pointerId) return;
    const bounds = event.currentTarget.getBoundingClientRect();
    const x = (event.clientX - bounds.left - bounds.width / 2) / (bounds.width / 2);
    const y = (event.clientY - bounds.top - bounds.height / 2) / (bounds.height / 2);
    const strafe = Math.abs(x) > Math.max(0.19, Math.abs(y) * 0.52) ? Math.sign(x) : 0;
    const forward = Math.abs(y) > Math.max(0.19, Math.abs(x) * 0.52) ? -Math.sign(y) : 0;
    if (forward !== pad.current.forward || strafe !== pad.current.strafe) {
      pad.current.forward = forward;
      pad.current.strafe = strafe;
      publishInput();
    }
  }

  function holdPad(event: ReactPointerEvent<HTMLDivElement>) {
    if (!canPlay || pad.current.id !== null || event.button !== 0) return;
    pad.current.id = event.pointerId;
    capturePointer(event.currentTarget, event.pointerId);
    updatePad(event);
  }

  function releasePad(event: ReactPointerEvent<HTMLDivElement>) {
    if (pad.current.id !== event.pointerId) return;
    if (event.type === "lostpointercapture" && event.target !== event.currentTarget) return;
    pad.current = { id: null, forward: 0, strafe: 0 };
    publishInput();
  }

  function beginTouchAim(event: ReactPointerEvent<HTMLElement>, shoot: boolean) {
    if (!canPlay || touchAim.current || event.button !== 0) return;
    touchAim.current = { id: event.pointerId, x: event.clientX, y: event.clientY, distance: 0 };
    capturePointer(event.currentTarget, event.pointerId);
    if (shoot) beginFire(event.pointerId);
  }

  function moveAimPointer(event: ReactPointerEvent<HTMLElement>, pointer: AimPointer | null, sensitivity: number) {
    if (!pointer || pointer.id !== event.pointerId) return;
    const dx = event.clientX - pointer.x;
    const dy = event.clientY - pointer.y;
    pointer.x = event.clientX;
    pointer.y = event.clientY;
    pointer.distance += Math.abs(dx) + Math.abs(dy);
    look(dx, dy, sensitivity);
  }

  function releaseTouchAim(event: ReactPointerEvent<HTMLElement>) {
    if (touchAim.current?.id !== event.pointerId) return;
    touchAim.current = null;
    stopHeldFire(event.pointerId);
  }

  function beginMouseDrag(event: ReactPointerEvent<HTMLDivElement>) {
    if (!canPlay || mouseMode.current !== "drag" || event.pointerType !== "mouse" || event.button !== 0) return;
    mouseDrag.current = { id: event.pointerId, x: event.clientX, y: event.clientY, distance: 0 };
    capturePointer(event.currentTarget, event.pointerId);
    if (marker.automatic) beginFire(event.pointerId);
  }

  function releaseMouseDrag(event: ReactPointerEvent<HTMLDivElement>) {
    if (mouseDrag.current?.id !== event.pointerId) return;
    const click = event.type === "pointerup" && mouseDrag.current.distance < 5;
    mouseDrag.current = null;
    stopHeldFire(event.pointerId);
    if (click && !marker.automatic) fire();
  }

  return (
    <div
      ref={root}
      className="baintpall-arena"
      role="region"
      aria-label="3D-Arena"
      data-playing={canPlay}
      onContextMenu={(event) => event.preventDefault()}
    >
      <div
        ref={surface}
        className="baintpall-arena-surface"
        onPointerDown={beginMouseDrag}
        onPointerMove={(event) => moveAimPointer(event, mouseDrag.current, MOUSE_SENSITIVITY)}
        onPointerUp={releaseMouseDrag}
        onPointerCancel={releaseMouseDrag}
        onLostPointerCapture={releaseMouseDrag}
      />
      <div className="baintpall-reticle" aria-hidden="true" />
      {player && <Minimap map={map} mapId={mapId} state={state} player={player} />}
      <div className="baintpall-graphics-error" role="status">
        Die 3D-Ansicht benötigt WebGL 2. Öffne Baintpall in einem Browser mit verfügbarer Grafikbeschleunigung.
      </div>
      {running && (
        <>
          <div className="baintpall-mouse-entry">
            <button type="button" onClick={enableMouse} disabled={!canPlay}>Maussteuerung aktivieren</button>
            <small>WASD · Maus · Esc zum Lösen</small>
          </div>
          <small className="baintpall-drag-hint">Ziehen zum Zielen · Klick zum Feuern · Esc zum Lösen</small>
          <div
            className="baintpall-touch-look"
            aria-label="Umsehen"
            role="group"
            onPointerDown={(event) => beginTouchAim(event, false)}
            onPointerMove={(event) => moveAimPointer(event, touchAim.current, TOUCH_SENSITIVITY)}
            onPointerUp={releaseTouchAim}
            onPointerCancel={releaseTouchAim}
            onLostPointerCapture={releaseTouchAim}
          >
            <small>Wischen zum Zielen</small>
          </div>
          <div
            className="baintpall-dpad"
            role="group"
            aria-label="Steuerkreuz"
            onPointerDown={holdPad}
            onPointerMove={updatePad}
            onPointerUp={releasePad}
            onPointerCancel={releasePad}
            onLostPointerCapture={releasePad}
          >
            <button type="button" data-direction="up" aria-label="Vorwärts" tabIndex={-1}>▲</button>
            <button type="button" data-direction="left" aria-label="Links" tabIndex={-1}>◀</button>
            <span aria-hidden="true" />
            <button type="button" data-direction="right" aria-label="Rechts" tabIndex={-1}>▶</button>
            <button type="button" data-direction="down" aria-label="Rückwärts" tabIndex={-1}>▼</button>
          </div>
          <button
            type="button"
            className="baintpall-touch-fire"
            onPointerDown={(event) => beginTouchAim(event, true)}
            onPointerMove={(event) => moveAimPointer(event, touchAim.current, TOUCH_SENSITIVITY)}
            onPointerUp={releaseTouchAim}
            onPointerCancel={releaseTouchAim}
            onLostPointerCapture={releaseTouchAim}
            onClick={(event) => { if (event.detail === 0) fire(); }}
          >
            Feuern
          </button>
        </>
      )}
    </div>
  );
}
