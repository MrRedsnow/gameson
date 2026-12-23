import { Color, Group, InstancedMesh, Mesh, MeshStandardMaterial, ShaderMaterial, Vector3, type BufferGeometry, type Vector4 } from "three";
import { PLAYER_COLORS, type CatanView } from "@/lib/catan";
import { robberMarkerOffset } from "@/lib/catan-presentation";
import type { CatanBuildingStyle, CatanShipStyle } from "@/lib/catan-rewards";
import { buildingScale, facade, towerWindow } from "./building-layout";
import { addCitySquares } from "./pieces-cities";
import { harborGeometry } from "./pieces-harbors";
import { Miniature, type Outline, type Point } from "./pieces-model";

type Building = "settlement" | "city";
const timber = "#4b2531";
const plaster = "#ffe6b4";
const stone = "#44364a";
const snow = "#f4f9ff";
const glow = "#ffdb58";
const yaw = -Math.PI / 6;
export { yaw as buildingYaw };
const whitePlayerColor = PLAYER_COLORS[2];
const slate = "#192d49";

// The lobby's ivory turns yellow under the warm sun and saturation boost.
// Use a cool white in linear light for this seat's 3D pieces only.
function lacquer(paint: string) {
  return paint === whitePlayerColor ? new Color(1, 1.12, 1.36) : new Color(paint).offsetHSL(0, .23, -.04);
}

/** Unrotated roof coordinates, shared by chimney masonry and smoke. */
const chimney: Record<Building, Point> = { settlement: [5, 23.8, -3.3], city: [9, 22, -3] };
export function chimneyTop(building: Building) {
  return new Vector3(...chimney[building]).multiply(new Vector3(...buildingScale[building])).applyAxisAngle(new Vector3(0, 1, 0), yaw);
}

// Concentric, raised disks in the front wall read as one bright attic light.
function windowRoundel(model: Miniature, x: number, y: number, z: number, radius: number) {
  for (const [size, depth] of [[1, 0], [.69, .1]]) {
    const point = (angle: number): Point => [x + radius * size * Math.cos(angle), y + radius * size * Math.sin(angle), z + depth];
    for (let i = 0; i < 10; i++) model.face(depth ? glow : timber, [x, y, z + depth], point(i * Math.PI / 5), point((i + 1) * Math.PI / 5));
  }
}

// Bake the decorations into the same painted mesh as the house. The brighter
// gold beads stay warm on the shaded side of the roof without extra lights.
const fir = "#075638";
const ribbon = "#ea1339";
const candle = new Color(2.3, 1.12, .17);
function bow(model: Miniature, x: number, y: number, z: number) {
  for (const side of [-1, 1]) {
    const tip = x + side * 2.38;
    model.cloth("#ae102f", [x, y, z], [tip, y - 1.86, z], [x + side * .74, y - 2.4, z]);
    model.cloth(ribbon, [x, y, z + .52], [tip, y + 1.48, z], [tip, y - .78, z]);
  }
  model.round(candle, x, z + .45, y - .48, y + .59, .66, .55, 6);
}

function christmasGable(model: Miniature, x: number, half: number, peak: number, eave: number) {
  const edge = 1.22 * half;
  const low = peak + .64 - (peak - eave) * 1.22;
  for (const side of [-1, 1]) {
    model.beam(fir, [x, peak + .64, 9.2], [x + side * edge, low, 9.2], 1.55);
    for (const t of [.34, .63, .92]) {
      const y = peak + .64 - (peak + .64 - low) * t;
      model.round(t === .63 ? ribbon : candle, x + side * edge * t, 10, y - .8, y + .55, .72, .62, 6);
    }
    // Let the garland dip between the two corners of the visible eave.
    model.beam(fir, [x + edge, low, side * 9], [x + edge, low - 1.65, 0], 1.52);
    for (const t of [.29, .75]) {
      const y = low - 1.65 * (1 - t);
      model.round(t === .29 ? ribbon : candle, x + edge + .82, side * t * 9, y - .79, y + .54, .7, .61, 6);
    }
  }
  bow(model, x, peak + 1.36, 10.1);
}

function tower(model: Miniature, color: Color, winter: boolean, detailed: boolean) {
  // Bring the tower forward and left of the gable. At a south-facing
  // intersection the tile number sits directly above the street corner.
  const x = towerWindow[0];
  const z = 4;
  const gold = "#ffc449";
  model.box("#efc895", [x, 12, z], [10, 21, 10]);
  model.box(timber, [x, 15, z], [10.6, 1.2, 10.6]);
  model.box(timber, [x, 21.8, z], [11.4, 1.2, 11.4]);
  model.box(gold, [x, 22.65, z], [11.8, .65, 11.8]);
  model.box(timber, [x, 9.5, z + 5], [3.2, 4.8, .5]);
  model.box(glow, towerWindow, [1.7, 3.35, .3]);
  windowRoundel(model, x, 18.4, z + 5.1, 2.95);
  if (winter && detailed) {
    // A wreath around the clock leaves its hands visible at the board tilt.
    const sprig = (i: number): Point => [x + 3.34 * Math.cos(i * Math.PI / 6), 19 + 3.34 * Math.sin(i * Math.PI / 6), z + 5.84];
    for (let i = 0; i < 12; i++) model.beam(i % 2 ? fir : "#128053", sprig(i), sprig(i + 1), 1.38);
    bow(model, x, 15.92, z + 6.58);
  }
  if (detailed) {
    model.beam(timber, [x, 18.4, z+5.35], [x, 20, z+5.35], .4);
    model.beam(timber, [x, 18.4, z+5.35], [x+1.25, 17.7, z+5.35], .4);
    for (const side of [-1, 1]) {
      model.box(stone, [x + side * 4.7, 11, z + 4.7], [1, 17, 1]);
      model.box(timber, [x + 5, 17.7, z + side * 2], [.4, 3.4, 2.2]);
      model.box(glow, [x + 5.3, 17.7, z + side * 2], [.3, 2.5, 1.2]);
    }
  }
  const eaves: Outline = [[-6.7, -6.7], [6.7, -6.7], [6.7, 6.7], [-6.7, 6.7]];
  model.prism(timber, eaves, 23, 23.8, 1, x, z);
  model.prism(color, eaves, 23.8, 33, .06, x, z);
  if (detailed) {
    for (const [level, width] of [[26.2, .8], [28.6, .55]]) {
      model.prism(color.clone().multiplyScalar(.86), eaves.map(([u, v]) => [u * width, v * width]), level, level + 2.35, 1 - .3 / width, x, z);
    }
  }
  if (winter) model.prism(snow, eaves.map(([u, v]) => [u * .5, v * .5]), 28.9, 33.3, .1, x, z);
  model.round(timber, x, z, 32, 42, .78, .62, 6);
  model.round(gold, x, z, 42, 43.4, 1.1, .7, 6);
  // A broad, folded pennant stays legible at the overview angle.
  model.cloth(color, [x, 42, z], [x, 34, z], [x-6, 34.8, z+5], [x-6, 42.8, z+5]);
  model.cloth(color.clone().multiplyScalar(.78), [x-6, 42.8, z+5], [x-6, 34.8, z+5], [x-13, 38, z+6]);
}

// Add the selected design to the facade. The player's roof, plinth and
// pennant stay intact, and the same silhouette is used for the preview.
function decorateFacade(model: Miniature, style: CatanBuildingStyle, x: number, half: number, detailed: boolean) {
  if (style === "market") {
    const width = (half + .5) * 2;
    for (let i = 0; i < 7; i++) {
      const a = x + width * (i / 7 - .5), b = a + width / 7;
      const color = i % 2 ? "#fff6df" : "#df2637";
      model.cloth(color, [a, 11.9, 7.3], [a, 9.9, 12.6], [b, 9.9, 12.6], [b, 11.9, 7.3]);
      model.cloth(color, [a, 9.9, 12.6], [a, 8.7, 12.6], [b, 8.7, 12.6], [b, 9.9, 12.6]);
      if (detailed) model.cloth(color, [a, 8.7, 12.6], [(a+b)/2, 8, 12.6], [b, 8.7, 12.6]);
    }
    for (const side of [-1, 1]) {
      const post = x + side * half;
      model.beam(timber, [post, 7.2, 7], [post, 9.9, 12.4], .45);
    }
  } else if (style === "palace") {
    const u = x + half + 1, z = 4;
    const gold = "#ffc459", blue = "#2454ac";
    const sides = detailed ? 10 : 6;
    model.round(plaster, u, z, 2.4, 16, 2.85, 2.5, sides);
    model.round(gold, u, z, 15.6, 16.7, 3.35, 3.85, sides);
    model.round(blue, u, z, 16.7, 23.8, 3.85, .24, sides);
    model.round(gold, u, z, 23.3, 24.7, .95, .48, 6);
    if (detailed) {
      model.round(gold, u, z, 8.5, 9, 2.86, 2.86, sides);
      model.box(timber, [u, 12.4, z+2.55], [2, 3.7, .4]);
      model.box(glow, [u, 12.4, z+2.8], [1.1, 2.7, .3]);
      model.round("#3678d4", u, z, 18.6, 20.1, 3.15, 2.15, sides);
    }
  }
}

function buildingGeometry(kind: Building, playerColor: string, winter: boolean, detailed: boolean, style: CatanBuildingStyle) {
  const city = kind === "city";
  const model = new Miniature();
  model.setFrame(0, 0, 0, 0, buildingScale[kind]);
  const white = playerColor === whitePlayerColor;
  const color = lacquer(playerColor);
  const trim = white ? new Color(slate) : color.clone().multiplyScalar(.45);
  // Lift the player paint in shade, keeping the darker seams between tiles.
  color.multiplyScalar(white ? 1.16 : 1.34);
  const w = city ? 15.5 : 10.5;
  const plinth: Outline = [[-w + 3, -9], [w - 3, -9], [w, -6], [w, 7], [w - 3, 10], [-w + 3, 10], [-w, 7], [-w, -6]];
  model.prism(stone, plinth, 0, 1.35);
  model.prism(trim, plinth, 1.35, 2.05);
  model.prism(color, plinth, 2.05, 2.8, .93);
  if (city) tower(model, color, winter, detailed);

  const { x, half, front, flank } = facade(kind);
  const peak = city ? 19 : 21;
  const eave = 12;
  model.box(plaster, [x, 7.3, 0], [half * 2, 9.5, 14]);
  model.face(plaster, [x - half, eave, 7], [x + half, eave, 7], [x, peak, 7]);
  model.face(plaster, [x + half, eave, -7], [x - half, eave, -7], [x, peak, -7]);
  model.box(timber, [x, 11.6, 0], [half * 2 + .6, 1.1, 14.6]);
  windowRoundel(model, x, 15.1, 7.55, city ? 1.65 : 2);
  model.box(timber, [x, 6.1, 7.2], [4.5, 7, .6]);
  model.box(color, [x, 5.7, 7.6], [3.2, 6, .4]);
  if (detailed) {
    model.box("#ccaf88", [x, 2.9, 8.5], [5, .55, 2.4]);
    model.box("#e5b05a", [x + 1, 5.6, 7.85], [.55, .55, .35]);
  }
  for (const side of [-1, 1]) {
    const pane = front(side);
    const windowX = pane[0];
    model.box(timber, [windowX, 7.5, 7.1], [3.4, 4.3, .5]);
    model.box(glow, pane, [2.2, 3.1, .3]);
    if (detailed) {
      model.box(timber, [x + half, 7.5, side * 3], [.6, 4.5, 3.4]);
      model.box(glow, flank(side), [.3, 3.1, 2.2]);
      model.box(timber, [x + side * half, 7.3, 7], [1, 9.4, 1]);
      model.box(timber, [windowX, 7.5, 7.6], [2.5, .47, .24]);
      model.beam(timber, [x + side * 5, eave, 7.2], [x, 15, 7.2], .62);
      model.round("#4c702c", windowX, 8.1, 2.7, 4.1, 1.65, 1.25, 6);
      model.round(winter ? snow : "#91a345", windowX, 8.1, 4.1, 4.8, 1.25, .6, 6);
    }
    const roofPoint = (t: number, lift: number, z = 0): Point => [x + side * t * half, peak - (peak - eave) * t + lift, z];
    const course = (paint: Color | string, a: number, b: number, lift: number, thickness: number) => {
      model.beam(paint, roofPoint(side < 0 ? b : a, lift), roofPoint(side < 0 ? a : b, lift), thickness, 17.8);
    };
    course(timber, 0, 1.24, 0, 1.6);
    course(detailed ? trim : color, 0, 1.25, 1.2, 1.2);
    model.beam(color, roofPoint(side < 0 ? 1.25 : 0, 1.4, 9), roofPoint(side < 0 ? 0 : 1.25, 1.4, 9), 1.2, .5);
    if (detailed) {
      // Stagger the shingle joints, with a slight lip on each course.
      for (let row = 0; row < 4; row++) for (let col = 0; col < 5 + row % 2; col++) {
        const start = -8.9 + (col - row % 2 * .5) * 17.8 / 5;
        const a = side * Math.max(start + .11, -8.9);
        const b = side * Math.min(start + 17.8 / 5, 8.9);
        const high = row * .31;
        const low = high + .3;
        const snowy = winter && (!row || row === 1 && col % 3 === 1 || row === 3 && col === 3 + side);
        const tile = snowy ? snow : color.clone().multiplyScalar(.8 + .11 * ((row * 2 + col * 3) % 6));
        model.face(tile, roofPoint(high, 2.16, a), roofPoint(high, 2.16, b), roofPoint(low, 2.62, b), roofPoint(low, 2.62, a));
        model.face(snowy ? snow : trim, roofPoint(low, 2.62, a), roofPoint(low, 2.62, b), roofPoint(low, 1.9, b), roofPoint(low, 1.9, a));
      }
    } else if (winter) course(snow, 0, .28, 1.9, .8);
  }
  model.box(winter ? snow : trim, [x, peak + 1.8, 0], [1.85, 1.8, 18.8]);
  if (winter && detailed) christmasGable(model, x, half, peak, eave);
  decorateFacade(model, style, x, half, detailed);
  const [cx, cy, cz] = chimney[kind];
  model.box("#b3422b", [cx, cy - 5.5, cz], [3.25, 10.4, 3.25]);
  model.box(timber, [cx, cy - 1, cz], [4.1, 1.65, 4.1]);
  model.box(winter ? snow : "#f68d48", [cx, cy - .25, cz], [4.2, .5, 4.2]);
  model.box("#271524", [cx, cy, cz], [2.5, .12, 2.5]);
  return model.geometry();
}

function roadGeometry(playerColor: string, detailed: boolean) {
  const model = new Miniature();
  const white = playerColor === whitePlayerColor;
  const halfWidth = 3.75;
  const border = white ? (detailed ? 1.35 : 1.6) : .7;
  const surfaceWidth = 2 * (halfWidth - border);
  // The pointed ends meet on the three 120° bisectors at a junction.
  const path = (r: number): Outline => [[0, 0], [r / Math.sqrt(3), -r], [54 - r / Math.sqrt(3), -r], [54, 0], [54 - r / Math.sqrt(3), r], [r / Math.sqrt(3), r]];
  const paint = lacquer(playerColor);
  const seam = white ? new Color("#8398af") : paint.clone().multiplyScalar(.42);
  const shoulder = white ? 2.56 : 2.15;
  if (white) {
    // Keep the border almost level with the paving so the far edge stays
    // visible at a tilt, within the same footprint as the other roads.
    model.prism(slate, path(halfWidth), -1.3, shoulder);
  } else {
    model.prism("#43253a", path(halfWidth), -1.3, 1);
    model.prism(seam, path(halfWidth - .35), 1, shoulder);
  }
  model.prism(paint, path(surfaceWidth / 2), shoulder, 2.65);
  if (detailed) {
    const lip = paint.clone().lerp(new Color("#fff9d8"), .28);
    for (let i = 1; i < 5; i++) {
      model.box(seam, [54 * i / 5, 2.65, 0], [.48, .1, surfaceWidth]);
      model.box(lip, [54 * i / 5 + .55, 2.65, 0], [.53, .1, surfaceWidth - .5]);
    }
  }
  return model.geometry();
}

function christmasHat(model: Miniature) {
  // Keep the brim above the eyes and fold the tip off to one side.
  model.round(snow, 0, 0, 19.35, 21.76, 7.59, 7.42, 12);
  const rim = (x: number, y: number, radius: number) => Array.from({ length: 12 }, (_, i): Point =>
    [x + radius * Math.cos(i * Math.PI / 6), y, radius * Math.sin(i * Math.PI / 6)]);
  const base = rim(0, 21.76, 7.04), fold = rim(2.6, 26.4, 4.12);
  for (let i = 0; i < base.length; i++) {
    const next = (i + 1) % base.length;
    model.face(ribbon, base[i], fold[i], fold[next], base[next]);
    model.face(ribbon, fold[i], [5.4, 28.1, 0], fold[next]);
  }
  model.beam("#ce0f2d", [5, 26.5, 0], [8, 24.2, 0], 2.71);
  model.round(snow, 8.6, .2, 20.86, 23.1, .84, 2.55);
  model.round(snow, 8.6, .2, 23.1, 25.46, 2.55, .81);
}

function robberGeometry(winter: boolean, detailed: boolean) {
  const model = new Miniature();
  model.setFrame(0, 0, 0, 0, [1.44, 1.55, 1.29]);
  const cloak = winter ? "#212443" : "#341944";
  model.round("#301f25", 0, 0, -.5, 1.5, 9, 8.7, 12);
  model.round("#efb658", 0, 0, 1.5, 2.4, 8.7, 8, 12);
  model.round(cloak, 0, 0, 2.4, 12.5, 7, 4.4);
  model.round("#f32733", 0, 0, 10.8, 13.65, 6.7, 6.35);
  model.round(cloak, 0, 0, 13, 19.5, 7.1, 6.9);
  if (winter && detailed) christmasHat(model);
  else {
    model.round(cloak, 0, 0, 19.5, 23.2, 6.9, 3.4);
    model.round(cloak, 0, 0, 23.2, 24.5, 3.4, .45);
  }
  model.box("#100e21", [0, 16.3, 6.45], [9, 4.9, 1.7]);
  model.cloth("#f32733", [-4, 12, 3], [-10.2, 10.5, 2], [-5, 9.5, 2.5]);
  for (const side of [-1, 1]) {
    model.box("#ffdc50", [side * 2.1, 16.7, 7.4], [1.65, 2.3, .5]);
    model.beam(cloak, [side * 3.4, 11.5, 0], [side * 5.7, 6, 3.4], 3.5);
  }
  if (detailed) {
    model.round("#23182a", 0, 0, 7, 8.5, 6.1, 5.8);
    model.box("#e7aa53", [0, 7.8, 5.8], [2, 1.9, .9]);
    model.round("#c48245", 5.4, 5, 3.6, 7, 2.75, 1.6);
    model.round("#804528", 5.4, 5, 7, 8, 1.8, 1.4);
    model.round("#e3ad60", 5.4, 5, 8, 9, 1.4, 2.2);
    model.beam("#f32733", [-3, 12, 5.2], [-5, 7.8, 5.5], 2.5);
  }
  return model.geometry();
}

// Keep the players' lacquer readable in moonlight and light only the
// painted panes. The shared uniform changes without rebuilding any meshes.
function paint(twilight: { value: number }, building = false) {
  const material = new MeshStandardMaterial({ vertexColors: true, roughness: .88 });
  material.customProgramCacheKey = () => building ? "island-building" : "island-piece";
  material.onBeforeCompile = shader => {
    if (building) {
      // Move only the depth test, keeping the model and its shadows in place.
      const project = "#include <project_vertex>";
      shader.vertexShader = shader.vertexShader.replace(project, `${project}\n${buildingDepth}`);
    }
    shader.uniforms.twilight = twilight;
    shader.uniforms.windowPaint = { value: new Color(glow) };
    shader.fragmentShader = `#define ISLAND_PIECE
      uniform float twilight;
      uniform vec3 windowPaint;
    ` + shader.fragmentShader.replace("#include <opaque_fragment>", `
      outgoingLight += .19 * twilight * diffuseColor.rgb;
      ${building ? "if (distance(vColor.rgb, windowPaint) < .001) outgoingLight += vec3(1.7, .72, .12) * twilight;" : ""}
      #include <opaque_fragment>
    `);
  };
  return material;
}

function anchor(name: string, geometry: BufferGeometry, material: MeshStandardMaterial, x: number, z: number, angle = 0, outline?: ShaderMaterial) {
  const group = new Group();
  group.name = name;
  group.position.set(x, 0, z);
  group.rotation.y = angle;
  const mesh = new Mesh(geometry, material);
  mesh.castShadow = mesh.receiveShadow = true;
  group.add(mesh);
  if (outline) {
    // One extra draw per building. All rims go over the terrain and under
    // the solid buildings, including during construction and upgrades.
    const rim = new InstancedMesh(geometry, outline, 8);
    rim.renderOrder = 2;
    mesh.renderOrder = 3;
    group.add(rim);
  }
  return group;
}

// Scale both bands with the projected island, up to their close-up width.
// Without antialiasing, give the dark band the first pixel so two subpixel
// bands don't break into alternating light and dark dots on small screens.
export function setBuildingOutline(offsets: Vector4, width: number, height: number, pixelsPerUnit: number, minInk: number) {
  const outer = Math.min(2.25, .6 + .8 * pixelsPerUnit);
  const inner = Math.min(outer, Math.max(minInk, outer * .51));
  return offsets.set(2 * outer / width, 2 * outer / height, 2 * inner / width, 2 * inner / height);
}

// Bias by just under one tile width so peaks can't hide a building.
const buildingDepth = "gl_Position.z += projectionMatrix[2][2] * 84.;";

function buildingMaterials(outlineOffsets: Vector4, twilight: { value: number }) {
  const body = paint(twilight, true);

  // Four diagonal offsets per band, outer rim first, then dark ink.
  const outline = (rim: Color) => new ShaderMaterial({
    uniforms: { outlineOffsets: { value: outlineOffsets }, rim: { value: rim } },
    depthWrite: false,
    vertexShader: `
      uniform vec4 outlineOffsets;
      uniform vec3 rim;
      varying vec3 ink;
      void main() {
        bool outer = gl_InstanceID < 4;
        vec2 side = vec2(gl_InstanceID % 2, gl_InstanceID / 2 % 2) * 2. - 1.;
        vec2 shift = side * (outer ? outlineOffsets.xy : outlineOffsets.zw);
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.);
        ${buildingDepth}
        gl_Position.xy += shift * gl_Position.w;
        ink = outer ? rim : vec3(.026, .012, .029);
      }
    `,
    fragmentShader: `
      varying vec3 ink;
      void main() {
        gl_FragColor = vec4(ink, 1.);
        #include <colorspace_fragment>
      }
    `,
  });
  // White gets the same slate edge as its roads, even around the snowy roof.
  const cream = outline(new Color(1, .88, .61));
  const dark = outline(new Color(slate));
  return { body, outlineFor: (color: string | undefined) => color === whitePlayerColor ? dark : cream };
}

export function makeBuildingPreview(game: CatanView, vertexId: number, kind: Building, winter: boolean, detailed: boolean,
  outlineOffsets: Vector4, twilight = { value: 0 }, buildingStyle: CatanBuildingStyle = "classic"): Group {
  const vertex = game.board.vertices[vertexId];
  if (!vertex || !game.me) return new Group();
  const color = PLAYER_COLORS[game.me.color];
  const geometry = buildingGeometry(kind, color, winter, detailed, buildingStyle);
  const { body, outlineFor } = buildingMaterials(outlineOffsets, twilight);
  return anchor("building-preview", geometry, body, vertex.x, vertex.y, yaw, outlineFor(color));
}

export function makePieces(game: CatanView, winter: boolean, detailed: boolean, outlineOffsets: Vector4,
  twilight = { value: 0 }, buildingStyle: CatanBuildingStyle = "classic", shipStyle: CatanShipStyle = "classic") {
  const { board, players } = game;
  const pieces = new Group();
  const material = paint(twilight);
  const houses = buildingMaterials(outlineOffsets, twilight);
  const colors = new Map(players.map((player) => [player.id, PLAYER_COLORS[player.color]]));
  // Share each sculpture within this board, including its baked player paint.
  const templates = new Map<string, BufferGeometry>();
  const template = (kind: Building | "road", owner: string) => {
    const key = kind + owner;
    let geometry = templates.get(key);
    if (!geometry) {
      const color = colors.get(owner) ?? plaster;
      geometry = kind === "road" ? roadGeometry(color, detailed) : buildingGeometry(kind, color, winter, detailed, buildingStyle);
      templates.set(key, geometry);
    }
    return geometry;
  };
  for (const edge of board.edges) {
    if (!edge.owner) continue;
    const a = board.vertices[edge.a];
    const b = board.vertices[edge.b];
    pieces.add(anchor(`edge-${edge.id}`, template("road", edge.owner), material, a.x, a.y, -Math.atan2(b.y - a.y, b.x - a.x)));
  }
  for (const vertex of board.vertices) {
    if (!vertex.owner || !vertex.building) continue;
    const outline = houses.outlineFor(colors.get(vertex.owner));
    pieces.add(anchor(`vertex-${vertex.id}`, template(vertex.building, vertex.owner), houses.body, vertex.x, vertex.y, yaw, outline));
  }
  const updateCities = addCitySquares(pieces, game, houses.body, yaw, glow, winter, detailed);
  const robber = board.hexes[game.robberHex];
  pieces.add(anchor("robber", robberGeometry(winter, detailed), material, robber.x, robber.y + robberMarkerOffset(robber.number), -.25));
  let swell: number[] | undefined;
  if (board.harbors.length) {
    const harbors = new Mesh(harborGeometry(board, winter, detailed, shipStyle), material);
    harbors.name = "harbors";
    harbors.castShadow = harbors.receiveShadow = true;
    swell = harbors.morphTargetInfluences;
    pieces.add(harbors);
  }
  function updateHarbors(seconds: number | null) {
    if (!swell) return;
    swell[0] = seconds === null ? 0 : Math.sin(seconds * 1.06);
    swell[1] = seconds === null ? 0 : Math.cos(seconds * 1.06);
  }
  return Object.assign(pieces, { updateHarbors, updateCities });
}
