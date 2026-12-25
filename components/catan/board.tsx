"use client";

import { memo, useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type KeyboardEvent } from "react";
import { createPortal } from "react-dom";
import { Anchor, LocateFixed, MapPin, Settings } from "lucide-react";
import { Button } from "@/components/ui/button";
import { PLAYER_COLORS, RESOURCE_INFO, type CatanAction, type CatanView, type Hex, type Resource } from "@/lib/catan";
import { islandOverviewFit, islandProjection, type BoardCameraFrame } from "@/lib/catan-camera";
import { pointInPolygon, type AmbientPoint } from "@/lib/catan-geometry";
import { coastlinePath } from "@/lib/catan-coastline";
import { BuildingPiece, CATAN_ROBBER_ARTWORK, CATAN_TERRAIN_ARTWORK, HarborIllustration, HarborSeaClip, Landscape, LandscapeDefinitions, ROAD_PAINTS, RobberPiece } from "./landscape";
import { HARBOR_BOAT_CLEARANCE, harborLayouts } from "@/lib/catan-harbor";
import { ResourceIcon } from "./resource-icon";
import type { ViewControls } from "./island-view";
import { useIslandScene } from "./use-island-scene";
import { useIslandTime } from "./use-island-time";
import { DEFAULT_CATAN_TIME_OF_DAY, type CatanTimeOfDay } from "@/lib/catan-time-of-day";
import { buildingTarget } from "./three/building-layout";
import { useMap } from "./map/use-map";
import { webglCameraFrames } from "./resource-flights";
import { MapPingLayer, MapPingTarget, type MapPingHandle, type MapPingOptions } from "./map-pings";
import { useBoardCamera } from "./use-board-camera";
import { useConstructionPlayback } from "./use-construction-playback";
import { CatanSeaBackground } from "./sea-background";
import { harborOwners } from "./board-effects";
import { useBoardEffects } from "./use-board-effects";
import { CatanAmbientIsland } from "./ambient-island";
import { preloadAmbientArtwork, preloadBoardImages, type AmbientKind } from "@/lib/catan-ambient";
import { NumberBackdrop } from "./number-backdrop";
import type { CatanBuildingStyle, CatanShipStyle } from "@/lib/catan-rewards";
import { useVictoryCamera } from "./victory-tour";
import { LongestRoute } from "./longest-route";
import { IslandWeather } from "./island-weather";
import { NumberLabel } from "./number-label";

export { ResourceIcon, WoodIcon } from "./resource-icon";
export type BoardMode = "road" | "settlement" | "city" | "robber" | null;
type BoardInspection = { id: number; gameId: string };
const BOARD_ZOOM_STEP = 1.35;
const PAN_OVERSCAN = 192;
const TOUCH_LAYER_HOLD_MS = 180;

function boardGeometry(board: CatanView["board"]) {
  const ports = harborLayouts(board);
  // Shared edges form one continuous seam, so neighboring hexes never double its opacity.
  const seamPath = board.edges.map((edge) => {
    const a = board.vertices[edge.a]; const b = board.vertices[edge.b];
    return `M${a.x},${a.y}L${b.x},${b.y}`;
  }).join(" ");
  const bounds = [...board.vertices.map((v) => ({ x: v.x, y: v.y })), ...board.harbors.flatMap((h) => {
    const edge = board.edges[h.edge]; const a = board.vertices[edge.a]; const b = board.vertices[edge.b];
    const x = (a.x + b.x) / 2 * 1.29; const y = (a.y + b.y) / 2 * 1.29;
    return [{ x: x - 23, y: y - 20 }, { x: x + 23, y: y + 20 }];
  }), ...ports.flatMap((layout) => [{ x: layout.boat.x - HARBOR_BOAT_CLEARANCE, y: layout.boat.y - HARBOR_BOAT_CLEARANCE }, { x: layout.boat.x + HARBOR_BOAT_CLEARANCE, y: layout.boat.y + HARBOR_BOAT_CLEARANCE }])];
  // Leave visible water on every coast for the larger swimming sprites.
  const padding = 32;
  const left = Math.min(...bounds.map((p) => p.x)) - padding; const top = Math.min(...bounds.map((p) => p.y)) - padding;
  const width = Math.max(...bounds.map((p) => p.x)) - left + padding; const height = Math.max(...bounds.map((p) => p.y)) - top + padding;
  const boardBounds = { x: left, y: top, width, height };
  // Passing ships can occupy the extra sea in portrait/landscape letterboxing.
  // A stable vector clip covers their offshore routes throughout navigation.
  const seaClipBounds = { x: left - width, y: top - height, width: width * 3, height: height * 3 };
  const polygons = board.hexes.map(hex => hex.vertices.map(id => `${board.vertices[id].x},${board.vertices[id].y}`).join(" "));
  return { ports, seamPath, polygons, boardBounds, seaClipBounds };
}

type Geometry = ReturnType<typeof boardGeometry>;

const BoardDefinitions = memo(function BoardDefinitions({ artId, geometry, board, players, artwork, pastureReady, robberSrc, buildingStyle }: {
  artId: string; geometry: Geometry; board: CatanView["board"]; players: CatanView["players"];
  artwork: typeof CATAN_TERRAIN_ARTWORK.classic; pastureReady: boolean; robberSrc: string; buildingStyle: CatanBuildingStyle;
}) {
  const { boardBounds: { y: top, height }, seaClipBounds, polygons } = geometry;
  return <defs>
    <LandscapeDefinitions id={artId} cleanPasture={pastureReady} artwork={artwork} robberSrc={robberSrc} buildingStyle={buildingStyle} />
    <HarborSeaClip id={artId} board={board} bounds={seaClipBounds} />
    {/* The SVG outline sits above the 3D model. Fade the back corner behind the hood. */}
    <linearGradient id={`${artId}-robber-edge`} x2="0" y2="1">
      <stop offset="10%" stopColor="#ddc597" stopOpacity="0" />
      <stop offset="17%" stopColor="#ddc597" />
    </linearGradient>
    {players.map(({ color }) => {
      const paint = ROAD_PAINTS[color];
      return <linearGradient key={color} id={`${artId}-road-${color}`} gradientUnits="userSpaceOnUse" x1="0" y1={top} x2="0" y2={top + height}>
        <stop offset="0%" stopColor={paint.light} /><stop offset="50%" stopColor={paint.base} /><stop offset="100%" stopColor={paint.shade} />
      </linearGradient>;
    })}
    {board.hexes.map((hex, i) => <clipPath key={hex.id} id={`${artId}-hex-${hex.id}`}><polygon points={polygons[i]} /></clipPath>)}
  </defs>;
});

const FieldArtwork = memo(function FieldArtwork({ artId, hex, name, points, blocked, tilted }: {
  artId: string; hex: Hex; name: string; points: string; blocked: boolean; tilted: boolean;
}) {
  return <>
    <title>{`Feld ${hex.id + 1}: ${name}${hex.number ? ` (${hex.number})` : ""}${blocked ? " – Räuber blockiert den Ertrag" : ""}`}</title>
    {!tilted && <g clipPath={`url(#${artId}-hex-${hex.id})`}><Landscape id={artId} resource={hex.resource} x={hex.x} y={hex.y} mirrored={hex.id % 2 === 1} blocked={blocked} /></g>}
    <polygon className="catan-hex-border" points={points} fill="transparent" stroke="none" strokeWidth="3" strokeLinejoin="round" vectorEffect="non-scaling-stroke" />
  </>;
});

const HarborsAndRoads = memo(function HarborsAndRoads({ board, players, artId, ports, tilted }: {
  board: CatanView["board"]; players: CatanView["players"]; artId: string; ports: Geometry["ports"]; tilted: boolean;
}) {
  const color = (id: string) => PLAYER_COLORS[players.find((p) => p.id === id)!.color];
  return <>
    {board.harbors.map((harbor, harborIndex) => {
      const edge = board.edges[harbor.edge]; const a = board.vertices[edge.a]; const b = board.vertices[edge.b];
      const coastX = (a.x + b.x) / 2; const coastY = (a.y + b.y) / 2;
      const x = coastX * 1.29; const y = coastY * 1.29;
      const label = harbor.resource === "any" ? "3:1" : "2:1";
      const owners = harborOwners(board, harbor.edge);
      const ownerColors = owners.map(color);
      const ownerGradient = `${artId}-harbor-owners-${harbor.edge}`;
      const anchorPaint = owners.length > 1 ? `url(#${ownerGradient}-anchor)` : ownerColors[0];
      const coursePaint = owners.length > 1 ? `url(#${ownerGradient}-course)` : ownerColors[0];
      const harborTitle = `${harbor.resource === "any" ? "Hafen für alle Rohstoffe, 3 zu 1" : `${RESOURCE_INFO[harbor.resource].label}-Hafen, 2 zu 1`}${owners.length ? ` · erschlossen von ${owners.map((owner) => players.find((player) => player.id === owner)?.name).join(", ")}` : ""}`;
      return <g key={harbor.edge} className="catan-harbor" data-catan-harbor={harbor.edge}><title>{harborTitle}</title>
        {!tilted && <HarborIllustration id={artId} layout={ports[harborIndex]} phase={harbor.edge} />}
        {owners.length > 1 && <defs>{[{ part: "anchor", left: 0, right: 24 }, { part: "course", left: x - 19, right: x + 19 }].map(({ part, left, right }) => <linearGradient key={part} id={`${ownerGradient}-${part}`} gradientUnits="userSpaceOnUse" x1={left} y1="0" x2={right} y2="0">
          <stop offset="0%" stopColor={ownerColors[0]} /><stop offset="50%" stopColor={ownerColors[0]} />
          <stop offset="50%" stopColor={ownerColors[1]} /><stop offset="100%" stopColor={ownerColors[1]} />
        </linearGradient>)}</defs>}
        <g transform={tilted ? `translate(${x} ${y})` : undefined}><g className="catan-upright">
        <g className="catan-harbor-label" transform={tilted ? `translate(${-x} ${-y})` : undefined}>
          <rect x={x - 19} y={y - 17} width="38" height="34" rx="4" fill="#132b32" fillOpacity=".78" />
          <Anchor x={x - (harbor.resource === "any" ? 7 : 15)} y={y - 14} width="14" height="14" stroke={anchorPaint ?? "#dfdac7"} strokeWidth="1.5" />
          {harbor.resource !== "any" && <ResourceIcon resource={harbor.resource} x={x + 1} y={y - 15} width="16" height="16" />}
          <text x={x} y={y + 12} fill={coursePaint ?? "#f2ecda"} textAnchor="middle" fontSize="15" fontWeight="600">{label}</text>
        </g></g></g>
      </g>;
    })}
    {!tilted && board.edges.filter((e) => e.owner).map((edge) => {
      const a = board.vertices[edge.a]; const b = board.vertices[edge.b];
      const owner = players.find((player) => player.id === edge.owner)!;
      return <g key={edge.id} data-catan-road={edge.id}><title>{`${owner.name}: Straße ${edge.id + 1}`}</title>
        <line x1={a.x} y1={a.y} x2={b.x} y2={b.y} stroke="#26352e" strokeOpacity=".65" strokeWidth="6" strokeLinecap="round" />
        <line x1={a.x} y1={a.y} x2={b.x} y2={b.y} stroke={`url(#${artId}-road-${owner.color})`} strokeWidth="4" strokeLinecap="round" />
      </g>;
    })}
  </>;
});

const Buildings = memo(function Buildings({ board, players, artId, winterEnabled, upgrading, buildingStyle }: {
  board: CatanView["board"]; players: CatanView["players"]; artId: string; winterEnabled: boolean; upgrading?: number; buildingStyle: CatanBuildingStyle;
}) {
  return <>{board.vertices.filter((v) => v.owner && upgrading !== v.id).map((v) => <g key={v.id} data-catan-building={v.id}>
    <title>{`${players.find((p) => p.id === v.owner)!.name}: ${v.building === "city" ? "Stadt" : "Siedlung"} auf Kreuzung ${v.id + 1}`}</title>
    <BuildingPiece id={artId} building={v.building === "city" ? "city" : "settlement"} colorIndex={players.find((p) => p.id === v.owner)!.color} x={v.x} y={v.y} winterEnabled={winterEnabled} buildingStyle={buildingStyle} />
  </g>)}</>;
});

const HexNumber = memo(function HexNumber({ artId, hex, blocked = false, tilted }: { artId: string; hex: Hex; blocked?: boolean; tilted: boolean }) {
  if (tilted && hex.number) return <g transform={`translate(${hex.x} ${hex.y})`} className="catan-token" data-blocked={blocked || undefined} aria-hidden="true">
    <g className="catan-upright">
      <g className="catan-token-size">
        <circle cy="1.8" r="20" fill="#312a21" fillOpacity=".42" />
        <circle className="catan-token-glow" r="35" display="none" fill={`url(#${artId}-token-light)`} />
        <circle className="catan-token-face" r="19.5" fill={blocked ? "#cfbfa8" : "#fff0ce"} stroke="#78532b" strokeWidth="1.4" />
        <circle className="catan-token-rim" r="17.2" fill="none" stroke="#cfac70" strokeWidth=".85" />
        <g transform={hex.number >= 10 ? "scale(.86)" : undefined}>
          <NumberLabel number={hex.number} resource={hex.resource} hexId={hex.id} x={0} y={0} blocked={blocked} />
        </g>
      </g>
    </g>
  </g>;
  return hex.number ? <>
    <NumberBackdrop id={artId} resource={hex.resource} x={hex.x} y={hex.y} mirrored={hex.id % 2 === 1} />
    <NumberLabel number={hex.number} resource={hex.resource} hexId={hex.id} x={hex.x} y={hex.y} blocked={blocked} />
  </> : null;
});

export function CatanBoard({ game, mode, choices, selected, onSelect, disabled, onInspect, fullscreen = false, menuOpen = false, islandVisible = true, animationBaseline = 0, ambientEnabled: ambientChoice = true, waterEnabled: waterChoice = true, winterEnabled = false, endTour, newDesigns = 0, weatherEnabled = true, buildingStyle = "classic", buildingStyle3d = buildingStyle, shipStyle = "classic", timeOfDay = DEFAULT_CATAN_TIME_OF_DAY, serverOffsetMs, viewControls, seaTarget, controlsTarget, mapPings, ambientPreviewKind, ambientPreviewAtmosphere = false }: {
  game: CatanView; mode: BoardMode; choices: number[]; selected: number | null;
  onSelect: (id: number) => void; disabled: boolean; onInspect?: (resource: Resource) => void; fullscreen?: boolean; menuOpen?: boolean; islandVisible?: boolean; animationBaseline?: number; ambientEnabled?: boolean; waterEnabled?: boolean; seaTarget?: HTMLElement | null; controlsTarget?: HTMLElement | null;
  viewControls?: ViewControls & { settingsId: string; settingsOpen: boolean; openSettings: () => void }; ambientPreviewKind?: AmbientKind; ambientPreviewAtmosphere?: boolean; winterEnabled?: boolean;
  endTour?: () => void; newDesigns?: number; weatherEnabled?: boolean; buildingStyle?: CatanBuildingStyle; buildingStyle3d?: CatanBuildingStyle; shipStyle?: CatanShipStyle;
  timeOfDay?: CatanTimeOfDay; serverOffsetMs?: number; mapPings?: MapPingOptions;
}) {
  const artId = `catan-${useId().replace(/:/g, "")}`;
  const time = useIslandTime(viewControls?.view === "simple" || viewControls?.view === "detailed", timeOfDay, serverOffsetMs);
  const { active: tilted, draw, measure: measureScene, world, surface, loading } = useIslandScene(viewControls, {
    game, time, menuOpen, buildingStyle: buildingStyle3d, shipStyle, baseline: animationBaseline, visible: islandVisible,
    ambient: ambientChoice, water: waterChoice && !winterEnabled,
    previewKind: ambientPreviewKind, previewAtmosphere: ambientPreviewAtmosphere,
    preview: !disabled && game.me && (mode === "settlement" || mode === "city") && selected !== null && choices.includes(selected)
      ? { id: selected, kind: mode } : null,
  }, winterEnabled);
  const { board } = game;
  const shoreline = useMemo(() => coastlinePath({ vertices: board.vertices, edges: board.edges }), [board.vertices, board.edges]);
  const geometry = useMemo(() => boardGeometry(board), [board]);
  const { boardBounds, seamPath, ports, polygons } = geometry;
  const batteryChoice = viewControls ? viewControls.view !== "map" : !ambientChoice && !waterChoice;
  const ambientEnabled = !viewControls || tilted ? ambientChoice : !batteryChoice;
  const waterEnabled = !viewControls || tilted ? waterChoice : !batteryChoice;
  const waterMotionEnabled = waterEnabled && !winterEnabled;
  const { active: webgl, canvas, mark, input, paint: paintMap, measure: measureMap } = useMap({
    game, buildingStyle, bounds: boardBounds, ports, mode, disabled, choices, selected, winter: winterEnabled,
    ambient: ambientEnabled, water: waterMotionEnabled, previewKind: ambientPreviewKind,
    previewAtmosphere: ambientPreviewAtmosphere, baseline: animationBaseline, visible: islandVisible, menuOpen,
  }, tilted);
  const batterySaver = !tilted && (batteryChoice || !webgl);
  const { svgRef, effectsRef } = useConstructionPlayback(game, islandVisible && !batterySaver && !tilted, animationBaseline, !webgl);
  const { boardEffectsRef, rollEffectsRef, effectsBusy } = useBoardEffects(svgRef, game, islandVisible, animationBaseline, !batterySaver, !webgl);
  const [classicPastureReady, setClassicPastureReady] = useState(false);
  const [winterTerrainReady, setWinterTerrainReady] = useState(false);
  const [winterPastureReady, setWinterPastureReady] = useState(false);
  const [winterRobberReady, setWinterRobberReady] = useState(false);
  useEffect(() => preloadAmbientArtwork(setClassicPastureReady), []);
  useEffect(() => {
    if (!winterEnabled) return;
    const { terrainSrc, pastureSrc } = CATAN_TERRAIN_ARTWORK.winter;
    const disposeTerrain = preloadBoardImages([terrainSrc], setWinterTerrainReady);
    const disposePasture = preloadAmbientArtwork(setWinterPastureReady, undefined, pastureSrc);
    const disposeRobber = preloadBoardImages([CATAN_ROBBER_ARTWORK.winter], setWinterRobberReady);
    return () => { disposeTerrain(); disposePasture(); disposeRobber(); };
  }, [winterEnabled]);
  const winterTerrain = winterEnabled && winterTerrainReady;
  const artwork = winterTerrain ? CATAN_TERRAIN_ARTWORK.winter : CATAN_TERRAIN_ARTWORK.classic;
  const pastureReady = winterTerrain ? winterPastureReady : classicPastureReady;
  const robberSrc = winterEnabled && winterRobberReady ? CATAN_ROBBER_ARTWORK.winter : CATAN_ROBBER_ARTWORK.classic;
  const [size, setSize] = useState({ width: 360, height: 300, measured: false });
  const [worldSize, setWorldSize] = useState({ width: 360, height: 300, measured: false });
  const [inspect, setInspect] = useState<BoardInspection | null>(null);
  const pingLayer = useRef<MapPingHandle>(null);
  const pingToggle = useRef<HTMLButtonElement>(null);
  const [pingMode, setPingMode] = useState<"tap" | "keyboard" | null>(null);
  const closePing = useCallback(() => setPingMode(null), []);
  const canPing = mapPings?.local || !!mapPings?.reactions;
  if (pingMode && (!canPing || menuOpen || mapPings?.hidden)) setPingMode(null);
  const cameraFrameRef = useRef<HTMLDivElement>(null);
  const mapLayerRef = useRef<HTMLDivElement>(null);
  const panClip = useRef("");
  const layerTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const infoRef = useRef<HTMLParagraphElement>(null);
  const inspection = inspect?.gameId === game.id ? inspect : null;
  const inspectedBuilding = inspection ? board.vertices[inspection.id] : null;
  const inspectedOwner = game.players.find((player) => player.id === inspectedBuilding?.owner);
  const infoId = `${artId}-inspection`;
  const buildingPreview = !disabled && game.me && (mode === "settlement" || mode === "city") && selected !== null && choices.includes(selected) ? board.vertices[selected] : null;
  const robberHex = board.hexes[game.robberHex];
  const selectedHex = mode === "robber" && selected !== null && choices.includes(selected) ? board.hexes[selected] : null;
  const { x: left, y: top, width, height } = boardBounds;
  const islandFit = tilted ? islandOverviewFit(boardBounds, size, harborLayouts(board, "3d").map(port => port.boat)) : undefined;
  // The painted sea covers the shared world; the SVG keeps its own input viewport.
  const seaViewport = seaTarget ? worldSize : size;
  useLayoutEffect(() => {
    if (tilted) return;
    world.current?.removeAttribute("transform");
    svgRef.current?.style.removeProperty("--catan-upright");
  }, [tilted, world, svgRef]);
  const touchLayer = useCallback((state: "prepare" | "retain" | "release", zoom: number) => {
    if (layerTimer.current !== null) clearTimeout(layerTimer.current);
    layerTimer.current = null;
    const layer = mapLayerRef.current;
    if (!layer) return;
    if (state === "prepare") {
      // Prepare the same bounded layer that will move, without starting a
      // render loop, freezing the scenery or changing any hit targets.
      layer.style.willChange = "transform";
      layer.style.clipPath = zoom >= 3 ? panClip.current : "";
    } else if (layer.style.willChange) {
      const release = () => {
        layerTimer.current = null;
        layer.style.willChange = "";
        layer.style.clipPath = "";
      };
      if (state === "retain") layerTimer.current = setTimeout(release, TOUCH_LAYER_HOLD_MS);
      else release();
    }
  }, []);
  useLayoutEffect(() => () => touchLayer("release", 0), [touchLayer, tilted, islandVisible, webgl]);

  const paintCamera = useCallback((frame: BoardCameraFrame, base: BoardCameraFrame | null, layerOnly: boolean) => {
    pingLayer.current?.paint(frame);
    const svg = svgRef.current;
    if (svg) {
      if (webgl) webglCameraFrames.set(svg, frame);
      else webglCameraFrames.delete(svg);
    }
    if (!tilted) {
      paintMap(frame, !!base);
      if (webgl) return;
    }
    const layer = mapLayerRef.current;
    if (!svg || !layer) return;
    // SVG fallback only. Transform an HTML layer: changing even the root SVG's CSS transform can
    // force layout and repaint of every clipped tile on each movement.
    const preview = tilted ? null : base;
    const { viewBox, scale } = preview ?? frame;
    if (preview) {
      const dx = (preview.camera.x - frame.camera.x) * frame.scale;
      const dy = (preview.camera.y - frame.camera.y) * frame.scale;
      // Limit the backing layer of a zoomed-in island. Drop the clip before
      // a long swipe or pinch can reveal an edge, once per gesture at most.
      if (frame.scale < scale || Math.max(Math.abs(dx), Math.abs(dy)) > PAN_OVERSCAN) {
        if (layer.style.clipPath) layer.style.clipPath = "";
      } else if (!layer.style.transform && preview.camera.zoom >= 3) {
        layer.style.clipPath = panClip.current;
      }
      layer.style.transform = `translate3d(${dx}px,${dy}px,0) scale(${frame.scale / scale})`;
    } else {
      layer.style.transform = "";
      layer.style.clipPath = layer.style.willChange && frame.camera.zoom >= 3 ? panClip.current : "";
    }
    if (layerOnly) return;
    if (svg.getAttribute("viewBox") !== viewBox) svg.setAttribute("viewBox", viewBox);
    if (!preview) svg.style.setProperty("--catan-camera-scale", String(scale));
    const nextZoom = String(frame.camera.zoom);
    if (svg.getAttribute("data-zoom") !== nextZoom) svg.setAttribute("data-zoom", nextZoom);
    if (tilted) {
      draw(svg, frame, { x: left, y: top, width, height }, { ...size, islandFit });
    }
  }, [svgRef, left, top, width, height, tilted, draw, size, islandFit, webgl, paintMap]);
  const { camera, viewBox, scale, reset, zoomBy, viewportProps, viewportRef, interactionActive, handleTap } = useBoardCamera(boardBounds, { ...size, islandFit }, {
    onFrame: paintCamera,
    onTouchLayer: webgl ? undefined : touchLayer, input,
    coordinateRef: cameraFrameRef, tilted,
  });
  useVictoryCamera(endTour, {
    game, camera, bounds: boardBounds, size,
    paint(frame) {
      paintCamera(frame, null, false);
      if (webgl) svgRef.current?.setAttribute("viewBox", frame.viewBox);
    },
  });
  const scenicMotion = islandVisible && !menuOpen && !interactionActive && !effectsBusy && (tilted || !batteryChoice);
  useLayoutEffect(() => {
    const cameraFrame = cameraFrameRef.current;
    if (!cameraFrame) return;
    const measure = () => {
      const rect = cameraFrame.getBoundingClientRect();
      // The fit frame can be smaller than the visible area under the HUD.
      const viewport = cameraFrame.parentElement!.getBoundingClientRect();
      const margins = [rect.top - viewport.top, viewport.right - rect.right, viewport.bottom - rect.bottom, rect.left - viewport.left];
      panClip.current = `inset(${margins.map(d => `${-Math.ceil(Math.max(0, d)) - PAN_OVERSCAN - 1}px`).join(" ")})`;
      if (mapLayerRef.current?.style.clipPath) mapLayerRef.current.style.clipPath = panClip.current;
      measureScene(rect);
      measureMap(rect, viewport);
      const { width, height } = rect;
      if (width && height) setSize((previous) => previous.measured && previous.width === width && previous.height === height ? previous : { width, height, measured: true });
      if (seaTarget) {
        const { width: worldWidth, height: worldHeight } = seaTarget.getBoundingClientRect();
        if (worldWidth && worldHeight) setWorldSize((previous) => previous.measured && previous.width === worldWidth && previous.height === worldHeight ? previous : { width: worldWidth, height: worldHeight, measured: true });
      }
    };
    measure(); const observer = new ResizeObserver(measure); observer.observe(cameraFrame);
    if (seaTarget) observer.observe(seaTarget);
    if (cameraFrame.parentElement) observer.observe(cameraFrame.parentElement);
    return () => observer.disconnect();
  }, [seaTarget, measureScene, measureMap, fullscreen]);
  useLayoutEffect(() => {
    const node = viewportRef.current;
    const info = infoRef.current;
    if (!node || !info) return;
    const hand = node.closest(".catan-play")?.querySelector<HTMLElement>(".catan-hand-bar");
    const cameraFrame = fullscreen ? cameraFrameRef.current : null;
    const measure = () => {
      const viewport = node.getBoundingClientRect(); const handBounds = hand?.getBoundingClientRect(); const infoBounds = info.getBoundingClientRect();
      const overlapsHand = handBounds && handBounds.bottom > viewport.top && handBounds.top < viewport.bottom && handBounds.right > infoBounds.left && handBounds.left < infoBounds.right;
      // The fullscreen camera starts below the safe-area HUD, even though the map viewport reaches the edge.
      const frameTop = cameraFrame ? cameraFrame.getBoundingClientRect().top : viewport.top;
      const top = Math.max(viewport.top, frameTop, overlapsHand ? handBounds.bottom : viewport.top) - viewport.top + 8;
      node.style.setProperty("--catan-inspection-top", `${top}px`);
    };
    measure(); const observer = new ResizeObserver(measure); observer.observe(node); observer.observe(info); if (hand) observer.observe(hand);
    if (cameraFrame) observer.observe(cameraFrame);
    window.addEventListener("resize", measure);
    return () => { observer.disconnect(); window.removeEventListener("resize", measure); };
  }, [fullscreen, viewportRef, inspection]);
  const inspectBuilding = (id: number) => setInspect({ id, gameId: game.id });
  const activate = (id: number) => {
    if (disabled) return;
    if (mode === "city" && board.vertices[id]?.owner) inspectBuilding(id);
    onSelect(id);
  };
  const hitRadius = (tilted ? 30 : 24) / scale;
  const elevation = tilted ? islandProjection(camera, boardBounds, size).elevation : 0;
  const buildingTargets = board.vertices.filter(vertex => vertex.owner && vertex.building).map(vertex => {
    const city = vertex.building === "city" || (tilted && mode === "city" && buildingPreview?.id === vertex.id);
    return { vertex, ...buildingTarget(vertex.x, vertex.y, city, hitRadius * 2, elevation) };
  });
  const placementPoints = choices.map((id) => {
    if (mode === "road") {
      const edge = board.edges[id]; const a = board.vertices[edge.a]; const b = board.vertices[edge.b];
      return { id, x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
    }
    const point = mode === "robber" ? board.hexes[id] : board.vertices[id];
    return { id, x: point.x, y: point.y };
  });
  const tapPoint = (event: React.MouseEvent<SVGGElement>) => {
    if (webgl && event.currentTarget.ownerSVGElement) {
      const area = event.currentTarget.ownerSVGElement.getBoundingClientRect();
      return { x: camera.x + (event.clientX - area.left - area.width / 2) / scale,
        y: camera.y + (event.clientY - area.top - area.height / 2) / scale };
    }
    const svg = event.currentTarget.ownerSVGElement; const matrix = event.currentTarget.getScreenCTM();
    if (!svg || !matrix) return null;
    const point = svg.createSVGPoint(); point.x = event.clientX; point.y = event.clientY;
    return point.matrixTransform(matrix.inverse());
  };
  const inspectBuildingAt = (point: AmbientPoint) => {
    let nearest: number | undefined;
    let distance = Infinity;
    for (const { vertex, body, tower } of buildingTargets) {
      for (const rect of [body, tower]) {
        if (!rect || point.x < rect.x || point.x > rect.x + rect.width || point.y < rect.y || point.y > rect.y + rect.height) continue;
        const d = Math.hypot(rect.x + rect.width / 2 - point.x, rect.y + rect.height / 2 - point.y);
        if (d < distance) { nearest = vertex.id; distance = d; }
      }
    }
    if (nearest === undefined) setInspect(null);
    else inspectBuilding(nearest);
    return nearest;
  };
  // Overlapping touch areas resolve to the closest marked place, rather than SVG paint order.
  const activateAt = (point: AmbientPoint, robberTarget?: number) => {
    if (!mode || !placementPoints.length) return;
    if (mode === "robber") {
      // Building hit areas sit above terrain; preserve the underlying field choice.
      const hex = robberTarget === undefined ? board.hexes.slice().reverse().find((hex) => choices.includes(hex.id) && pointInPolygon(point, hex.vertices.map((id) => board.vertices[id]))) : board.hexes[robberTarget];
      if (hex) activate(hex.id);
      return;
    }
    const nearest = placementPoints.reduce((best, target) => Math.hypot(target.x - point.x, target.y - point.y) < Math.hypot(best.x - point.x, best.y - point.y) ? target : best);
    if (Math.hypot(nearest.x - point.x, nearest.y - point.y) <= Math.max(22, hitRadius)) activate(nearest.id);
  };
  const activateFromTap = (id: number, point: AmbientPoint | null) => {
    if (!point) {
      if (mode === "robber") setInspect(null);
      activate(id); return;
    }
    inspectBuildingAt(point);
    activateAt(point, mode === "robber" ? id : undefined);
  };
  const inspectFromTap = (id: number, point: AmbientPoint | null) => {
    if (!point) {
      inspectBuilding(id);
      if (mode === "city" && choices.includes(id)) activate(id);
      return;
    }
    const hit = inspectBuildingAt(point);
    if (tilted && mode === "city" && hit !== undefined && choices.includes(hit)) activate(hit);
    else activateAt(point);
  };
  const interactive = (id: number, label: string, run?: (point: AmbientPoint | null) => void) => ({
    role: "button" as const, tabIndex: disabled ? -1 : 0, "aria-label": label, "aria-pressed": run ? undefined : selected === id, "aria-disabled": disabled,
    onClick: (event: React.MouseEvent<SVGGElement>) => {
      if (disabled) return;
      event.stopPropagation();
      const point = event.detail ? tapPoint(event) : null;
      if (event.detail && !point) return;
      handleTap(event, () => run ? run(point) : activateFromTap(id, point));
    },
    onKeyDown: (e: React.KeyboardEvent) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); if (!disabled) { if (run) run(null); else activateFromTap(id, null); } } },
  });
  const highlight = (kind: "field" | "placement" | "building", id: number) => ({
    "data-map-kind": kind, "data-map-id": id,
    onFocus: (e: React.FocusEvent) => { if (e.currentTarget.matches(":focus-visible")) mark({ kind, id, focus: true }, true); },
    onBlur: () => mark(null, true),
    onPointerEnter: (e: React.PointerEvent) => { if (e.pointerType === "mouse" && !e.buttons) mark({ kind, id, focus: false }, false); },
    onPointerLeave: (e: React.PointerEvent) => { if (e.pointerType === "mouse" && !e.buttons) mark(null, false); },
  });
  const handleViewportKey = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.target !== event.currentTarget || event.defaultPrevented || event.nativeEvent.isComposing || event.altKey || event.ctrlKey || event.metaKey) return;
    if (event.key !== "+" && event.key !== "-") return;
    event.preventDefault();
    zoomBy(event.key === "+" ? BOARD_ZOOM_STEP : 1 / BOARD_ZOOM_STEP);
  };
  const navigationHintId = `${artId}-navigation-hint`;
  const unlockLabel = newDesigns === 1 ? "Ein neues Inseldesign freigeschaltet" : `${newDesigns} neue Inseldesigns freigeschaltet`;
  const seaSurface = <CatanSeaBackground width={seaViewport.width} height={seaViewport.height} size={Math.max(seaViewport.width, seaViewport.height)} x={0} y={0} active={islandVisible && seaViewport.measured} ambientEnabled={false} waterEnabled={false} />;
  // Only the controls move into the shared toolbar; the camera and map stay mounted.
  const controls = <><div className="catan-board-controls">
    {viewControls && <Button type="button" variant="outline" size="icon" className="catan-settings-button"
      data-catan-menu-trigger="einstellungen" data-catan-view={viewControls.view} aria-busy={loading}
      aria-label="Einstellungen öffnen" title={newDesigns ? unlockLabel : "Einstellungen"} aria-haspopup="dialog"
      aria-describedby={newDesigns ? `${artId}-unlocks` : undefined}
      aria-expanded={viewControls.settingsOpen} aria-controls={viewControls.settingsId} onClick={viewControls.openSettings}>
      <Settings aria-hidden="true" />
      {newDesigns > 0 && <span className="catan-unlock"><span aria-hidden="true">{newDesigns}</span><span id={`${artId}-unlocks`} className="sr-only" role="status">{unlockLabel}</span></span>}
    </Button>}
    <Button type="button" variant="outline" size="icon" className="catan-map-overview" aria-label="Ganze Insel anzeigen und zentrieren" title="Ganze Insel zentrieren" onClick={() => { reset(); setInspect(null); }}><LocateFixed /></Button>
  </div>
    {mapPings && <Button ref={pingToggle} type="button" className="catan-map-ping-toggle" variant="ghost" size="icon"
      disabled={!canPing} aria-label="Karten-Ping" aria-pressed={!!pingMode}
      title={!canPing ? "Karten-Pings benötigen eine Live-Verbindung" : pingMode ? "Karten-Ping abbrechen" : "Stelle auf der Karte markieren"}
      onClick={event => {
        setInspect(null);
        setPingMode(pingMode ? null : event.detail === 0 ? "keyboard" : "tap");
      }}><MapPin /></Button>}
  </>;
  return <section className="catan-board-panel" aria-label="Catan-Spielbrett">
    <span className="sr-only" id={navigationHintId}>Insel verschieben. Mit zwei Fingern, dem Mausrad oder den Tasten Plus und Minus zoomen.
      {!tilted && " Mit einem Finger zweimal tippen und beim zweiten Tipp nach unten zum Hineinzoomen oder nach oben zum Herauszoomen ziehen."}</span>
    {/* eslint-disable-next-line jsx-a11y/no-noninteractive-element-interactions, jsx-a11y/no-noninteractive-tabindex -- The map viewport groups selectable targets and handles keyboard zoom. */}
    <div className="catan-board-map"><div className="catan-board-viewport" role="group" tabIndex={0}
      ref={viewportRef}
      inert={!!endTour} data-victory-tour={!!endTour || undefined}
      aria-label="Catan-Kartensteuerung"
      aria-describedby={navigationHintId}
      aria-keyshortcuts="Plus -"
      onKeyDown={handleViewportKey}
      data-catan-frozen={seaTarget === undefined && winterEnabled ? true : undefined}
      data-renderer={tilted ? "3d" : webgl ? "webgl" : "svg"}
      data-catan-time-of-day={tilted ? time : undefined}
      data-interacting={interactionActive}
      data-catan-2d={tilted ? undefined : true}
      {...viewportProps}
      onClick={event => { if (inspection) handleTap(event, () => setInspect(null)); }}
    >
      {!tilted && <canvas className="catan-map-canvas" ref={canvas} aria-hidden="true" />}
      {!tilted && !webgl && (seaTarget ? createPortal(seaSurface, seaTarget) : seaTarget === undefined ? seaSurface : null)}
      <div className="catan-scene" ref={surface} aria-hidden="true" />
      <div className="catan-camera-frame" ref={cameraFrameRef}><div className="catan-map-layer" ref={mapLayerRef}>
      {/* WebGL keeps just the accessible targets. Their geometry moves once when a gesture settles. */}
      <svg ref={svgRef} className="catan-board" data-catan-input={webgl || undefined} data-catan-3d={tilted || undefined} viewBox={viewBox} style={{ "--catan-camera-scale": scale } as CSSProperties} role="group" aria-label="Insel mit Landschaften, Häfen, Straßen und Siedlungen" data-zoom={camera.zoom} data-catan-ambient-active={!batterySaver && ambientEnabled && islandVisible && !interactionActive && !effectsBusy} data-catan-atmosphere-active={!batterySaver && ambientEnabled && islandVisible} data-catan-water-enabled={!batterySaver && waterMotionEnabled} data-catan-frozen={winterEnabled || undefined}>
        <title>Catan – Spielbrett</title>
        {tilted && <defs>
          <radialGradient id={`${artId}-token-light`}>
            <stop offset="56%" stopColor="#ffdc8a" stopOpacity=".4" />
            <stop offset="74%" stopColor="#ffbd61" stopOpacity=".14" />
            <stop offset="100%" stopColor="#ffbd61" stopOpacity="0" />
          </radialGradient>
        </defs>}
        {!webgl && <BoardDefinitions artId={artId} geometry={geometry} players={game.players} board={board} artwork={artwork} pastureReady={pastureReady} robberSrc={robberSrc} buildingStyle={buildingStyle} />}
        <g ref={world} data-catan-ground="">
        {!webgl && !tilted && <g aria-hidden="true" className="catan-shoreline" pointerEvents="none">
          <path data-catan-coast="shallows" d={shoreline} fill="none" stroke="#79b9ac" strokeOpacity=".23" strokeWidth="12" strokeLinejoin="round" />
          <path data-catan-coast="sand" d={shoreline} fill="none" stroke="#d5c196" strokeOpacity=".58" strokeWidth="5" strokeLinejoin="round" />
        </g>}
        {board.hexes.map((hex, i) => {
          const enabled = mode === "robber" && choices.includes(hex.id);
          const name = hex.resource === "desert" ? "Wüste" : RESOURCE_INFO[hex.resource].terrain;
          const playable = !mode && hex.resource !== "desert";
          const regionAction = () => { setInspect(null); if (hex.resource !== "desert") onInspect?.(hex.resource); };
          return <g key={hex.id} {...(enabled || playable ? highlight("field", hex.id) : {})} className={enabled || playable ? "catan-map-target" : undefined} {...(enabled ? interactive(hex.id, `Räuber auf Feld ${hex.id + 1}: ${name}${hex.number ? `, Zahl ${hex.number}` : ""}`) : playable ? interactive(hex.id, `Rohstoffton abspielen: ${RESOURCE_INFO[hex.resource as Resource].label}, Feld ${hex.id + 1}`, regionAction) : {})}>
            <FieldArtwork artId={artId} hex={hex} name={name} points={polygons[i]} blocked={hex.id === game.robberHex} tilted={tilted || webgl} />
          </g>;
        })}
        {!webgl && <>
        {!tilted && <g className="catan-hex-seams" aria-hidden="true" pointerEvents="none">
          <path className="catan-hex-seam-shadow" d={seamPath} fill="none" vectorEffect="non-scaling-stroke" />
          <path className="catan-hex-seam-light" d={seamPath} fill="none" vectorEffect="non-scaling-stroke" />
        </g>}
        <polygon className="catan-robber-territory" style={tilted ? { stroke: `url(#${artId}-robber-edge)` } : undefined} points={robberHex.vertices.map((id) => {
          const vertex = board.vertices[id];
          return `${robberHex.x + (vertex.x - robberHex.x) * .91},${robberHex.y + (vertex.y - robberHex.y) * .91}`;
        }).join(" ")} vectorEffect="non-scaling-stroke" pointerEvents="none" aria-hidden="true" />
        {!tilted && <CatanAmbientIsland game={game} artId={artId} viewBox={viewBox} boardBounds={boardBounds} scale={scale} active={islandVisible} interacting={interactionActive && ambientEnabled} enabled={false} waterEnabled={false} winterEnabled={winterEnabled} effectsBusy={effectsBusy} cleanPasture={pastureReady} externalPedestrians previewKind={ambientPreviewKind} previewAtmosphere={ambientPreviewAtmosphere} />}
        <g ref={boardEffectsRef} className="catan-board-effects" pointerEvents="none" aria-hidden="true" />
        <HarborsAndRoads board={board} players={game.players} artId={artId} ports={ports} tilted={tilted} />
        </>}
        <LongestRoute game={game} active={scenicMotion} tilted={tilted} />
        {!webgl && <>
        <g ref={rollEffectsRef} className="catan-roll-effects" pointerEvents="none" aria-hidden="true" />
        {board.hexes.filter((hex) => hex.id !== game.robberHex).map((hex) => <HexNumber key={hex.id} artId={artId} hex={hex} tilted={tilted} />)}
        {mode === "robber" && board.hexes.filter((hex) => choices.includes(hex.id) && hex.id !== selected).map((hex) => <circle key={`robber-choice-${hex.id}`} cx={hex.x} cy={hex.y} r="46" fill="none" stroke="#fff5c3" strokeDasharray="4 6" strokeWidth="2" pointerEvents="none" aria-hidden="true" />)}
        {selectedHex && <polygon className="catan-hex-selection" points={selectedHex.vertices.map((id) => `${board.vertices[id].x},${board.vertices[id].y}`).join(" ")} fill="none" stroke="#fff5c3" strokeWidth="3" strokeLinejoin="round" vectorEffect="non-scaling-stroke" pointerEvents="none" aria-hidden="true" />}
        {!tilted && <use className="catan-ambient-pedestrians" href={`#${artId}-ambient-pedestrians`} pointerEvents="none" aria-hidden="true" />}
        {!tilted && <Buildings board={board} players={game.players} artId={artId} winterEnabled={winterEnabled} buildingStyle={buildingStyle} upgrading={mode === "city" ? buildingPreview?.id : undefined} />}
        {!tilted && buildingPreview && game.me && (mode === "settlement" || mode === "city") && <g className="catan-building-preview" pointerEvents="none" aria-hidden="true" data-catan-building-preview={buildingPreview.id}>
          <BuildingPiece id={artId} building={mode} colorIndex={game.me.color} x={buildingPreview.x} y={buildingPreview.y} winterEnabled={winterEnabled} buildingStyle={buildingStyle} />
        </g>}
        </>}
        {buildingTargets.map(({ vertex, body, tower }) => {
          const owner = game.players.find((player) => player.id === vertex.owner)!;
          const label = `${vertex.building === "city" ? "Stadt" : "Siedlung"} · ${owner.name}`;
          return <g key={vertex.id} {...highlight("building", vertex.id)} className="catan-map-target" data-catan-building-target={vertex.id} {...interactive(vertex.id, `Besitzer ansehen: ${label}, Kreuzung ${vertex.id + 1}`, (point) => inspectFromTap(vertex.id, point))} aria-expanded={inspection?.id === vertex.id} aria-controls={infoId}>
            <rect className="catan-building-hit-area" {...body} fill="transparent" />
            {tower && <rect className="catan-tower-hit-area" {...tower} fill="transparent" />}
            {!webgl && <rect className="catan-target-focus" {...body} rx="5" fill="none" stroke="#fff5c3" strokeWidth="2" vectorEffect="non-scaling-stroke" pointerEvents="none" />}
          </g>;
        })}
        {mode === "road" && choices.map((id) => {
          const edge = board.edges[id]; const a = board.vertices[edge.a]; const b = board.vertices[edge.b];
          return <g key={id} {...highlight("placement", id)} className="catan-map-target" data-catan-build-target="" {...interactive(id, `Straße auf Weg ${id + 1} bauen`)}>
            <circle cx={(a.x + b.x) / 2} cy={(a.y + b.y) / 2} r={Math.max(22, hitRadius)} fill="transparent" />
            {!webgl && <>
            <line className="catan-target-focus" x1={a.x * .8 + b.x * .2} y1={a.y * .8 + b.y * .2} x2={b.x * .8 + a.x * .2} y2={b.y * .8 + a.y * .2} fill="none" stroke="#fff5c3" strokeWidth={(selected === id ? 9 : 6) * scale + 6} strokeLinecap="round" vectorEffect="non-scaling-stroke" pointerEvents="none" />
            <line className="catan-road-target" x1={a.x * .8 + b.x * .2} y1={a.y * .8 + b.y * .2} x2={b.x * .8 + a.x * .2} y2={b.y * .8 + a.y * .2} stroke={selected === id ? "#ffe7a1" : "#ffe3a4a0"} strokeWidth={selected === id ? 9 : 6} strokeLinecap="round" />
            </>}
          </g>;
        })}
        {(mode === "settlement" || mode === "city") && choices.map((id) => {
          const v = board.vertices[id];
          const radius = camera.zoom >= 2 || selected === id ? 18 : 7;
          return <g key={id} {...highlight("placement", id)} className="catan-map-target" data-catan-build-target="" {...interactive(id, `${mode === "city" ? "Stadt" : "Siedlung"} auf Kreuzung ${id + 1} bauen`)}>
            <circle cx={v.x} cy={v.y} r={Math.max(22, hitRadius)} fill="transparent" />
            {!webgl && <>
            <circle className="catan-target-focus" cx={v.x} cy={v.y} r={radius + 5} fill="none" stroke="#fff5c3" strokeWidth="2" vectorEffect="non-scaling-stroke" pointerEvents="none" />
            <circle className="catan-vertex-target" cx={v.x} cy={v.y} r={radius} fill={buildingPreview?.id === id ? "transparent" : selected === id ? "#ffe7a1" : "#162b34"} stroke="#ffe7a1" strokeWidth="3" />
            {(camera.zoom >= 2 || selected === id) && <text x={v.x} y={v.y + (buildingPreview?.id === id ? 29 : 5)} fontSize={buildingPreview?.id === id ? 13 : 18} textAnchor="middle" fill={selected === id && buildingPreview?.id !== id ? "#162b34" : "#ffe7a1"}>{selected === id ? "✓" : "+"}</text>}
            </>}
          </g>;
        })}
        {!webgl && <g ref={effectsRef} className="catan-construction-effects" pointerEvents="none" aria-hidden="true" />}
        <g className="catan-robber-layer" data-catan-robber={robberHex.id} role="img" aria-label={`Räuber auf Feld ${robberHex.id + 1} – blockiert den Ertrag`} pointerEvents="none">
          {!webgl && <>
          <HexNumber artId={artId} hex={robberHex} blocked tilted={tilted} />
          {!tilted && <RobberPiece id={artId} x={robberHex.x} y={robberHex.y} number={robberHex.number} />}
          <g className="catan-robber-status" transform={`translate(${robberHex.x + (robberHex.number ? 17 : 13)} ${robberHex.y + (robberHex.number ? 17 : 13)})`} aria-hidden="true">
            <circle r="7" />
            <path d="M-2-1v-2a2 2 0 0 1 4 0v2M-3.25-1h6.5v5.25h-6.5z" />
          </g>
          </>}
        </g>
        </g>
      </svg>
      </div>
      {mapPings && <MapPingLayer key={game.id} ref={pingLayer} game={game} options={mapPings} bounds={boardBounds}
        size={{ ...size, islandFit }} tilted={tilted} />}
      </div>
      <IslandWeather gameId={game.id} active={weatherEnabled && scenicMotion} night={tilted && time === "night"} serverOffsetMs={serverOffsetMs} />
      {pingMode && <MapPingTarget toggle={pingToggle} ground={world} layer={pingLayer} keyboard={pingMode === "keyboard"} close={closePing} handleTap={handleTap} />}
      {!pingMode && viewControls?.notice && !viewControls.settingsOpen && <p className="catan-board-field-info" role="status">{viewControls.notice}</p>}
      {inspectedBuilding?.building && inspectedOwner && <p
        ref={infoRef}
        id={infoId}
        className="catan-board-field-info"
        style={{
          top: "var(--catan-inspection-top,8px)",
          left: fullscreen ? "calc(var(--catan-camera-inset-left,0px) + 8px)" : undefined,
          maxWidth: fullscreen ? "min(360px,calc(100% - var(--catan-camera-inset-left,0px) - var(--catan-camera-inset-right,0px) - 16px))" : undefined,
        }}
        role="status"
        aria-atomic="true"
      >{inspectedBuilding.building === "city" ? "Stadt" : "Siedlung"} · {inspectedOwner.name}</p>}
    </div>
    {controlsTarget ? createPortal(controls, controlsTarget) : controls}</div>
  </section>;
}

export function boardAction(mode: BoardMode, position: number): CatanAction | null {
  if (!mode) return null;
  return mode === "robber" ? { type: "move_robber", hex: position } : { type: "build", building: mode, position };
}
