// The previews use the original pixel bounds of the blue artwork. On the
// board, each frame and its roof snow share the classic 100 × 100 grid.
// The footprint ends at 88 for settlements and 81 for cities.
const designs = { src: "/catan/building-designs-v1.png", width: 1254, height: 1254 };

export const BUILDING_ART = {
  classic: {
    src: "/catan/buildings-v4.png", width: 1774, height: 887,
    settlement: { x: 496, y: 82, width: 356, height: 316 },
    city: { x: 444, y: 464, width: 443, height: 344 },
  },
  market: {
    ...designs,
    settlement: {
      x: 88, y: 152, width: 460, height: 450,
      frame: { x: 10, y: 10, width: 80, height: 78 },
      snow: "M32 20L50 11Q55 10 60 17Q58 21 51 18Q47 22 43 20Q35 25 32 20Z M65 24Q72 22 78 29Q72 33 67 29Z",
    },
    city: {
      x: 650, y: 8, width: 532, height: 594,
      frame: { x: 10, y: 1, width: 80, height: 80 },
      snow: "M20 18L25 12L28 12L33 18Q30 20 27 18Q23 21 20 18Z M44 27L58 21Q63 20 69 26Q65 30 60 27Q56 30 52 28Q46 31 44 27Z",
    },
  },
  palace: {
    ...designs,
    settlement: {
      x: 112, y: 677, width: 392, height: 560,
      frame: { x: 17, y: 5, width: 66, height: 83 },
      snow: "M41 27L47 19H53L59 27Q54 31 50 28Q44 31 41 27Z M27 38L34 32Q39 34 36 38Q30 41 27 38Z",
    },
    city: {
      x: 630, y: 619, width: 552, height: 623,
      frame: { x: 9, y: 1, width: 82, height: 80 },
      snow: "M42 20L48 13H52L58 20Q53 23 50 21Q45 24 42 20Z M19 39L23 33H27L31 39Q27 41 25 39Q21 42 19 39Z M69 39L73 33H77L81 39Q77 42 75 40Q71 42 69 39Z",
    },
  },
} as const;
