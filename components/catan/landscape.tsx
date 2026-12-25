import type { CatanBuildingStyle, CatanShipStyle } from "@/lib/catan-rewards";
import { BUILDING_ART } from "./building-art";
import { cargoVessel } from "./cargo-art";
import type { CSSProperties } from "react";
import { PLAYER_COLORS, type Board, type Resource } from "@/lib/catan";
import { HARBOR_BOAT_SIZE, harborMooringPath, type HarborLayout } from "@/lib/catan-harbor";
import { robberMarkerOffset } from "@/lib/catan-presentation";
import { NumberBackdropDefinitions } from "./number-backdrop";

export const TERRAIN_CELLS: Record<Resource | "desert", readonly [number, number]> = {
  wood: [0, 0], wool: [1, 0], grain: [2, 0],
  brick: [0, 1], ore: [1, 1], desert: [2, 1],
};
const TERRAIN_FALLBACKS = { wood: "#3d5431", wool: "#78904e", grain: "#c6a264", brick: "#a57957", ore: "#788384", desert: "#ceae79" };
export const CATAN_TERRAIN_ARTWORK = {
  classic: { terrainSrc: "/catan/terrain-atlas-v4.jpg", pastureSrc: "/catan/pasture-v2.png" },
  winter: { terrainSrc: "/catan/terrain-atlas-winter-v1.jpg", pastureSrc: "/catan/pasture-winter-v1.jpg" },
};
export const CATAN_ROBBER_ARTWORK = {
  classic: "/catan/robber-v2.png",
  winter: "/catan/robber-winter-v1.png",
};

// Compute the matte paints once so ownership and camera updates can reuse them.
export const ROAD_PAINTS = PLAYER_COLORS.map((base) => {
  const tint = (target: string, amount: number) => `#${[1, 3, 5].map((offset) => Math.round(
    parseInt(base.slice(offset, offset + 2), 16) * (1 - amount) + parseInt(target.slice(offset, offset + 2), 16) * amount,
  ).toString(16).padStart(2, "0")).join("")}`;
  return { base, light: tint("#fff1d7", .16), shade: tint("#263c37", .14) };
});

export const BUILDING_ATLAS_COLUMNS = 4;
export const BLUE_ROOF_COLUMN = 1;
export const CITY_SIZE = 56;
export const CITY_BASELINE = .81;
// The atlas columns share the same façades. These paths follow the plaster below the eaves in each 100 × 100 cell.
export const BUILDING_WALLS = {
  settlement: [
    "M20 56 35 41 50 58 50 84 47 84 46 76 44 74 41 74 39 79 25 78 25 69 20 67Z",
    "M54 64 83 49 83 60 81 63 77 63 73 67 71 71 67 71 64 75 56 81 54 83Z",
  ],
  city: [
    "M33 29 41 23 52 36 52 64 48 71 37 70 36 61 37 53 38 50 34 46 33 42Z",
    "M55 36 72 28 72 34 68 37 68 41 55 48Z",
    "M5 50 14 44 23 54 23 73 20 71 18 68 16 68 13 66 9 65 6 62 5 63Z",
    "M25 57 37 52 36 64 34 70 29 73 25 75Z",
    "M54 53 65 62 65 74 64 76 57 74 54 70Z",
    "M67 61 76 54 76 68 73 71 68 76Z",
    "M79 54 95 45 96 56 93 58 92 62 86 65 83 69 79 70Z",
  ],
};
// The roof ridges share normalized coordinates across all four atlas columns.
export const ROOF_SNOW = {
  settlement: "M41 34Q52 30 64 24Q68 22 71 26L77 33Q73 34 70 31Q66 35 61 32Q53 37 49 35Q45 38 41 34Z M69 43Q75 40 80 39L84 44Q81 47 76 46Q72 49 69 43Z",
  city: "M44 23Q53 19 62 13Q65 12 68 16L71 21Q67 23 64 20Q60 25 56 22Q49 27 44 23Z M24 39Q30 36 33 37L37 43Q32 46 27 43Q23 47 20 44Z M76 36Q81 34 86 31L91 36Q87 39 84 38Q80 43 76 40Z",
};
// Lift the plaster's midtones so façades read at island scale while retaining the dark recesses and painted highlights.
export const WALL_LIGHTNESS = "0 .125 .274 .46 .628 .761 .866 .943 1";
// Retain the tile shading when replacing blue with the owner's color.
// The deeper cobalt on the reward sheet carries more light in blue.
function roofTints(green: number, saturation = 1) {
  return PLAYER_COLORS.map((color) => {
    const channels = [1, 3, 5].map(offset => parseInt(color.slice(offset, offset + 2), 16));
    const mean = (channels[0] + channels[1] + channels[2]) / 3;
    return channels.map(channel => {
      const strength = (mean + (channel - mean) * saturation) / (255 * .68);
      return `0 ${(green * strength).toFixed(4)} ${((1 - green) * strength).toFixed(4)} 0 0`;
    }).join(" ");
  });
}
export const ROOF_TINTS = roofTints(.56);
export const DESIGN_TINTS = roofTints(.3, 1.65);
export const DESIGN_INK = "#281e22";

function BuildingRoofTints({ id, classic }: { id: string; classic: boolean }) {
  return (classic ? ROOF_TINTS : DESIGN_TINTS).map((tint, index) => classic && index < BUILDING_ATLAS_COLUMNS ? null :
    <filter key={index} id={`${id}-roof-${index}`} x={-CITY_SIZE / 2} y={-CITY_SIZE * CITY_BASELINE} width={CITY_SIZE} height={CITY_SIZE} filterUnits="userSpaceOnUse" colorInterpolationFilters="sRGB">
    {/* Blue in excess of red selects the roof while leaving the warm walls and foliage intact. */}
    <feColorMatrix in="SourceGraphic" values="0 0 0 0 0  0 0 0 0 0  0 0 0 0 0  -6 0 6 0 -.22" result="roofMask" />
    <feColorMatrix in="SourceGraphic" values={`${tint}  0 0 0 1 0`} result="tint" />
    <feComposite in="tint" in2="roofMask" operator="in" result="tintedRoof" />
    <feComposite in="SourceGraphic" in2="roofMask" operator="out" result="rest" />
    <feComposite in="tintedRoof" in2="rest" operator="arithmetic" k2="1" k3="1" result="painted" />
    {!classic && <>
      <feMorphology in="SourceAlpha" operator="dilate" radius="1" result="edge" />
      <feFlood floodColor={DESIGN_INK} />
      <feComposite in2="edge" operator="in" result="outline" />
      <feComposite in="painted" in2="outline" operator="over" />
    </>}
  </filter>);
}

// Six scenes share one image request. Nested view boxes select the atlas cells;
// the board's hexagonal clip paths trim them without stretching the terrain.
export function LandscapeDefinitions({ id, cleanPasture = false, artwork = CATAN_TERRAIN_ARTWORK.classic, robberSrc = CATAN_ROBBER_ARTWORK.classic, buildingStyle = "classic" }: {
  id: string; cleanPasture?: boolean; artwork?: typeof CATAN_TERRAIN_ARTWORK.classic; robberSrc?: string; buildingStyle?: CatanBuildingStyle;
}) {
  const classic = buildingStyle === "classic";
  const atlas = BUILDING_ART[buildingStyle];
  return <>
    <NumberBackdropDefinitions id={id} cells={TERRAIN_CELLS} terrainSrc={artwork.terrainSrc} pastureSrc={cleanPasture ? artwork.pastureSrc : undefined} />
    <image id={`${id}-terrain-atlas`} href={artwork.terrainSrc} width="324" height="216" preserveAspectRatio="none" />
    <image id={`${id}-buildings-atlas`} href={atlas.src} width={classic ? BUILDING_ATLAS_COLUMNS * 100 : atlas.width} height={classic ? 200 : atlas.height} preserveAspectRatio="none" />
    {classic && Object.entries(BUILDING_WALLS).map(([building, paths]) => <clipPath key={building} id={`${id}-${building}-walls`} clipPathUnits="userSpaceOnUse"><path d={paths.join(" ")} /></clipPath>)}
    {classic && <filter id={`${id}-wall-light`} x="0" y="0" width="100" height="100" filterUnits="userSpaceOnUse" colorInterpolationFilters="sRGB">
      <feComponentTransfer>
        <feFuncR type="table" tableValues={WALL_LIGHTNESS} />
        <feFuncG type="table" tableValues={WALL_LIGHTNESS} />
        <feFuncB type="table" tableValues={WALL_LIGHTNESS} />
      </feComponentTransfer>
    </filter>}
    <BuildingRoofTints id={id} classic={classic} />
    <image id={`${id}-harbor-atlas`} href="/catan/harbor-atlas-v3.png" width="200" height="100" preserveAspectRatio="none" />
    <clipPath id={`${id}-boat-sprite-clip`} clipPathUnits="userSpaceOnUse"><rect x={-HARBOR_BOAT_SIZE / 2} y={-HARBOR_BOAT_SIZE / 2} width={HARBOR_BOAT_SIZE} height={HARBOR_BOAT_SIZE} /></clipPath>
    <image id={`${id}-robber`} href={robberSrc} width="40" height="40" />
    {cleanPasture && <image id={`${id}-pasture`} href={artwork.pastureSrc} width="108" height="108" preserveAspectRatio="none" />}
    {Object.entries(TERRAIN_CELLS).map(([resource, [column, row]]) => <g key={resource} id={`${id}-${resource}`}>
      <rect x="-54" y="-54" width="108" height="108" fill={TERRAIN_FALLBACKS[resource as Resource | "desert"]} />
      <svg x="-54" y="-54" width="108" height="108" viewBox={resource === "wool" && cleanPasture ? "0 0 108 108" : `${column * 108} ${row * 108} 108 108`} overflow="hidden">
        <use href={`#${id}-${resource === "wool" && cleanPasture ? "pasture" : "terrain-atlas"}`} />
      </svg>
    </g>)}
  </>;
}

export function Landscape({ id, resource, x, y, mirrored = false, blocked = false }: { id: string; resource: Resource | "desert"; x: number; y: number; mirrored?: boolean; blocked?: boolean }) {
  return <use className={`catan-landscape${blocked ? " is-blocked" : ""}`} href={`#${id}-${resource}`} transform={`translate(${x} ${y})${mirrored ? " scale(-1 1)" : ""}`} aria-hidden="true" />;
}

export function RobberPiece({ id, x, y, number }: { id: string; x: number; y: number; number: number | null }) {
  const offset = robberMarkerOffset(number);
  return <g className="catan-robber-piece" data-catan-robber-traveller="" transform={`translate(${x} ${y})`} aria-hidden="true">
    <ellipse className="catan-robber-shadow" cy={offset + 14} rx="12" ry="3" />
    <circle className="catan-robber-medallion" cy={offset} r="15" vectorEffect="non-scaling-stroke" />
    <use href={`#${id}-robber`} transform={`translate(-16 ${offset - 16}) scale(.8)`} />
  </g>;
}

export function HarborSeaClip({ id, board, bounds }: { id: string; board: Board; bounds: { x: number; y: number; width: number; height: number } }) {
  const { x, y, width, height } = bounds;
  const sea = `M${x} ${y}h${width}v${height}h${-width}Z`;
  const land = board.hexes.map((hex) => `M${hex.vertices.map((vertex) => `${board.vertices[vertex].x} ${board.vertices[vertex].y}`).join("L")}Z`).join("");
  // A vector clip protects the ropes at stepped coast corners without an
  // island-sized offscreen alpha mask for every animated vessel.
  return <clipPath id={`${id}-harbor-sea-clip`} clipPathUnits="userSpaceOnUse"><path d={`${sea}${land}`} clipRule="evenodd" /></clipPath>;
}

export function HarborIllustration({ id, layout, phase = 0, shipStyle = "classic" }: { id: string; layout: HarborLayout; phase?: number; shipStyle?: CatanShipStyle }) {
  const motionStyle = { "--catan-boat-delay": `${-phase * 1.13}s`, "--catan-boat-period": `${5.5 + phase % 3}s` } as CSSProperties;
  const mooringStyle = { ...motionStyle, "--catan-mooring-from": `path("${harborMooringPath(layout, 0)}")`, "--catan-mooring-to": `path("${harborMooringPath(layout, 1)}")` } as CSSProperties;
  const atlasScale = HARBOR_BOAT_SIZE / 100;
  return <g className="catan-harbor-illustration" aria-hidden="true">
    <g className="catan-harbor-pier" transform={`translate(${layout.coast.x} ${layout.coast.y}) rotate(${layout.angle})`}>
    <svg x="-6" y="-22" width="44" height="44" viewBox="0 0 100 100" overflow="hidden">
      <use href={`#${id}-harbor-atlas`} />
    </svg>
    </g>
    {/* The layout reserves the entire sway envelope outside every land hex,
        label and neighboring boat, so the sprite itself needs no sea mask. */}
    <g transform={`translate(${layout.boat.x} ${layout.boat.y})`} data-catan-boat-heading={layout.heading}>
      <g className="catan-ambient-boat" style={motionStyle}>
        {/* A fixed local crop avoids nested viewports and cloned atlas bounds
            changing the animation's reference box as the map zooms. */}
        <g clipPath={`url(#${id}-boat-sprite-clip)`}>
          {shipStyle === "classic" ? <image href="/catan/boats-directions-v1.png" x={-(layout.heading % 3 + .5) * HARBOR_BOAT_SIZE} y={-(Math.floor(layout.heading / 3) + .5) * HARBOR_BOAT_SIZE} width={300 * atlasScale} height={200 * atlasScale} preserveAspectRatio="none" />
            : <g transform={`rotate(${Math.atan2(layout.pierAnchor.y - layout.boat.y, layout.pierAnchor.x - layout.boat.x) * 180 / Math.PI}) scale(1.15)`}>
              {cargoVessel(shipStyle, false).map(([fill, d]) => <path key={d} d={d} fill={fill} />)}
            </g>}
        </g>
      </g>
    </g>
    <path className="catan-harbor-mooring" style={mooringStyle} d={harborMooringPath(layout)} clipPath={`url(#${id}-harbor-sea-clip)`} fill="none" stroke="#c4ac82" strokeWidth=".7" opacity=".85" vectorEffect="non-scaling-stroke" />
  </g>;
}

export function BuildingPiece({ id, building, colorIndex, x, y, winterEnabled = false, buildingStyle = "classic" }: { id: string; building: "settlement" | "city"; colorIndex: number; x: number; y: number; winterEnabled?: boolean; buildingStyle?: CatanBuildingStyle }) {
  const city = building === "city";
  const size = city ? CITY_SIZE : 44;
  const design = buildingStyle === "classic" ? null : BUILDING_ART[buildingStyle][building];
  const tinted = !!design || colorIndex >= BUILDING_ATLAS_COLUMNS;
  const cropX = (tinted ? BLUE_ROOF_COLUMN : colorIndex) * 100;
  const cropY = city ? 100 : 0;
  const atlas = `#${id}-buildings-atlas`;
  // The two atlas rows have different transparent margins below the buildings.
  const baseline = city ? CITY_BASELINE : .88;
  const frame = design?.frame ?? { x: 0, y: 0, width: 100, height: 100 };
  const crop = design ?? { x: cropX, y: cropY, width: 100, height: 100 };
  return <g className="catan-building-piece" data-building={building} data-design={buildingStyle} transform={`translate(${x} ${y})`} aria-hidden="true">
    <ellipse cy="9" rx={city ? 24 : 16} ry="4" fill="#142725" opacity=".3" />
    <g transform="translate(0 11)"><g className="catan-building-structure" filter={tinted ? `url(#${id}-roof-${colorIndex})` : undefined}>
      <svg x={size * (frame.x / 100 - .5)} y={size * (frame.y / 100 - baseline)} width={size * frame.width / 100} height={size * frame.height / 100}
        viewBox={`${crop.x} ${crop.y} ${crop.width} ${crop.height}`} preserveAspectRatio="none" overflow="hidden">
        <use href={atlas} />
        {!design && <g transform={`translate(${cropX} ${cropY})`} clipPath={`url(#${id}-${building}-walls)`} filter={`url(#${id}-wall-light)`}>
          <use href={atlas} x={-cropX} y={-cropY} />
        </g>}
      </svg>
      {winterEnabled && <path data-catan-roof-snow="" d={design?.snow ?? ROOF_SNOW[building]} transform={`translate(${-size / 2} ${-size * baseline}) scale(${size / 100})`} fill="#f1f2ee" fillOpacity=".93" stroke="#c6c9c9" strokeWidth=".65" strokeLinejoin="round" pointerEvents="none" />}
    </g></g>
  </g>;
}
