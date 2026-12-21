import { longestRoadPath, type CatanView } from "@/lib/catan";
import { CatanPresentationCursor, robberMarkerOffset } from "@/lib/catan-presentation";
import { CONSTRUCTION_BUILDING_MS, CONSTRUCTION_HANDOFF_MS, CONSTRUCTION_ROAD_MS, constructionBatch } from "@/lib/catan-construction";
import { BOARD_HARBOR_GLOW_MS, BOARD_ROBBER_TRAVEL_MS, BOARD_ROLL_HIGHLIGHT_MS, harborOwners } from "../board-effects";
import type { MapPainter } from "./painter";
import type { MapEffects, MapFrame, MapState } from "./types";

type Point = { x: number; y: number };
export function dashedLine(p: MapPainter, a: Point, b: Point, width: number, color: string, dash: number, gap: number, opacity = 1) {
  const x = b.x - a.x, y = b.y - a.y;
  const length = Math.hypot(x, y);
  for (let d = 0; d < length; d += dash + gap) {
    const t = d / length, end = Math.min(1, (d + dash) / length);
    p.line(a.x + x * t, a.y + y * t, a.x + x * end, a.y + y * end, width, color, opacity);
  }
}

function blockedLabel(p: MapPainter) {
  const canvas = document.createElement("canvas");
  canvas.width = 480; canvas.height = 144;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Missing roll label canvas");
  ctx.scale(8, 8);
  ctx.strokeStyle = "#342b2a"; ctx.fillStyle = "#fff0cb";
  ctx.textAlign = "center"; ctx.lineWidth = 2.5;
  ctx.font = "700 10px Georgia, serif";
  ctx.strokeText("Blockiert", 30, 13);
  ctx.fillText("Blockiert", 30, 13);
  return p.texture(canvas);
}

type Timeline = { start?: number; duration: number; paint: (progress: number) => void };

/** Consume confirmed moves once. Only the presentation changes as time passes. */
export class MapPlayback {
  private cursor;
  private seen: CatanView;
  private baseline: number;
  private label;
  private active = new Map<string, Timeline>();
  private award: number[] = [];
  private glow = 0;
  private landing = 0;
  readonly effects: MapEffects = { building: new Map(), road: new Map(), harbors: new Set() };

  constructor(private p: MapPainter, state: MapState) {
    this.label = blockedLabel(p);
    this.seen = state.game;
    this.baseline = state.baseline;
    this.cursor = new CatanPresentationCursor(this.seen, this.baseline);
  }

  seek(state: MapState) {
    this.clear();
    this.seen = state.game;
    this.baseline = state.baseline;
    this.cursor = new CatanPresentationCursor(this.seen, this.baseline);
  }

  get busy() { return this.active.size > 0; }
  clear() { this.active.clear(); this.reset(); }
  private reset() {
    this.effects.building.clear(); this.effects.road.clear(); this.effects.harbors.clear();
    this.effects.roll = this.effects.robber = undefined;
    this.glow = this.landing = 0;
  }

  update({ game, visible, baseline, ambient, water }: MapState, reduced: boolean) {
    const previous = this.seen;
    const batch = this.cursor.update(game, baseline);
    if (previous.id !== game.id || previous.me?.id !== game.me?.id || this.baseline !== baseline) {
      this.clear(); this.seen = game; this.baseline = baseline; return;
    }
    if (game.sequence > previous.sequence) this.seen = game;
    if (!visible || document.hidden) { this.clear(); return; }
    const { board } = game;
    if (batch?.roll) {
      this.active.delete("roll");
      const { dice, robberHex } = batch.roll;
      const sum = dice[0] + dice[1];
      const hits = new Set(board.hexes.filter(hex => hex.number === sum).map(hex => hex.id));
      if (hits.size) this.active.set("roll", { duration: reduced ? 450 : BOARD_ROLL_HIGHLIGHT_MS, paint: t => {
        this.effects.roll = { hits, blocked: robberHex, intensity: reduced ? 1 : Math.min(1, t * 6, (1 - t) * 3) };
      } });
    }
    if (!ambient && !water) {
      for (const id of this.active.keys()) if (id !== "roll") this.active.delete(id);
      return;
    }
    if (game.sequence <= previous.sequence) return;
    const build = constructionBatch(previous, game);
    if (build && !reduced) {
      this.active.set("handoff", { duration: CONSTRUCTION_HANDOFF_MS, paint: () => {} });
      for (const { kind, position } of build.events) {
        const road = kind === "road";
        this.active.set((road ? "road" : "building") + position, {
          duration: road ? CONSTRUCTION_ROAD_MS : CONSTRUCTION_BUILDING_MS,
          paint: t => (road ? this.effects.road : this.effects.building).set(position, t),
        });
      }
    }
    if (batch?.robber) {
      const from = board.hexes[batch.robber.fromHex], to = board.hexes[batch.robber.toHex];
      const duration = reduced ? 400 : BOARD_ROBBER_TRAVEL_MS + 250;
      this.active.set("robber", { duration, paint: t => {
        const travel = reduced ? 1 : Math.min(1, t * duration / BOARD_ROBBER_TRAVEL_MS);
        const delta = 1 - travel * travel * (3 - 2 * travel);
        this.effects.robber = { dx: (from.x - to.x) * delta,
          dy: (from.y - to.y + robberMarkerOffset(from.number) - robberMarkerOffset(to.number)) * delta - Math.sin(Math.PI * travel) * 8,
          opacity: reduced ? .85 : 1 };
        this.landing = Math.max(0, (t * duration - BOARD_ROBBER_TRAVEL_MS) / 250);
      } });
    }
    for (const { edge } of board.harbors) {
      const before = harborOwners(previous.board, edge);
      if (harborOwners(board, edge).some(owner => !before.includes(owner))) {
        this.active.set("harbor" + edge, { duration: reduced ? 450 : BOARD_HARBOR_GLOW_MS, paint: () => this.effects.harbors.add(edge) });
      }
    }
    for (const award of batch?.awards ?? []) if (award.type === "longestRoad") {
      this.active.delete("award");
      if (award.toId) {
        this.award = longestRoadPath(board, award.toId);
        this.active.set("award", { duration: reduced ? 450 : 1200, paint: t => { this.glow = reduced ? .8 : Math.sin(Math.PI * t) * .65 + .2; } });
      }
    }
    if (batch?.awards.length || batch?.cards.length) this.active.set("notice", { duration: 1800, paint: () => {} });
  }

  tick(now: number, animationFrame = true) {
    this.reset();
    for (const [id, effect] of this.active) {
      // The first synchronous camera paint can precede the dice overlay's
      // layout effect. Start the field response on a frame after docking.
      if (id === "roll" && effect.start === undefined &&
          (!animationFrame || document.documentElement.classList.contains("catan-dice-rolling"))) continue;
      effect.start ??= now;
      const progress = Math.max(0, (now - effect.start) / effect.duration);
      if (progress >= 1) this.active.delete(id);
      else effect.paint(progress);
    }
  }

  underRoads({ game, winter }: MapState) {
    const { board } = game;
    if (this.glow) for (const id of this.award) {
      const edge = board.edges[id], a = board.vertices[edge.a], b = board.vertices[edge.b];
      const color = winter ? "#c8ecff" : "#fff0b7";
      this.p.line(a.x, a.y, b.x, b.y, 13, color, this.glow * .25);
      this.p.line(a.x, a.y, b.x, b.y, 7, color, this.glow);
    }
    if (this.landing) {
      const hex = board.hexes[game.robberHex], wave = Math.sin(Math.PI * this.landing);
      for (let i = 0; i < 6; i++) this.p.circle(hex.x + (i % 2 ? -1 : 1) * (3 + i * 1.7 + this.landing * 8),
        hex.y + robberMarkerOffset(hex.number) + 14 - wave * (3 + i % 3), 1.6 + i % 2 * .6, winter ? "#e8f7ff" : "#e7d1a0", wave * .7);
    }
  }

  roll({ game: { board }, winter }: MapState, { scale }: MapFrame) {
    const roll = this.effects.roll;
    if (!roll) return;
    const { intensity } = roll;
    const width = 3 + intensity * 1.5;
    for (const id of roll.hits) {
      const hex = board.hexes[id], blocked = roll.blocked === id;
      const points = hex.vertices.map(v => board.vertices[v]);
      const colors = blocked ? ["#d97662", "#e58a74", "#f29b87", "#f3b8a2"]
        : winter ? ["#5291c4", "#397baa", "#286494", "#e9f9ff"] : ["#ffa541", "#ffb652", "#ffca61", "#fff0a6"];
      const alpha = winter && !blocked ? [.19, .25, .5, 1] : [.10, .19, .32, 1];
      this.p.fillHex(hex.x, hex.y, blocked ? "#bc7364" : winter ? "#79c8ef" : "#ffcf64", (blocked ? .16 : .22) * intensity);
      for (const [i, extra] of [27, 17, 8, 0].entries()) {
        for (const [index, a] of points.entries()) {
          const b = points[(index + 1) % points.length];
          if (blocked && !extra) dashedLine(this.p, a, b, width / scale, colors[i], 5 / scale, 4 / scale, intensity);
          else this.p.line(a.x, a.y, b.x, b.y, (width + extra) / scale, colors[i], alpha[i] * intensity);
        }
      }
      if (blocked) this.p.sprite(this.label, hex.x, hex.y + 39, 60, 18, 0, intensity);
    }
  }

  construction({ game: { board }, winter }: MapState) {
    for (const [id, t] of this.effects.building) {
      const vertex = board.vertices[id];
      const radius = vertex.building === "city" ? 25 : 17;
      this.p.circle(vertex.x, vertex.y + 9, radius, winter ? "#b8dcea" : "#d8bd83", Math.sin(Math.PI * t) * .58, 0, 5);
      const spread = Math.max(0, (t - .14) / .86), wave = Math.sin(Math.PI * spread);
      for (let i = 0; i < 7; i++) this.p.circle(vertex.x + (i % 2 ? -1 : 1) * (4 + i * 2.1 + spread * (10 + i)),
        vertex.y + 9 - wave * (4 + i % 3 * 2), 1.6 + i % 3 * .5, winter ? "#f2fbff" : "#dfcc9d", wave * .62);
    }
  }
}
