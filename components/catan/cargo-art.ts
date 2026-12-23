import { CARGO_PAINT } from "@/lib/catan-cargo";
import type { CatanShipStyle } from "@/lib/catan-rewards";

// Same small vector painting for the SVG fallback and the flat map's sprite.
// The bow points right and the aft hold (-7, 0) stays clear for the load.
export type CargoArt = [fill: string, path: string][];
export function cargoVessel(style: CatanShipStyle, winter: boolean): CargoArt {
  const { stripe, sail, trim } = CARGO_PAINT[style];
  const art: CargoArt = [
    ["#17334855", "M-16 -5Q0 -13 18 2Q5 13 -15 8Z"],
  ];
  if (winter) art.push(
    ["#283849", "M-16 -9H15L12 -7H-16ZM-16 9H15L12 7H-16Z"],
    ["#b67339", "M-12 -9H-10V9H-12ZM8 -9H10V9H8Z"],
    ["#effaff", "M-16 -10H14L15 -9H-16ZM-16 8H12L14 9H-16Z"],
  );
  art.push(
    ["#4c2924", "M-16 -6Q2 -11 18 0Q2 11 -16 6Z"],
    [trim, "M-15 -5Q2 -9 16 0Q2 9 -15 5Z"],
    [stripe, "M-14 -4Q2 -8 14 0Q2 8 -14 4Z"],
    ["#c77d3f", "M-13 -3H7L12 0L7 3H-13Z"],
    ["#784031", "M-13 -4H-2V4H-13ZM-13 -5H-11V5H-13Z"],
    ["#724129", "M0 -10L13 0L0 10L10 0Z"],
    [sail, "M4 -7L14 0L4 7Q9 0 4 -7Z"],
    ["#563425", "M-3 -11H-1V11H-3Z"],
    ["#a76f44", "M-2 -10Q9 -5 5 7L-2 10Z"],
    [sail, "M-2 -10Q7 -5 6 0Q6 6 -2 9Q1 1 -2 -10Z"],
    [trim, "M-2 -9H-1L1 0L-1 9H-2L0 0Z"],
    [stripe, "M0 -1L-10 -2L-7 0L-10 2L0 1Z"],
  );
  if (style === "royal") art.push([trim, "M0 -3L2 -1L3 -4L4 -1L6 -3L5 2H1Z"]);
  if (style === "merchant") art.push([stripe, "M-2 -10Q3 -7 5 -4L-1 -5ZM-1 5L5 4Q4 6 -2 9ZM0 -1H6V1H0Z"]);
  return art;
}

// Painted on a 26-unit square, with the right edge at the stern.
export function cargoTrail(winter: boolean): CargoArt {
  return winter ? [
    ["#5785a7", "M-13 -8L12 -8.7V-7.5ZM-13 8L12 7.3V8.5Z"],
    ["#fcffff", "M-11 -7L12 -7.5V-6.5ZM-11 9L12 8.5V9.5Z"],
  ] : [
    ["#91dbe699", "M12 -5Q0 -11 -12 -11Q2 -6 12 0Q2 6 -12 11Q0 11 12 5Z"],
    ["#dbfff9", "M12 -4Q5 -9 -12 -11Q4 -8 12 -2ZM12 4Q5 9 -12 11Q4 8 12 2Z"],
    ["#edfff8", "M11 0L0 -3L4 0L-5 2Z"],
  ];
}

export const cargoCrate: CargoArt = [
  ["#48281e", "M-5 -5H5V5H-5Z"],
  ["#f1ab4b", "M-4 -4H4V3H-4Z"],
  ["#995125", "M-3 -3H3V3H-3Z"],
  ["#ffe38b", "M-4 -3L-3 -4L4 2L3 3ZM-4 2L3 -4L4 -3L-3 3Z"],
  ["#69301a", "M-4 3H4V4H-4Z"],
];
