import type { ViewportSize } from "./catan-camera";

const seaPixels = (handheld: boolean) => handheld ? 450_000 : 1_000_000;

/** The sea is decorative; the map keeps its full display resolution. */
export function seaRenderBudget(size: ViewportSize, devicePixelRatio: number, handheld: boolean) {
  const width = Math.max(1, Number.isFinite(size.width) ? size.width : 1);
  const height = Math.max(1, Number.isFinite(size.height) ? size.height : 1);
  const density = Number.isFinite(devicePixelRatio) && devicePixelRatio > 0 ? devicePixelRatio : 1;
  const pixelBudget = seaPixels(handheld);
  const ratio = Math.min(density, handheld ? 1 : 1.5, Math.sqrt(pixelBudget / (width * height)));
  return { width: Math.max(1, Math.min(4096, Math.floor(width * ratio))), height: Math.max(1, Math.min(4096, Math.floor(height * ratio))), interval: 1000 / 30 };
}

/** Use spare pixels for a temporary border at the same sampling density.
 * Cap it at 10% of the shorter axis and refresh on longer pans. */
export function seaPanPadding({ width, height }: ViewportSize, handheld: boolean) {
  const limit = Math.min(48, Math.ceil(Math.min(width, height) * .1), Math.floor((4096 - Math.max(width, height)) / 2));
  // Two strips on each axis plus four corners, never exceeding the idle budget.
  const spare = seaPixels(handheld) - width * height;
  return Math.max(0, Math.min(limit, Math.floor(spare / (2 * (width + height + 2 * limit)))));
}
