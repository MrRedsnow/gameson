import { cargoFrame, cargoRoutes } from "@/lib/catan-cargo";
import type { CatanShipStyle } from "@/lib/catan-rewards";
import { cargoCrate, cargoTrail, cargoVessel, type CargoArt } from "../cargo-art";
import type { MapState, Painter, Sprite } from "./types";

function texture(p: Painter, art: CargoArt, size: number) {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = size * 6;
  const ctx = canvas.getContext("2d")!;
  ctx.scale(6, 6);
  ctx.translate(size / 2, size / 2);
  for (const [fill, path] of art) {
    ctx.fillStyle = fill;
    ctx.fill(new Path2D(path));
  }
  return p.texture(canvas);
}

export class MapCargo {
  private routes?: ReturnType<typeof cargoRoutes>;
  private vessel?: Sprite;
  private crate?: Sprite;
  private trail?: Sprite;
  private style?: CatanShipStyle;

  constructor(private p: Painter) {}

  draw({ game, shipStyle = "classic", water, winter }: MapState, seconds: number) {
    const { p } = this;
    this.routes ??= cargoRoutes(game.board);
    const frame = cargoFrame(this.routes, seconds);
    if (!frame || !frame.opacity) return;
    if (!this.vessel || this.style !== shipStyle) {
      if (this.vessel) p.release(this.vessel);
      this.style = shipStyle;
      this.vessel = texture(p, cargoVessel(shipStyle, winter), 38);
    }
    this.crate ??= texture(p, cargoCrate, 12);
    const { point: { x, y }, yaw, opacity, parcel, lift, wake } = frame;
    p.land(false);
    if ((winter || water) && wake > .04) {
      this.trail ??= texture(p, cargoTrail(winter), 26);
      const gap = 13 + 10 * wake;
      p.sprite(this.trail, x - Math.cos(yaw) * gap, y - Math.sin(yaw) * gap, 20 * wake, 26, yaw, .83 * wake);
    }
    p.sprite(this.vessel, x, y, 38, 38, yaw, opacity);
    p.sprite(this.crate, parcel.x, parcel.y - lift, 12, 12, yaw, opacity);
    p.land(null);
  }

  dispose() {
    if (this.vessel) this.p.release(this.vessel);
    if (this.crate) this.p.release(this.crate);
    if (this.trail) this.p.release(this.trail);
    this.vessel = this.crate = this.trail = undefined;
  }
}
