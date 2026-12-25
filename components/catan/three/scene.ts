import * as THREE from "three";
import type { CatanBuildingStyle, CatanShipStyle } from "@/lib/catan-rewards";
import type { CatanView } from "@/lib/catan";
import type { IslandTime } from "@/lib/catan-time-of-day";
import { lightIsland } from "./daylight";
import type { AmbientKind } from "@/lib/catan-ambient";
import type { BoardCameraFrame, islandProjection } from "@/lib/catan-camera";
import { constructionBatch, CONSTRUCTION_BUILDING_MS, CONSTRUCTION_ROAD_MS } from "@/lib/catan-construction";
import { catanPresentationBatch, robberMarkerOffset } from "@/lib/catan-presentation";
import { BOARD_ROBBER_TRAVEL_MS } from "../board-effects";
import { makeAmbient, visibleIsland } from "./ambient";
import { makeBuildingPreview, makePieces, setBuildingOutline } from "./pieces";
import { makeTerrain } from "./terrain";
import { makeSea } from "./sea";
import { makeTimeScenery } from "./time-scenery";
import { makeNightLighting } from "./night-lights";
import { makeMines } from "./mines";
import { makeOasis } from "./oasis";
import { makeFieldLights } from "./field-lights";

export type SceneFrame = { width: number; height: number; centerX: number; centerY: number };
export type SceneState = {
  game: CatanView;
  time: IslandTime;
  baseline: number;
  shipStyle?: CatanShipStyle;
  buildingStyle?: CatanBuildingStyle;
  menuOpen?: boolean;
  preview: { id: number; kind: "city" | "settlement" } | null;
  ambient: boolean;
  water: boolean;
  visible: boolean;
  previewKind?: AmbientKind;
  previewAtmosphere?: boolean;
};
export type IslandScene = {
  canvas: HTMLCanvasElement;
  sync: (state: SceneState) => void;
  paint: (frame: BoardCameraFrame, projection: ReturnType<typeof islandProjection>, layout: SceneFrame) => void;
  dispose: () => void;
};

function release(group: THREE.Object3D) {
  group.removeFromParent();
  const resources = new Set<{ dispose(): void }>();
  group.traverse(object => {
    if (object instanceof THREE.InstancedMesh) resources.add(object);
    if (object instanceof THREE.Mesh || object instanceof THREE.Points || object instanceof THREE.Line || object instanceof THREE.Sprite) {
      // A batch owns its geometry and the instance transform textures.
      resources.add(object instanceof THREE.BatchedMesh ? object : object.geometry);
      for (const material of Array.isArray(object.material) ? object.material : [object.material]) {
        resources.add(material);
        for (const value of Object.values(material)) if (value instanceof THREE.Texture) resources.add(value);
      }
    }
  });
  for (const resource of resources) resource.dispose();
}

function pieceKey({ board, robberHex, players }: CatanView) {
  return JSON.stringify([robberHex, players.map(p => p.color), board.vertices.filter(v => v.owner).map(v => [v.id,v.building,v.owner]),
    board.edges.filter(e => e.owner).map(e => [e.id,e.owner])]);
}

export async function createIslandScene(game: CatanView, winter: boolean, detailed: boolean, signal: AbortSignal,
  onFailure: (unsupported: boolean) => void): Promise<IslandScene | null> {
  const world = new THREE.Scene();
  const ground = await makeTerrain(game, winter, detailed, signal);
  world.add(ground);
  if (signal.aborted) {
    release(world);
    return null;
  }
  const sea = makeSea(game.board, winter, detailed);
  const mines = makeMines(ground.mines, winter, detailed);
  const fields = makeFieldLights(ground.fieldSites, winter, detailed);
  world.add(sea.surface, mines.group, fields.group);
  const oasis = ground.oasis && makeOasis(ground.oasis, winter, detailed);
  if (oasis) world.add(oasis.group);
  // Wait for downloads before allocating another graphics context. A cancelled
  // view change can otherwise exhaust the browser's context limit on slow links.
  const canvas = document.createElement("canvas");
  const gl = canvas.getContext("webgl2", { alpha: false, antialias: detailed, powerPreference: detailed ? "default" : "low-power" });
  if (!gl || gl.isContextLost()) {
    release(world);
    onFailure(!gl);
    return null;
  }
  const lose = () => gl.getExtension("WEBGL_lose_context")?.loseContext();
  const renderer = new THREE.WebGLRenderer({ canvas, context: gl, antialias: detailed });
  renderer.shadowMap.enabled = detailed;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  renderer.shadowMap.autoUpdate = false;
  const camera = new THREE.OrthographicCamera(-1,1,1,-1,.1,24000);
  const outlineOffsets = new THREE.Vector4();
  const antialias = gl.getContextAttributes()?.antialias;
  const twilight = { value: 0 };
  const night = makeNightLighting(game.board, detailed);
  Object.assign(sea.surface.material.uniforms, night.uniforms);
  const sun = new THREE.DirectionalLight();
  sun.castShadow = detailed;
  const area = game.board.hexes.length > 29 ? 440 : 356;
  Object.assign(sun.shadow.camera, { left: -area, right: area, top: area, bottom: -area, near: 10, far: 1500 });
  sun.shadow.camera.updateProjectionMatrix();
  sun.shadow.mapSize.setScalar(window.matchMedia("(max-width: 639px)").matches ? 1024 : 1536);
  sun.shadow.bias = -.00025;
  sun.shadow.normalBias = .44;
  sun.shadow.radius = 1.4;
  const sky = new THREE.HemisphereLight();
  world.add(sun, sky);

  const motion = window.matchMedia("(prefers-reduced-motion: reduce)");
  let parts: ReturnType<typeof makePieces> | undefined;
  let preview: THREE.Group | undefined;
  let life: ReturnType<typeof makeAmbient> | undefined;
  let scenery: ReturnType<typeof makeTimeScenery> | undefined;
  let viewport: ReturnType<typeof visibleIsland> | undefined;
  let snapshot: SceneState | undefined;
  let signature = "";
  let stopped = false, positioned = false, frame = 0, last = 0, elapsed = 0;
  let shadowTime = 0;
  let dirty = true;
  let lastView = "";
  const effects: Array<(time: number) => boolean> = [];

  function animateMove(previous: CatanView, next: CatanView) {
    if (motion.matches || document.hidden) return;
    const start = performance.now();
    for (const item of constructionBatch(previous,next)?.events ?? []) {
      const road = item.kind === "road";
      const part = parts?.getObjectByName((road ? "edge-" : "vertex-") + item.position);
      if (!part) continue;
      const axis = road ? "x" : "y";
      const full = part.scale[axis];
      effects.push(now => {
        const t = Math.min(1, (now-start)/(road ? CONSTRUCTION_ROAD_MS : CONSTRUCTION_BUILDING_MS));
        part.scale[axis] = full * (1 - .98 * Math.pow(1-t,3));
        return t < 1;
      });
    }
    const move = catanPresentationBatch(previous,next)?.robber;
    const robber = parts?.getObjectByName("robber");
    if (move && robber) {
      const first = previous.board.hexes[move.fromHex];
      const origin = new THREE.Vector3(first.x,0,first.y+robberMarkerOffset(first.number));
      const target = robber.position.clone();
      effects.push(now => {
        const t = Math.min(1, (now-start)/BOARD_ROBBER_TRAVEL_MS);
        robber.position.lerpVectors(origin,target,t*t*(3-2*t));
        robber.position.y += 52*Math.sin(Math.PI*t);
        return t < 1;
      });
    }
  }
  function paused() {
    return document.hidden || !snapshot?.visible || stopped || !positioned;
  }
  function render(now: number) {
    if (paused() || !snapshot) return;
    const animated = !motion.matches && (snapshot.ambient || snapshot.water);
    const delta = last ? Math.min(.09,Math.max(0,now-last)/1000) : 0;
    last = now;
    if (animated) {
      elapsed += delta;
      if (snapshot.ambient) {
        life?.update(elapsed, effects.length > 0, viewport, snapshot.menuOpen);
        mines.update(elapsed);
        if (fields.group.visible) fields.update(elapsed);
        if (oasis?.group.visible) oasis.update(elapsed, snapshot.water);
        scenery?.update(elapsed);
      }
      if (snapshot.water) sea.phase.value += delta * 1.3;
    }
    parts?.updateCities(animated && snapshot.ambient && !snapshot.menuOpen ? elapsed : null);
    parts?.updateHarbors(animated && snapshot.ambient && snapshot.water ? elapsed : null);
    const refreshShadows = effects.length > 0 || (animated && snapshot.ambient && now - shadowTime > (detailed ? 200 : 400));
    if (refreshShadows) {
      renderer.shadowMap.needsUpdate = detailed;
      shadowTime = now;
    }
    for (let i=effects.length-1; i>=0; i--) {
      if (!effects[i](motion.matches ? Infinity : now)) effects.splice(i,1);
    }
    if (snapshot.time === "night" && (dirty || refreshShadows)) night.render(renderer, world);
    renderer.render(world, camera);
    dirty = false;
    if (!frame && (animated || effects.length)) frame = requestAnimationFrame(tick);
  }
  function tick(now: number) {
    frame = 0;
    if (paused()) return;
    if (now-last < (detailed ? 1000/40 : 1000/32) && !effects.length) frame = requestAnimationFrame(tick);
    else render(now);
  }
  function sync(state: SceneState, motionChanged = false) {
    const before = snapshot;
    snapshot = state;
    const key = !before || before.game !== state.game || state.shipStyle !== before.shipStyle || state.buildingStyle !== before.buildingStyle
      ? [pieceKey(state.game), state.buildingStyle, state.shipStyle].join("/") : signature;
    const changed = key !== signature;
    const previewChanged = before?.preview?.id !== state.preview?.id || before?.preview?.kind !== state.preview?.kind;
    if (changed || before?.time !== state.time || (previewChanged && (state.time === "evening" || state.time === "night"))) {
      if (scenery) release(scenery.group);
      scenery = makeTimeScenery(state.game, state.time, winter, detailed, state.preview, state.buildingStyle);
      night.setLights(state.time === "night" ? [...scenery.lights, ...mines.lights, ...fields.lights] : []);
      world.add(scenery.group);
    }
    if (before?.time !== state.time) {
      lightIsland(sun, sky, state.time, winter, detailed);
      mines.setNight(state.time === "night");
      fields.group.visible = state.time === "night";
      if (oasis) oasis.group.visible = state.time === "night";
      sea.setTime(state.time);
      twilight.value = state.time === "night" ? 1 : state.time === "evening" ? .55 : 0;
      renderer.shadowMap.needsUpdate = detailed;
      dirty = true;
    }
    if (changed) {
      effects.length = 0;
      ground.setRobber(state.game.robberHex);
      if (parts) release(parts);
      parts = makePieces(state.game,winter,detailed,outlineOffsets,twilight,state.buildingStyle,state.shipStyle);
      world.add(parts);
      signature = key;
      if (before && before.baseline === state.baseline) animateMove(before.game,state.game);
    }
    if (changed || !before || previewChanged) {
      if (preview) {
        release(preview);
        preview = undefined;
        const old = parts?.getObjectByName("vertex-" + before?.preview?.id);
        if (old) old.visible = true;
      }
      if (state.preview) {
        const old = parts?.getObjectByName("vertex-" + state.preview.id);
        if (old) old.visible = false;
        preview = makeBuildingPreview(state.game,state.preview.id,state.preview.kind,winter,detailed,outlineOffsets,twilight,state.buildingStyle);
        world.add(preview);
      }
      renderer.shadowMap.needsUpdate = detailed;
      dirty = true;
    }
    if (motionChanged || !before || state.ambient !== before.ambient || state.shipStyle !== before.shipStyle ||
      state.previewKind !== before.previewKind || state.previewAtmosphere !== before.previewAtmosphere) {
      if (life) { life.dispose(); release(life.group); }
      life = makeAmbient(state.game,winter,detailed,state.ambient && !motion.matches,state.previewKind,state.previewAtmosphere,state.water,ground.weather,sea.wake,state.shipStyle);
      world.add(life.group);
      elapsed = 0;
      mines.update(0);
      fields.update(0);
      oasis?.update(0, state.water);
      renderer.shadowMap.needsUpdate = detailed;
      dirty = true;
    } else {
      if (changed) life?.setGame(state.game);
      if (state.water !== before.water) {
        life?.setWater(state.water);
        renderer.shadowMap.needsUpdate = detailed;
        dirty = true;
      }
    }
    dirty ||= state.visible !== before?.visible;
  }
  function paint(boardFrame: BoardCameraFrame, projection: ReturnType<typeof islandProjection>, layout: SceneFrame) {
    const { camera: focus, scale } = boardFrame;
    const { yaw, elevation, fit } = projection;
    const { width, height, centerX, centerY } = layout;
    if (width <= 0 || height <= 0 || stopped) return;
    // Leave labels in the full-resolution SVG even on a low-density canvas.
    const ratio = Math.min(devicePixelRatio || 1, detailed ? 2 : 1, Math.sqrt((detailed ? 3400000 : 950000)/(width*height)));
    const w = Math.max(1,Math.round(width*ratio)), h = Math.max(1,Math.round(height*ratio));
    // Board clocks and network polling can re-render the UI without changing the scene.
    const view = [w,h,width,height,centerX,centerY,boardFrame.width,boardFrame.height,scale,fit,yaw,elevation,focus.x,focus.y,focus.zoom].join("/");
    if (lastView === view && !dirty) return;
    lastView = view;
    viewport = visibleIsland(boardFrame, projection);
    if (canvas.width !== w || canvas.height !== h) renderer.setSize(w,h,false);
    sea.setZoom(focus.zoom);
    const unit = scale * fit;
    setBuildingOutline(outlineOffsets, width, height, unit, antialias ? 0 : 1 / ratio);
    camera.left = -centerX/unit;
    camera.right = (width-centerX)/unit;
    camera.top = centerY/unit;
    camera.bottom = (centerY-height)/unit;
    const distance = 10000;
    const reach = distance * Math.cos(elevation);
    camera.position.set(focus.x + reach * Math.sin(yaw), distance*Math.sin(elevation), focus.y + reach*Math.cos(yaw));
    camera.lookAt(focus.x,0,focus.y);
    camera.updateProjectionMatrix();
    positioned = true;
    render(performance.now());
  }
  function visibility() {
    last = 0;
    if (document.hidden) {
      cancelAnimationFrame(frame);
      frame = 0;
      effects.forEach(effect => effect(Infinity));
      effects.length = 0;
    } else render(performance.now());
  }
  function onMotion() {
    if (snapshot) sync(snapshot, true);
    render(performance.now());
  }
  function lost(event: Event) {
    event.preventDefault();
    if (!stopped) onFailure(false);
  }
  function dispose() {
    if (stopped) return;
    stopped = true;
    cancelAnimationFrame(frame);
    canvas.removeEventListener("webglcontextlost",lost);
    document.removeEventListener("visibilitychange",visibility);
    motion.removeEventListener("change",onMotion);
    life?.dispose();
    night.dispose();
    release(world);
    sun.shadow.dispose();
    renderer.dispose();
    lose();
    canvas.remove();
  }
  canvas.addEventListener("webglcontextlost",lost);
  document.addEventListener("visibilitychange",visibility);
  motion.addEventListener("change",onMotion);
  return { canvas, sync, paint, dispose };
}
