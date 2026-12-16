"use client";

import { memo, useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import {
  AMBIENT_DOLPHIN_SIZE, AMBIENT_ICE_ACTOR_SIZES, AMBIENT_PIRATE_SHIP_SIZE, AMBIENT_PIRATE_SHIP_WAKE, AMBIENT_SAILBOAT_SIZE, AMBIENT_SAILBOAT_WAKE, AMBIENT_WALK_REST, AMBIENT_WILDLIFE_BOB, AMBIENT_WILDLIFE_SPRITES, AmbientSchedule, ambientBounds, ambientHarborExclusions, ambientPathPoint, ambientRandom, ambientSceneValid, ambientSheep, ambientShipWakeAnchor, createAmbientScene, isAmbientIceActor, isAmbientSeaActor, isAmbientSeaCreatureKind, isAmbientWildlifeKind, isIslandEncounter, preloadBoardImages,
  type AmbientGame, type AmbientKind, type AmbientScene, type WildlifeSpecies,
} from "@/lib/catan-ambient";
import { AtmosphereClock, createAtmosphere, preloadAtmosphereArtwork, type AtmosphereSpec } from "@/lib/catan-atmosphere";
import type { BoardBounds } from "@/lib/catan-camera";
import { AtmosphereDefinitions, AtmosphereLayer, atmosphereNodes, paintAtmosphere } from "./atmosphere";
import { SeaCreature } from "./sea-creature";

// A 4 × 3 atlas has 100-unit square cells irrespective of its pixel dimensions.
const SPRITE_CELLS: Partial<Record<AmbientKind, readonly [number, number]>> = {
  gull: [0, 1], forest_bird: [2, 3], butterfly: [4, 5], dolphin: [6, 7], sheep: [8, 9], pedestrian: [10, 11],
};
const SPRITE_SIZES: Partial<Record<AmbientKind, number>> = { gull: 28, forest_bird: 24, butterfly: 12, dolphin: AMBIENT_DOLPHIN_SIZE, sheep: 18, pedestrian: 26 };

const SPRITE_ATLASES = [
  { id: "ambient", classic: "/catan/ambient-atlas-v1.png", winter: "/catan/ambient-atlas-winter-v1.png", height: 300 },
  { id: "wildlife", classic: "/catan/wildlife-atlas-v1.png", winter: "/catan/wildlife-atlas-winter-v1.png", height: 400 },
  { id: "field-forest", classic: "/catan/field-forest-wildlife-v1.png", winter: "/catan/field-forest-wildlife-winter-v1.png", height: 400 },
] as const;
const ICE_ACTORS_ATLAS = "/catan/ice-actors-v1.png";
const ICE_ACTOR_COLUMNS = { ice_sailboat: 0, dog_sled: 1, ice_skater: 2 } as const;
type WinterAtlases = Partial<Record<(typeof SPRITE_ATLASES)[number]["id"] | "ice-actors", boolean>>;
type AtmosphereArtwork = { clouds: boolean; sailboat: boolean; pirate_ship: boolean };

function usesSeaMask({ kind }: AmbientScene) {
  return kind === "dolphin" || isAmbientSeaCreatureKind(kind) || isAmbientIceActor(kind);
}

function Sprite({ artId, kind, wildlifeSpecies, staticPose = false, winterAtlases }: {
  artId: string; kind: AmbientKind; wildlifeSpecies?: WildlifeSpecies; staticPose?: boolean; winterAtlases?: WinterAtlases;
}) {
  const wildlife = wildlifeSpecies && isAmbientWildlifeKind(kind) ? AMBIENT_WILDLIFE_SPRITES[wildlifeSpecies] : undefined;
  const cells = wildlife?.cells ?? SPRITE_CELLS[kind]; const size = wildlife?.size ?? SPRITE_SIZES[kind];
  if (!cells || !size) return null;
  const atlas = wildlife?.atlas ?? "ambient";
  const fallback = winterAtlases && !winterAtlases[atlas];
  return <g className={`catan-ambient-sprite catan-ambient-${kind}${wildlife ? ` catan-ambient-wildlife catan-ambient-${wildlifeSpecies}` : ""}${staticPose ? " is-static" : ""}${fallback ? " is-winter-fallback" : ""}`}>
    {(staticPose ? cells.slice(0, 1) : cells).map((cell, index) => <svg key={cell} className={`catan-ambient-pose${index ? " is-secondary" : ""}`} x={-size / 2} y={-size * .72} width={size} height={size} viewBox={wildlife?.viewBoxes?.[index] ?? `${cell % 4 * 100} ${Math.floor(cell / 4) * 100} 100 100`} overflow="hidden">
      <use href={`#${artId}-${atlas}-atlas`} />
    </svg>)}
  </g>;
}

function Wind({ game, artId, scene }: { game: AmbientGame; artId: string; scene: AmbientScene }) {
  return <>{scene.windFields?.map((hexId, index) => {
    const hex = game.board.hexes[hexId];
    return <g key={hexId} className={index === 2 ? "is-desktop-wind-patch" : undefined} clipPath={`url(#${artId}-hex-${hexId})`}>
      <g transform={`translate(${hex.x} ${hex.y})${hex.id % 2 ? " scale(-1 1)" : ""}`} mask={`url(#${artId}-ambient-wind-mask)`}>
        <use className={`catan-ambient-wind-patch on-${hex.resource}`} href={`#${artId}-${hex.resource}`} style={{ "--ambient-wind-delay": `${index * 650}ms`, "--ambient-wind-direction": hex.id % 2 ? -1 : 1 } as CSSProperties} />
      </g>
    </g>;
  })}</>;
}

function IceActor({ artId, id, kind, path }: { artId: string; id: string; kind: keyof typeof ICE_ACTOR_COLUMNS; path: AmbientScene["path"] }) {
  if (!path?.length) return null;
  const start = path[0];
  const size = AMBIENT_ICE_ACTOR_SIZES[kind];
  const mirror = path[path.length - 1].x < start.x ? -1 : 1;
  const column = ICE_ACTOR_COLUMNS[kind];
  // The sled team sits higher in its atlas cell than the sailer's and skater's blades.
  const contactY = size * (kind === "dog_sled" ? .18 : .37);
  return <g className="catan-ambient-ice-actor" data-ambient-scene={id} data-ambient-kind={kind} transform={`translate(${start.x} ${start.y})`} opacity="0">
    <g transform={`scale(${mirror} 1)`}>
      <path data-ambient-ice-trail="" d={`M${-size * .46} ${contactY}h${size * .3} M${-size * .37} ${contactY + size * .045}h${size * .2}`} />
      {[0, 1].map((pose) => <svg key={pose} className={`catan-ambient-pose${pose ? " is-secondary" : ""}`}
        x={-size / 2} y={-size / 2} width={size} height={size} viewBox={`${column * 100} ${pose * 100} 100 100`} overflow="hidden">
        <use href={`#${artId}-ice-actors-atlas`} />
      </svg>)}
    </g>
  </g>;
}

function Scene({ game, artId, scene, winterAtlases }: { game: AmbientGame; artId: string; scene: AmbientScene; winterAtlases?: WinterAtlases }) {
  if (isIslandEncounter(scene.kind)) return null;
  if (isAmbientIceActor(scene.kind)) return <IceActor artId={artId} id={scene.id} kind={scene.kind} path={scene.path} />;
  if (scene.kind === "wind") return <g className="catan-ambient-wind-scene" data-ambient-scene={scene.id} data-ambient-kind="wind"><Wind game={game} artId={artId} scene={scene} /></g>;
  if (scene.kind === "smoke") return <g data-ambient-scene={scene.id} data-ambient-kind="smoke" className="catan-ambient-smoke" transform={`translate(${scene.point!.x} ${scene.point!.y})`}>
    {[0, 1, 2].map((index) => <ellipse key={index} className="catan-ambient-smoke-puff" cx={0} cy={0} rx={2.8 + index * .3} ry={1.9 + index * .2} style={{ animationDelay: `${index * 700}ms` }} />)}
  </g>;
  const start = scene.path?.[0] ?? scene.point!;
  const next = scene.path?.[1];
  if (scene.kind === "sailboat" || scene.kind === "pirate_ship") {
    const pirate = scene.kind === "pirate_ship";
    const size = pirate ? AMBIENT_PIRATE_SHIP_SIZE : AMBIENT_SAILBOAT_SIZE;
    const wake = pirate ? AMBIENT_PIRATE_SHIP_WAKE : AMBIENT_SAILBOAT_WAKE;
    const ratio = size / AMBIENT_SAILBOAT_SIZE;
    const heading = scene.heading ?? 0; const angle = heading * Math.PI / 3;
    const dx = Math.cos(angle); const dy = Math.sin(angle);
    const stern = ambientShipWakeAnchor(heading, size);
    return <g data-ambient-scene={scene.id} data-ambient-kind={scene.kind} data-boat-heading={heading} data-boat-size={size} transform={`translate(${start.x} ${start.y})`}>
      <defs><linearGradient id={`${artId}-${scene.id}-wake`} gradientUnits="userSpaceOnUse" x1={stern.x} y1={stern.y} x2={stern.x - dx * wake} y2={stern.y - dy * wake}>
        <stop offset="0" stopColor="#d4e7dd" stopOpacity=".8" /><stop offset="1" stopColor="#d4e7dd" stopOpacity="0" />
      </linearGradient></defs>
      {[0, 1, 2].map((index) => {
        const side = (index - 1) * ratio; const from = index === 1 ? 0 : 3 * ratio; const to = wake - (index === 1 ? 0 : 2 * ratio);
        return <path key={index} data-ambient-wake={index} className="catan-ambient-sailboat-wake" d={`M${stern.x - dx * from - dy * side * 2},${stern.y - dy * from + dx * side * 2} Q${stern.x - dx * (from + to) / 2 - dy * side * 4},${stern.y - dy * (from + to) / 2 + dx * side * 4} ${stern.x - dx * to - dy * side * 6},${stern.y - dy * to + dx * side * 6}`} style={{ stroke: `url(#${artId}-${scene.id}-wake)`, strokeWidth: 1.3 * ratio, opacity: index === 1 ? .65 : .35 }} />;
      })}
      <g className="catan-ambient-body">
        <svg x={-size / 2} y={-size / 2} width={size} height={size} viewBox={`${heading % 3 * 100} ${Math.floor(heading / 3) * 100} 100 100`} overflow="hidden"><use href={`#${artId}-${pirate ? "pirate-ship" : "sailboat"}-atlas`} /></svg>
      </g>
    </g>;
  }
  if (scene.kind === "desert_dust") return <g data-ambient-scene={scene.id} data-ambient-kind="desert_dust" data-ambient-hex={scene.hexId} transform={`translate(${start.x} ${start.y})`}>
    <g className="catan-ambient-body catan-ambient-desert-dust">
      {[-1, 0, 1].map((index) => <ellipse key={index} cx={index * 6} cy={index * 1.2} rx={8 - Math.abs(index)} ry={2.5} fill={`url(#${artId}-ambient-dust-feather)`} />)}
    </g>
  </g>;
  const groundDirection = next ? Math.abs(next.x - start.x) > .001 ? next.x - start.x : next.y - start.y : 1;
  const flip = scene.kind === "sheep" ? ((scene.sheepIndex ?? 0) % 2 ? -1 : 1) : scene.wildlifeSpecies || scene.kind === "pedestrian" ? groundDirection < 0 ? -1 : 1 : scene.path && scene.path[scene.path.length - 1].x < start.x ? -1 : 1;
  return <g data-ambient-scene={scene.id} data-ambient-kind={scene.kind} data-wildlife-species={scene.wildlifeSpecies} data-ambient-hex={scene.hexId} transform={`translate(${start.x} ${start.y})`} style={{ "--ambient-scene-duration": `${scene.duration}ms` } as CSSProperties}>
    <g className="catan-ambient-body" transform={`scale(${flip} 1)`}>
      {isAmbientSeaCreatureKind(scene.kind) ? <SeaCreature id={`${artId}-${scene.id}`} kind={scene.kind} />
        : scene.kind === "gull" ? [[0, 0], [-17, 12], [-34, -8]].map(([x, y], index) => <g key={index} data-ambient-flock-bird={index} className={index === 2 ? "is-desktop-flock-bird" : undefined} transform={`translate(${x} ${y})`}><Sprite artId={artId} kind="gull" winterAtlases={winterAtlases} /></g>)
        : <Sprite artId={artId} kind={scene.kind} wildlifeSpecies={scene.wildlifeSpecies} winterAtlases={winterAtlases} />}
    </g>
  </g>;
}

/**
 * Mount inside the board SVG after landscapes and before all play markings.
 * External pedestrian use instances sit above roads and below buildings;
 * their animated source nodes remain here inside the single scheduler layer.
 * The parent SVG's data-catan-effect-active flag pauses new scenery events;
 * The parent SVG's water and ambient flags control harbor-boat CSS motion.
 * Clean pasture is opt-in after the replacement image successfully loads.
 * CSS is loaded by app/catan/layout.tsx so SSR/test bundles need no CSS loader.
 */
export function CatanAmbientIsland({ game, artId, viewBox, active, interacting, enabled, waterEnabled = true, winterEnabled = false, effectsBusy = false, cleanPasture = true, previewKind, externalPedestrians = false, boardBounds, scale = 1, previewAtmosphere = false }: {
  game: AmbientGame; artId: string; viewBox: string; active: boolean; interacting: boolean; enabled: boolean;
  effectsBusy?: boolean; cleanPasture?: boolean; previewKind?: AmbientKind; externalPedestrians?: boolean;
  boardBounds?: BoardBounds; scale?: number; previewAtmosphere?: boolean; waterEnabled?: boolean; winterEnabled?: boolean;
}) {
  const layer = useRef<SVGGElement>(null);
  const latest = useRef({ game, viewBox, cleanPasture, active, interacting, enabled, effectsBusy, previewKind, scale, previewAtmosphere, winterEnabled, sailboatReady: false, pirateShipReady: false, iceActorsReady: false });
  const tickRef = useRef<(() => void) | null>(null);
  const playbackRef = useRef<((running: boolean) => void) | null>(null);
  const playbackAllowed = useRef(active && enabled && !interacting);
  const mobileRef = useRef(false);
  const spawnBlocked = useRef(false);
  const fogPlayback = useRef({ visible: false });
  const [scenes, setScenes] = useState<AmbientScene[]>([]);
  const surfEnabled = waterEnabled && !winterEnabled;
  const [artwork, setArtwork] = useState<AtmosphereArtwork>({ clouds: false, sailboat: false, pirate_ship: false });
  const [readyWinterAtlases, setReadyWinterAtlases] = useState<WinterAtlases>({});
  const winterAtlases = winterEnabled ? readyWinterAtlases : undefined;
  const iceActorsReady = Boolean(winterAtlases?.["ice-actors"]);
  const visibleScenes = useMemo(() => enabled
    ? scenes.filter(({ kind }) => isAmbientIceActor(kind) ? iceActorsReady : !winterEnabled || !isAmbientSeaActor(kind))
    : [], [enabled, scenes, iceActorsReady, winterEnabled]);
  const atmosphereClock = useRef(new AtmosphereClock());
  const geometryKey = useMemo(() => `${game.id}:${game.board.vertices.map((point) => `${point.x},${point.y}`).join(";")}:${game.board.harbors.map((harbor) => harbor.edge).join(",")}`, [game.id, game.board]);
  const atmosphere = useMemo(() => {
    if (!enabled) return null;
    const initialBounds = boardBounds ?? ambientBounds(viewBox) ?? { x: -420, y: -370, width: 840, height: 740 };
    return createAtmosphere(game.board, initialBounds, `${game.id}:atmosphere`);
    // Capture fitted geometry once; navigating cannot relocate weather routes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [geometryKey, enabled]);
  const sceneKey = visibleScenes.map((scene) => scene.id).join(":");
  useLayoutEffect(() => { atmosphereClock.current = new AtmosphereClock(); fogPlayback.current.visible = false; }, [geometryKey]);
  useLayoutEffect(() => {
    latest.current = { game, viewBox, cleanPasture, active, interacting, enabled, effectsBusy, previewKind, scale, previewAtmosphere, winterEnabled, sailboatReady: artwork.sailboat, pirateShipReady: artwork.pirate_ship, iceActorsReady };
  }, [game, viewBox, cleanPasture, active, interacting, enabled, effectsBusy, previewKind, scale, previewAtmosphere, winterEnabled, artwork.sailboat, artwork.pirate_ship, iceActorsReady]);
  useLayoutEffect(() => {
    tickRef.current?.();
  // Camera frames only update the latest bounds. They must not restart the
  // scheduler, validate routes or publish scenes while a gesture is moving.
  }, [game, cleanPasture, active, interacting, enabled, effectsBusy, previewKind, winterEnabled, artwork.sailboat, artwork.pirate_ship, iceActorsReady]);

  useEffect(() => {
    if (!enabled || typeof Image === "undefined") return;
    return preloadAtmosphereArtwork((asset, ready) => setArtwork((previous) => previous[asset] === ready ? previous : { ...previous, [asset]: ready }));
  }, [enabled]);

  useEffect(() => {
    if (!winterEnabled || typeof Image === "undefined") return;
    const preload = (id: keyof WinterAtlases, path: string) => preloadBoardImages([path], (ready) => {
      setReadyWinterAtlases((previous) => previous[id] === ready ? previous : { ...previous, [id]: ready });
    });
    // Standing sheep still use the ambient atlas when movement is disabled.
    const preloaders = SPRITE_ATLASES.filter(({ id }) => enabled || id === "ambient").map(({ id, winter }) => preload(id, winter));
    if (enabled) preloaders.push(preload("ice-actors", ICE_ACTORS_ATLAS));
    return () => preloaders.forEach((dispose) => dispose());
  }, [winterEnabled, enabled]);

  useEffect(() => {
    const svg = layer.current?.ownerSVGElement;
    const motion = window.matchMedia("(prefers-reduced-motion: reduce)");
    const compact = window.matchMedia("(max-width: 639px)");
    const random = ambientRandom(`${game.id}:ambient-motion`);
    const schedule = new AmbientSchedule(random);
    let timer: ReturnType<typeof setTimeout> | undefined;
    let previousIds = ""; let previewed: AmbientKind | undefined; let disposed = false;
    let validatedGame: AmbientGame | undefined; let validatedPasture: boolean | undefined;
    const publish = (next: AmbientScene[]) => {
      const ids = next.map((scene) => scene.id).join(":");
      if (ids !== previousIds) { previousIds = ids; setScenes(next); }
    };
    const tick = () => {
      if (disposed) return;
      if (timer !== undefined) { clearTimeout(timer); timer = undefined; }
      const current = latest.current;
      mobileRef.current = compact.matches;
      const available = current.active && current.enabled && !document.hidden && !motion.matches;
      playbackAllowed.current = available && !current.interacting;
      playbackRef.current?.(playbackAllowed.current);
      svg?.setAttribute("data-catan-atmosphere-active", String(available));
      // Preserve current scenery during navigation, but leave no timer or SVG
      // animation frame competing with the camera. The end-of-gesture tick
      // expires old scenes and reads the final visible bounds in one pass.
      if (available && current.interacting) {
        svg?.setAttribute("data-catan-ambient-active", "false");
        return;
      }
      const blocked = current.interacting || current.effectsBusy || document.documentElement.classList.contains("catan-dice-rolling") ||
        svg?.getAttribute("data-catan-effect-active") === "true" || Boolean(svg?.querySelector(".catan-construction-effect")) ||
        Boolean(svg?.closest(".catan-play")?.querySelector(".catan-event-notice:not([hidden])"));
      spawnBlocked.current = blocked;
      svg?.setAttribute("data-catan-ambient-active", String(available && !blocked));
      const bounds = ambientBounds(current.viewBox); const now = performance.now();
      const state = { available, blocked, mobile: compact.matches, winterEnabled: current.winterEnabled };
      const create = (kind: AmbientKind) => {
        if (!bounds || (kind === "sheep" && !current.cleanPasture) || (kind === "sailboat" && !current.sailboatReady) || (kind === "pirate_ship" && !current.pirateShipReady) || (isAmbientIceActor(kind) && !current.iceActorsReady)) return null;
        return createAmbientScene(kind, current.game, bounds, random);
      };
      if (current.game !== validatedGame || current.cleanPasture !== validatedPasture) {
        schedule.prune((scene) => ambientSceneValid(scene, current.game, current.cleanPasture));
        validatedGame = current.game; validatedPasture = current.cleanPasture;
      }
      let next = schedule.tick(now, state, create);
      if (!current.previewKind) previewed = undefined;
      if (current.previewKind && current.previewKind !== previewed && available && !blocked) {
        next = schedule.preview(current.previewKind, now, state, create);
        if (next.some((scene) => scene.kind === current.previewKind)) previewed = current.previewKind;
      }
      publish(next);
      // Exactly one timer, and none at all while hidden, reduced, disabled or off-island.
      if (available) timer = setTimeout(tick, 800);
    };
    tickRef.current = tick; tick();
    document.addEventListener("visibilitychange", tick);
    motion.addEventListener("change", tick); compact.addEventListener("change", tick);
    return () => {
      disposed = true; schedule.dispose(); if (timer !== undefined) clearTimeout(timer);
      playbackAllowed.current = false; playbackRef.current?.(false);
      tickRef.current = null;
      // Both GPU views reuse this SVG for playable targets.
      if (svg && svg.getAttribute("data-catan-3d") !== "true" && svg.getAttribute("data-catan-input") !== "true") {
        svg.setAttribute("data-catan-ambient-active", "false");
        svg.setAttribute("data-catan-atmosphere-active", "false");
      }
      document.removeEventListener("visibilitychange", tick);
      motion.removeEventListener("change", tick); compact.removeEventListener("change", tick);
      setScenes([]);
    };
  }, [game.id]);

  useLayoutEffect(() => {
    if (!layer.current || !atmosphere) return;
    const hasAtmosphere = artwork.clouds || (surfEnabled && atmosphere.surf.length > 0);
    if (!visibleScenes.length && !hasAtmosphere) return;
    const nodes = new Map([...layer.current.querySelectorAll<SVGGElement>("[data-ambient-scene]")].map((node) => [node.getAttribute("data-ambient-scene"), { node, body: node.querySelector<SVGGElement>(".catan-ambient-body") }]));
    const skyNodes = atmosphereNodes(layer.current);
    const svg = layer.current.ownerSVGElement;
    // Check live action state only when fog is about to become visible, rather
    // than waiting for the scheduler's next eight-hundred-millisecond tick.
    const fogBlocked = () => spawnBlocked.current || latest.current.effectsBusy || document.documentElement.classList.contains("catan-dice-rolling") ||
      svg?.getAttribute("data-catan-effect-active") === "true" || Boolean(svg?.querySelector(".catan-construction-effect")) ||
      Boolean(svg?.closest(".catan-play")?.querySelector(".catan-event-notice:not([hidden])"));
    let frame = 0; let disposed = false; let finished = false; let lastAtmospherePaint = -Infinity;
    const clock = atmosphereClock.current;
    const paint = (now: number) => {
      frame = 0;
      if (disposed || !playbackAllowed.current || latest.current.interacting) return;
      const atmosphereTime = clock.sample(now, true);
      let running = hasAtmosphere;
      if (hasAtmosphere && now - lastAtmospherePaint >= 1000 / 30 - .5) {
        paintAtmosphere(skyNodes, atmosphere, atmosphereTime, latest.current.scale, mobileRef.current, artwork.clouds, latest.current.previewAtmosphere, fogBlocked, fogPlayback.current, surfEnabled);
        lastAtmospherePaint = now;
      }
      for (const scene of visibleScenes) {
        const entry = nodes.get(scene.id); if (!entry) continue;
        const { node, body } = entry;
        const progress = Math.max(0, Math.min(1, (now - scene.startedAt) / scene.duration));
        running ||= progress < 1;
        const elapsed = Math.max(0, now - scene.startedAt);
        const walkDuration = Math.max(1, scene.duration - AMBIENT_WALK_REST);
        const pathProgress = scene.kind === "pedestrian" ? Math.min(1, elapsed / walkDuration) : progress;
        const resting = scene.kind === "pedestrian" && elapsed >= walkDuration;
        node.classList.toggle("is-resting", resting);
        const settling = scene.kind === "sheep" && scene.duration - elapsed <= 250;
        node.classList.toggle("is-settling", settling);
        const point = scene.path ? ambientPathPoint(scene.path, pathProgress, scene.pathKind) : scene.point;
        if (point) {
          const settle = Math.max(0, Math.min(1, (scene.duration - elapsed) / 450));
          const settleWalk = Math.max(0, Math.min(1, (walkDuration - elapsed) / 250));
          const ship = scene.kind === "sailboat" || scene.kind === "pirate_ship";
          const lift = ship ? Math.sin(elapsed / (scene.kind === "pirate_ship" ? 3000 : 2000)) * 1.4 : scene.kind === "dolphin" ? Math.sin(progress * Math.PI) * 10 : scene.kind === "pedestrian" ? Math.sin(elapsed / 105) * .7 * settleWalk : scene.kind === "sheep" ? Math.abs(Math.sin(elapsed / 145)) * .85 * settle : scene.wildlifeSpecies ? Math.abs(Math.sin(elapsed / 210)) * AMBIENT_WILDLIFE_BOB : 0;
          node.setAttribute("transform", `translate(${point.x} ${point.y - lift})`);
          if (scene.path && pathProgress < 1) {
            const ahead = ambientPathPoint(scene.path, Math.min(1, pathProgress + .002), scene.pathKind);
            const dx = ahead.x - point.x; const dy = ahead.y - point.y;
            // Ground figures turn on vertical roads and safe wildlife corridors
            // without rotating their upright silhouettes.
            const direction = (scene.wildlifeSpecies || scene.kind === "pedestrian") && Math.abs(dx) <= .001 ? dy : dx;
            if (body && !ship && scene.kind !== "desert_dust" && Math.abs(direction) > .001) {
              const facing = settling ? ((scene.sheepIndex ?? 0) % 2 ? -1 : 1) : direction < 0 ? -1 : 1;
              // Dolphins use an axis-aligned water clearance for their full sprite.
              const airborne = ["gull", "forest_bird", "butterfly"].includes(scene.kind);
              const angle = airborne ? Math.max(-25, Math.min(25, Math.atan2(dy, Math.abs(dx)) * 180 / Math.PI * facing)) : 0;
              body.setAttribute("transform", `rotate(${angle}) scale(${facing} 1)`);
            }
          }
          if (settling) body?.setAttribute("transform", `scale(${(scene.sheepIndex ?? 0) % 2 ? -1 : 1} 1)`);
        }
        // A long walk still becomes fully visible at its first road junction.
        // Sheep replace an identical resting sprite and need no fading gap.
        node.style.opacity = String(scene.kind === "sheep" ? 1 : Math.max(0, Math.min(1, elapsed / 400, (scene.duration - elapsed) / 400)));
      }
      if (running) frame = requestAnimationFrame(paint);
      else finished = true;
    };
    const playback = (running: boolean) => {
      if (!running) { cancelAnimationFrame(frame); frame = 0; clock.pause(); }
      else if (!disposed && !finished && !frame) frame = requestAnimationFrame(paint);
    };
    playbackRef.current = playback;
    playback(playbackAllowed.current);
    return () => {
      disposed = true; cancelAnimationFrame(frame); clock.pause();
      if (playbackRef.current === playback) playbackRef.current = null;
    };
  // Frames mutate only SVG presentation; IDs, rather than game polls, own playback.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sceneKey, artwork.clouds, atmosphere, surfEnabled]);

  return <g ref={layer} className="catan-ambient-island" data-catan-winter-ambient={winterEnabled || undefined} aria-hidden="true" pointerEvents="none" style={{ "--catan-atmosphere-fallback-scale": scale } as CSSProperties}>
    <IslandScenery game={game} artId={artId} visibleScenes={visibleScenes} artwork={artwork} atmosphere={atmosphere}
      winterAtlases={winterAtlases} cleanPasture={cleanPasture} externalPedestrians={externalPedestrians}
      surfEnabled={surfEnabled} maskViewBox={visibleScenes.some(usesSeaMask) ? viewBox : undefined} />
  </g>;
}

// Pausing and resuming playback leaves the SVG scenery intact. Only actors
// using the sea mask need new clip bounds when the camera settles.
const IslandScenery = memo(function IslandScenery({ game, artId, visibleScenes, artwork, atmosphere, winterAtlases, cleanPasture, externalPedestrians, surfEnabled, maskViewBox }: {
  game: AmbientGame; artId: string; visibleScenes: AmbientScene[]; artwork: AtmosphereArtwork; atmosphere: AtmosphereSpec | null;
  winterAtlases?: WinterAtlases; cleanPasture: boolean; externalPedestrians: boolean; surfEnabled: boolean; maskViewBox?: string;
}) {
  const bounds = maskViewBox && ambientBounds(maskViewBox);
  const winterEnabled = Boolean(winterAtlases);
  const movingSheep = new Set(visibleScenes.filter((scene) => scene.kind === "sheep").map((scene) => `${scene.hexId}:${scene.sheepIndex}`));
  return <>
    <defs>
      {SPRITE_ATLASES.filter(({ id }) => atmosphere || id === "ambient").map(({ id, classic, winter, height }) => <image key={id} id={`${artId}-${id}-atlas`} href={winterAtlases?.[id] ? winter : classic} width={400} height={height} preserveAspectRatio="none" />)}
      {atmosphere && winterAtlases?.["ice-actors"] && <image id={`${artId}-ice-actors-atlas`} href={ICE_ACTORS_ATLAS} width={300} height={200} preserveAspectRatio="none" />}
      {atmosphere && artwork.sailboat && <image id={`${artId}-sailboat-atlas`} href="/catan/sailboats-directions-v1.png" width={300} height={200} preserveAspectRatio="none" />}
      {atmosphere && artwork.pirate_ship && <image id={`${artId}-pirate-ship-atlas`} href="/catan/pirate-ships-directions-v1.png" width={300} height={200} preserveAspectRatio="none" />}
      {atmosphere && <AtmosphereDefinitions game={game} artId={artId} cloudsReady={artwork.clouds} />}
      <radialGradient id={`${artId}-ambient-dust-feather`}><stop offset="0" stopColor={winterEnabled ? "#e8f6fd" : "#edd5a1"} stopOpacity=".46" /><stop offset="1" stopColor={winterEnabled ? "#acccdf" : "#bda172"} stopOpacity="0" /></radialGradient>
      <g id={`${artId}-ambient-pedestrians`}>
        {visibleScenes.filter((scene) => scene.kind === "pedestrian").map((scene) => <Scene key={scene.id} game={game} artId={artId} scene={scene} winterAtlases={winterAtlases} />)}
      </g>
      <radialGradient id={`${artId}-ambient-wind-feather`}><stop offset="0" stopColor="white" /><stop offset=".55" stopColor="white" /><stop offset="1" stopColor="black" /></radialGradient>
      <mask id={`${artId}-ambient-wind-mask`} maskUnits="userSpaceOnUse" x={-54} y={-54} width={108} height={108}>
        <rect x={-54} y={-54} width={108} height={108} fill="black" />
        <ellipse cx={-24} cy={-23} rx={20} ry={15} fill={`url(#${artId}-ambient-wind-feather)`} />
        <ellipse cx={24} cy={21} rx={20} ry={15} fill={`url(#${artId}-ambient-wind-feather)`} />
        <circle r={18} fill="black" />
      </mask>
      {bounds && <mask id={`${artId}-ambient-sea-mask`} maskUnits="userSpaceOnUse" x={bounds.x} y={bounds.y} width={bounds.width} height={bounds.height}>
        <rect {...bounds} fill="white" />
        {game.board.hexes.map((hex) => <polygon key={hex.id} points={hex.vertices.map((id) => `${game.board.vertices[id].x},${game.board.vertices[id].y}`).join(" ")} fill="black" stroke="black" strokeWidth={22} strokeLinejoin="round" />)}
        {ambientHarborExclusions(game.board).map(({ point, radius, kind, edgeId }) => <circle key={`${kind}-${edgeId}`} cx={point.x} cy={point.y} r={radius} fill="black" />)}
      </mask>}
    </defs>
    {atmosphere && <AtmosphereLayer spec={atmosphere} artId={artId} cloudsReady={artwork.clouds} waterEnabled={surfEnabled} />}
    {cleanPasture && ambientSheep(game.board).filter((sheep) => !movingSheep.has(`${sheep.hexId}:${sheep.sheepIndex}`)).map((sheep) => <g key={`${sheep.hexId}:${sheep.sheepIndex}`} clipPath={`url(#${artId}-hex-${sheep.hexId})`} className={`catan-ambient-standing-sheep${sheep.hexId === game.robberHex ? " is-blocked" : ""}`}>
      <g transform={`translate(${sheep.point.x} ${sheep.point.y}) scale(${sheep.sheepIndex % 2 ? -1 : 1} 1)`}><Sprite artId={artId} kind="sheep" staticPose winterAtlases={winterAtlases} /></g>
    </g>)}
    {visibleScenes.filter((scene) => scene.kind !== "pedestrian").map((scene) => <g key={scene.id} mask={usesSeaMask(scene) ? `url(#${artId}-ambient-sea-mask)` : undefined} clipPath={(scene.kind === "sheep" || scene.kind === "desert_dust") && scene.hexId !== undefined ? `url(#${artId}-hex-${scene.hexId})` : scene.kind === "sailboat" || scene.kind === "pirate_ship" ? `url(#${artId}-harbor-sea-clip)` : undefined}>
      {scene.kind === "dolphin" && scene.path && [scene.path[0], scene.path[scene.path.length - 1]].map((point, index) => <ellipse key={index} className="catan-ambient-water-ring" cx={point.x} cy={point.y} rx={11} ry={4.4} style={{ animationDelay: `${index * Math.max(0, scene.duration - 1800)}ms`, transformOrigin: `${point.x}px ${point.y}px` }} />)}
      <Scene game={game} artId={artId} scene={scene} winterAtlases={winterAtlases} />
    </g>)}
    {!externalPedestrians && <use className="catan-ambient-pedestrians" href={`#${artId}-ambient-pedestrians`} />}
    {atmosphere && <AtmosphereLayer spec={atmosphere} artId={artId} cloudsReady={artwork.clouds} sky />}
  </>;
});
