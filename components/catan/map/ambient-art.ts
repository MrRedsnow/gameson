import type { Painter, Sprite } from "./types";

type Brush = "crest" | "foam" | "wake" | "dust" | "grain" | "wood" | "leviathan" | "sea_serpent";
type Sheet = "ambient" | "wildlife" | "field-forest" | "clouds" | "ice" | "sailboat" | "pirate_ship";
export type AmbientArt = Partial<Record<Brush | Sheet, Sprite>>;

// Rasterize the small vector details once, never the island or an animation frame.
function brush(p: Painter, w: number, h: number, paint: (ctx: CanvasRenderingContext2D) => void) {
  const canvas = document.createElement("canvas");
  canvas.width = w * 4;
  canvas.height = h * 4;
  const ctx = canvas.getContext("2d")!;
  ctx.scale(4, 4);
  ctx.translate(w / 2, h / 2);
  ctx.lineCap = "round";
  paint(ctx);
  const sprite = p.texture(canvas);
  canvas.width = canvas.height = 0;
  return sprite;
}

function surf(ctx: CanvasRenderingContext2D, foam: boolean) {
  ctx.translate(0, -3);
  const crest = "M-19 4C-10 .8 -6 -1.8 0 -.8C7 -1.7 13 1.8 20 4";
  ctx.fillStyle = foam ? "#e3ede0" : "#428c8aad";
  ctx.fill(new Path2D(foam
    ? "M-19 2.8Q-15 .8 -12 1.3Q-9 -.9 -6 .7Q-3 -1.8 1 .2Q5 -1 7 1.1Q12 .1 18 2.5Q14 3.9 9 3Q6 4.8 2 3.3Q-2 5.4 -7 3.2Q-11 4.6 -15 2.9Z"
    : crest + "C13 4.5 8 7 1 6.7C-7 7.5 -13 5.5 -19 4Z"));
  ctx.strokeStyle = "#e3ede0";
  if (!foam) {
    ctx.lineWidth = 1.4;
    ctx.stroke(new Path2D(crest));
  }
  ctx.lineWidth = .7;
  ctx.globalAlpha = .45;
  ctx.stroke(new Path2D(foam
    ? "M-16 4.7l2 .5M-10 5.8q3 1 5 .5M-.8 6.8l2 .3M5 5.7q2 1 4.5 0M13 5l2 -.5"
    : "M-13 5.5Q-6 8 0 6.5M4 6.7Q9 6.9 15 4.5"));
}

function wake(ctx: CanvasRenderingContext2D) {
  const gradient = ctx.createLinearGradient(8, 0, -8, 0);
  gradient.addColorStop(0, "#d4e7ddcc");
  gradient.addColorStop(1, "#d4e7dd00");
  ctx.strokeStyle = gradient;
  ctx.lineWidth = 1.3;
  ctx.globalAlpha = .65;
  ctx.stroke(new Path2D("M8 0H-8"));
  ctx.globalAlpha = .35;
  ctx.stroke(new Path2D("M5 2L-6 6M5 -2L-6 -6"));
}

// Two feathered windows cut from the same terrain as the hex below. The moving
// copy leaves the number disc and all six seams untouched.
function breeze(ctx: CanvasRenderingContext2D, terrain: HTMLImageElement, grain: boolean) {
  for (const [x, y] of [[-24, -23], [24, 21]]) {
    ctx.save();
    ctx.translate(x, y);
    ctx.scale(20, 15);
    const fade = ctx.createRadialGradient(0, 0, .55, 0, 0, 1);
    fade.addColorStop(0, "#fff");
    fade.addColorStop(1, "#fff0");
    ctx.fillStyle = fade;
    ctx.fillRect(-1, -1, 2, 2);
    ctx.restore();
  }
  ctx.globalCompositeOperation = "destination-out";
  ctx.beginPath();
  ctx.arc(0, 0, 18, 0, Math.PI * 2);
  ctx.fill();
  ctx.globalCompositeOperation = "source-in";
  const width = terrain.naturalWidth / 3;
  ctx.drawImage(terrain, grain ? 2 * width : 0, 0, width, terrain.naturalHeight / 2, -54, -54, 108, 108);
}

// SeaCreature's silhouettes use an origin at the waterline. The renderer crops
// the submerged part of the sprite as it rises out of the water.
function creature(ctx: CanvasRenderingContext2D, leviathan: boolean) {
  const skin = ctx.createLinearGradient(0, -30, 0, 10);
  skin.addColorStop(0, leviathan ? "#a4b1b4" : "#a6a975");
  skin.addColorStop(.53, leviathan ? "#638192" : "#66846a");
  skin.addColorStop(1, leviathan ? "#34516a" : "#315e59");
  ctx.translate(0, 12);
  function shape(d: string, fill: string | CanvasGradient | null, stroke?: string, width = 1) {
    const path = new Path2D(d);
    if (fill) { ctx.fillStyle = fill; ctx.fill(path); }
    if (stroke) { ctx.strokeStyle = stroke; ctx.lineWidth = width; ctx.stroke(path); }
  }
  if (leviathan) {
    shape("M-47 1c2-5 2-9 0-15 5 2 8 5 9 8l6-4c-1 5-4 8-8 11l-4 4Z", "#405c70", "#192f40", 1.1);
    shape("M-32 0C-28-13-13-20 1-19l-5-5 10 4-1-7 11 7c7-1 11 1 15 5l8 1 8 5c4 3 4 7 1 11-5 6-16 9-30 9L-32 7Z", skin, "#152e41", 1.5);
    shape("M-31 1c9-2 17-3 23-2 13 3 24 5 37 1 4-1 8-2 11-2-5 7-15 10-28 10L-29 6Z", "#1d3849");
    shape("M10-8c-2 5-7 10-16 12 8 3 18 0 22-6m-37-8 7-3m-3 6 9-3m-1-4 7-2m6 1 6 1", null, "#acc0c58c", 1.25);
    shape("M17-12c5-5 11-4 15-1m-9 13c9 2 18-1 24-5", null, "#142938", 1.35);
  } else {
    shape("M-51 5c8-4 12-13 22-13 6 0 9 4 10 11l-8 2c-1-5-3-6-7-5-6 1-9 6-17 8Z", skin, "#1b3937", 1.2);
    shape("M-24 4c4-5 8-19 22-19C8-15 13-6 15 5l-8 3C3-2 0-6-5-5c-4 1-7 5-10 11Z", skin, "#1b3937", 1.3);
    shape("M11 9c6-6 10-11 11-18 1-6-1-10 3-15l-5-5 9 2 3-7 4 6c4 0 5 1 8 4l7 3c2 1 1 4-1 5l-9 4c-3 2-7 1-9-1 1 9-3 17-11 23Z", skin, "#193632", 1.45);
    shape("M25 3c5-7 6-13 5-17 0-2 1-4 3-5 2 4 5 3 10 2l5-1-7 5c-3 1-6 1-9-1 1 9-3 17-11 23l-6-1Z", "#b8af78");
    shape("M-40-2c2-2 5-3 8-3m14 0c4-5 8-7 14-7m7 1 4 4m17 8 4 2m0-9 3 1m-4-7c1-2 2-3 4-4", null, "#c1cf95ab", 1.15);
    shape("M33-21c1-2 3-2 5-1m1 5 10-2", null, "#254739", 1.05);
  }
  ctx.translate(leviathan ? 31 : 37, leviathan ? -9 : -21);
  ctx.fillStyle = "#fadd99";
  ctx.beginPath();
  ctx.ellipse(0, 0, leviathan ? 2.1 : 1.7, leviathan ? 1.75 : 1.45, 0, 0, Math.PI * 2);
  ctx.fill();
  shape("M.4 -.6v1.2", null, "#172a35", 1);
}

// Keep loading separate from GL uploads: if a gesture starts while the
// optional artwork is in flight, it can wait until the camera is at rest.
export async function loadArt(p: Painter, winter: boolean, enabled: boolean, standing?: Sprite) {
  // Missing artwork only disables its own effect. An aborted map must not
  // initiate any classic fallback requests while it is being torn down.
  async function load(path: string, fallback?: string): Promise<HTMLImageElement | null> {
    try { return await p.image("/catan/" + path); }
    catch (error) {
      if (!fallback || (error as Error)?.name === "AbortError") return null;
      return load(fallback);
    }
  }
  const atlas = (name: string) => winter ? load(name + "-winter-v1.png", name + "-v1.png") : load(name + "-v1.png");
  const sheets: Partial<Record<Sheet, Promise<HTMLImageElement | null>>> = {};
  if (!standing) sheets.ambient = atlas("ambient-atlas");
  if (enabled) {
    sheets.wildlife = atlas("wildlife-atlas");
    sheets["field-forest"] = atlas("field-forest-wildlife");
    sheets.clouds = load("clouds-atlas-v1.png");
    if (winter) sheets.ice = load("ice-actors-v1.png");
    else {
      sheets.sailboat = load("sailboats-directions-v1.png");
      sheets.pirate_ship = load("pirate-ships-directions-v1.png");
    }
  }
  const ground = enabled ? (winter ? load("terrain-atlas-winter-v1.jpg", "terrain-atlas-v4.jpg") : load("terrain-atlas-v4.jpg")) : null;
  const keys = Object.keys(sheets) as Sheet[];
  const sources = await Promise.all(keys.map(key => sheets[key]));
  const terrain = await ground;
  return () => {
    const art: AmbientArt = standing ? { ambient: standing } : {};
    sources.forEach((source, i) => { if (source) art[keys[i]] = p.texture(source); });
    if (enabled) addBrushes(art, p, winter, terrain);
    return art;
  };
}

function addBrushes(art: AmbientArt, p: Painter, winter: boolean, terrain: HTMLImageElement | null) {
  if (terrain) {
    art.grain = brush(p, 108, 108, ctx => breeze(ctx, terrain, true));
    art.wood = brush(p, 108, 108, ctx => breeze(ctx, terrain, false));
  }
  art.dust = brush(p, 30, 10, ctx => {
    ctx.scale(1, .32);
    const fade = ctx.createRadialGradient(0, 0, 0, 0, 0, 7.5);
    fade.addColorStop(0, winter ? "#e8f6fd75" : "#edd5a175");
    fade.addColorStop(1, winter ? "#acccdf00" : "#bda17200");
    ctx.fillStyle = fade;
    for (const i of [-1, 0, 1]) {
      ctx.save(); ctx.translate(i * 6, i * 3.75); ctx.fillRect(-7.5, -7.5, 15, 15); ctx.restore();
    }
  });
  if (!winter) {
    art.crest = brush(p, 42, 12, ctx => surf(ctx, false));
    art.foam = brush(p, 42, 12, ctx => surf(ctx, true));
    art.wake = brush(p, 18, 16, wake);
    art.leviathan = brush(p, 108, 48, ctx => creature(ctx, true));
    art.sea_serpent = brush(p, 108, 48, ctx => creature(ctx, false));
  }
}
