import type { SeaCreatureKind } from "@/lib/catan-ambient";

function Leviathan({ color }: { color: string }) {
  return <>
    <path className="catan-ambient-sea-creature-tail" d="M-47 1c2-5 2-9 0-15 5 2 8 5 9 8l6-4c-1 5-4 8-8 11l-4 4Z" fill="#405c70" stroke="#192f40" strokeWidth="1.1" />
    <path d="M-32 0C-28-13-13-20 1-19l-5-5 10 4-1-7 11 7c7-1 11 1 15 5l8 1 8 5c4 3 4 7 1 11-5 6-16 9-30 9L-32 7Z" fill={color} stroke="#152e41" strokeWidth="1.5" />
    <path d="M-31 1c9-2 17-3 23-2 13 3 24 5 37 1 4-1 8-2 11-2-5 7-15 10-28 10L-29 6Z" fill="#1d3849" />
    <path d="M10-8c-2 5-7 10-16 12 8 3 18 0 22-6m-37-8 7-3m-3 6 9-3m-1-4 7-2m6 1 6 1" fill="none" stroke="#acc0c5" strokeWidth="1.25" strokeLinecap="round" opacity=".55" />
    <path d="M17-12c5-5 11-4 15-1m-9 13c9 2 18-1 24-5" fill="none" stroke="#142938" strokeWidth="1.35" strokeLinecap="round" />
    <ellipse cx="31" cy="-9" rx="2.1" ry="1.75" fill="#fadd99" />
    <circle cx="31.5" cy="-9" r=".8" fill="#172a35" />
  </>;
}

function SeaSerpent({ color }: { color: string }) {
  return <>
    <path className="catan-ambient-sea-creature-tail" d="M-51 5c8-4 12-13 22-13 6 0 9 4 10 11l-8 2c-1-5-3-6-7-5-6 1-9 6-17 8Z" fill={color} stroke="#1b3937" strokeWidth="1.2" />
    <path d="M-24 4c4-5 8-19 22-19C8-15 13-6 15 5l-8 3C3-2 0-6-5-5c-4 1-7 5-10 11Z" fill={color} stroke="#1b3937" strokeWidth="1.3" />
    <path d="M11 9c6-6 10-11 11-18 1-6-1-10 3-15l-5-5 9 2 3-7 4 6c4 0 5 1 8 4l7 3c2 1 1 4-1 5l-9 4c-3 2-7 1-9-1 1 9-3 17-11 23Z" fill={color} stroke="#193632" strokeWidth="1.45" />
    <path d="M25 3c5-7 6-13 5-17 0-2 1-4 3-5 2 4 5 3 10 2l5-1-7 5c-3 1-6 1-9-1 1 9-3 17-11 23l-6-1Z" fill="#b8af78" />
    <path d="M-40-2c2-2 5-3 8-3m14 0c4-5 8-7 14-7m7 1 4 4m17 8 4 2m0-9 3 1m-4-7c1-2 2-3 4-4" fill="none" stroke="#c1cf95" strokeWidth="1.15" strokeLinecap="round" opacity=".67" />
    <path d="M33-21c1-2 3-2 5-1m1 5 10-2" fill="none" stroke="#254739" strokeWidth="1.05" strokeLinecap="round" />
    <ellipse cx="37" cy="-21" rx="1.7" ry="1.45" fill="#f8cf78" />
    <path d="M37.3-22v2" stroke="#23372e" strokeWidth=".8" strokeLinecap="round" />
  </>;
}

export function SeaCreature({ id, kind }: { id: string; kind: SeaCreatureKind }) {
  const leviathan = kind === "leviathan";
  const fill = `url(#${id}-skin)`;
  return <g data-ambient-sea-creature={kind}>
    <defs>
      <radialGradient id={`${id}-shadow`}>
        <stop offset=".3" stopColor="#08222e" stopOpacity=".65" />
        <stop offset="1" stopColor="#0c2d37" stopOpacity="0" />
      </radialGradient>
      <linearGradient id={`${id}-skin`} gradientUnits="userSpaceOnUse" x1="0" y1="-30" x2="0" y2="10">
        <stop offset="0" stopColor={leviathan ? "#a4b1b4" : "#a6a975"} />
        <stop offset=".53" stopColor={leviathan ? "#638192" : "#66846a"} />
        <stop offset="1" stopColor={leviathan ? "#34516a" : "#315e59"} />
      </linearGradient>
      <linearGradient id={`${id}-waterline`} gradientUnits="userSpaceOnUse" x1="0" y1="-2" x2="0" y2="9">
        <stop offset="0" stopColor="white" />
        <stop offset="1" stopColor="white" stopOpacity="0" />
      </linearGradient>
      <mask id={`${id}-surface`} maskUnits="userSpaceOnUse" x="-54" y="-40" width="108" height="80">
        <rect x="-54" y="-40" width="108" height="80" fill={`url(#${id}-waterline)`} />
      </mask>
    </defs>
    <ellipse cx="0" cy="4" rx="54" ry={leviathan ? 11 : 8} fill={`url(#${id}-shadow)`} />
    <g mask={`url(#${id}-surface)`}>
      <g className="catan-ambient-sea-creature-surface">
        {leviathan ? <Leviathan color={fill} /> : <SeaSerpent color={fill} />}
      </g>
    </g>
    <g className="catan-ambient-sea-creature-wake" fill="none" stroke="#cde5d3" strokeLinecap="round">
      <path d={leviathan ? "M-47-1q6 2 13 1m3 4c17 4 42 7 61 1m6-1q8-2 14-6" : "M-49 6q4 0 10-3m5-1q5 3 12 2m1 3q8 2 16 0m11-2q11 4 26 0m2-3 4-1"} strokeWidth="1.3" />
      <path d="M-51 6q7 3 13 3m8 2q9 3 18 2m28 0q13-1 23-5" strokeWidth=".75" opacity=".55" />
    </g>
  </g>;
}
