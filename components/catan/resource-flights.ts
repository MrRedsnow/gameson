import type { Board, Resource } from "@/lib/catan";
import type { BoardCameraFrame } from "@/lib/catan-camera";
import type { ResourceGainStep } from "@/lib/catan-resource-gains";

const FLIGHT_MS = 700;
const FIELD_STAGGER_MS = 60;
const UNIT_STAGGER_MS = 140;
const COUNTER_STEP_MS = 120;
const BOARD = ".catan-board";

// During WebGL gestures the transparent SVG keeps its settled hit areas.
// Share the camera with the hand without rewriting the SVG on every move.
export const webglCameraFrames = new WeakMap<SVGSVGElement, BoardCameraFrame>();

type Flight = {
  hexId: number;
  icon: SVGSVGElement;
  launched?: { node: HTMLSpanElement; x: number; y: number };
};
type Arrival = { resource: Resource; at: number; flight?: Flight };

/** Plan after the dice dock. Only visible fields with a confirmed receipt can launch an icon. */
export function resourceArrivals(hand: HTMLElement, board: Board, cells: Record<Resource, HTMLElement>, steps: ResourceGainStep[]) {
  const world = steps.some(step => step.hexId !== null) ? hand.closest(".catan-world") : null;
  const ground = world?.querySelector<SVGGElement>(`${BOARD} [data-catan-ground]`);
  const viewport = ground?.closest(".catan-board-viewport");
  const active = () => ground?.closest(BOARD) && !ground.closest(".is-menu-open");
  function origin(hexId: number) {
    const bounds = viewport?.getBoundingClientRect();
    const hex = board.hexes[hexId];
    if (!ground || !bounds || !hex) return;
    const svg = ground.ownerSVGElement;
    const frame = svg && webglCameraFrames.get(svg);
    let x, y;
    if (frame) {
      const rect = svg.getBoundingClientRect();
      x = rect.left + rect.width / 2 + (hex.x - frame.camera.x) * frame.scale;
      y = rect.top + rect.height / 2 + (hex.y - frame.camera.y) * frame.scale;
    } else {
      // The ground projection also includes tilt and yaw in 3D.
      const matrix = ground.getScreenCTM();
      if (!matrix) return;
      x = matrix.a * hex.x + matrix.c * hex.y + matrix.e;
      y = matrix.b * hex.x + matrix.d * hex.y + matrix.f;
    }
    if (x >= Math.max(0, bounds.left) + 12 && x <= Math.min(window.innerWidth, bounds.right) - 12 &&
        y >= Math.max(0, bounds.top) + 12 && y <= Math.min(window.innerHeight, bounds.bottom) - 12) return { x, y };
  }

  const nextLaunch = new Map<number, number>();
  let counterAt = 0;
  const arrivals = steps.map(({ resource, hexId }): Arrival => {
    if (hexId !== null && active() && origin(hexId)) {
      const icon = cells[resource].querySelector("svg");
      if (icon?.getBoundingClientRect().width) {
        const delay = nextLaunch.get(hexId) ?? nextLaunch.size * FIELD_STAGGER_MS;
        nextLaunch.set(hexId, delay + UNIT_STAGGER_MS);
        return { resource, at: delay + FLIGHT_MS, flight: { hexId, icon } };
      }
    }
    counterAt += COUNTER_STEP_MS;
    return { resource, at: counterAt };
  }).sort((a, b) => a.at - b.at);

  let overlay: HTMLDivElement | undefined;
  function dispose() {
    overlay?.remove();
    overlay = undefined;
    nextLaunch.clear();
  }
  function paint(elapsed: number) {
    if (!nextLaunch.size || !world) return;
    if (!active()) { dispose(); return; }
    for (const { at, flight } of arrivals) {
      if (!flight || elapsed < at - FLIGHT_MS) continue;
      if (elapsed >= at) {
        flight.launched?.node.remove();
        flight.launched = undefined;
        continue;
      }
      const { icon } = flight;
      if (!flight.launched) {
        // A second card from a city can launch after the camera has moved.
        const start = origin(flight.hexId);
        if (!start) continue;
        if (!overlay) {
          overlay = document.createElement("div");
          overlay.className = "catan-resource-flights";
          overlay.setAttribute("aria-hidden", "true");
          world.append(overlay);
        }
        const node = document.createElement("span");
        node.className = "catan-resource-flight";
        node.append(icon.cloneNode(true));
        overlay.append(node);
        flight.launched = { node, ...start };
      }
      const target = icon.getBoundingClientRect();
      const from = flight.launched;
      const dx = target.left + target.width / 2 - from.x;
      const dy = target.top + target.height / 2 - from.y;
      const p = 1 - (at - elapsed) / FLIGHT_MS;
      const travel = p * p * (3 - 2 * p);
      const arc = Math.sin(Math.PI * travel);
      // Fan out toward the matching cells without crossing beyond the hand.
      const x = from.x + dx * travel + arc * Math.max(-42, Math.min(42, dx * .26));
      const y = from.y + dy * travel - arc * Math.min(60, Math.abs(dy) * .2);
      const scale = .8 + Math.sin(Math.PI * p) * .34 - p * .15;
      from.node.style.transform = `translate3d(${x}px,${y}px,0) translate(-50%,-50%) scale(${scale})`;
      from.node.style.opacity = String(Math.min(1, p / .08, (1 - p) / .12));
    }
  }
  return { arrivals, paint, dispose };
}
