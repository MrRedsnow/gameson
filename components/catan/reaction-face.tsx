import { useId, type ReactNode } from "react";
import type { CatanReaction } from "@/lib/catan-reactions";

const ink = "#21162b";
const white = "#fffdf1";
const pink = "#ff7486";

function pair(left: ReactNode) {
  return <>{left}<g transform="translate(64 0) scale(-1 1)">{left}</g></>;
}

const blush = pair(<ellipse cx="13" cy="38" rx="6" ry="3" fill="#ff556d" opacity=".56" />);
const smile = <>
  <path d="M17 37Q32 41 47 37C45 57 19 57 17 37Z" stroke={ink} strokeWidth="2" />
  <path d="M19 38Q32 41 45 38L43 41Q32 45 21 41Z" fill={white} />
  <path d="M24 47Q32 42 40 47Q32 54 24 47Z" fill={pink} />
</>;

// Keep facial features independent of the player's paint so the picker and
// all of the floating copies can reuse the same artwork.
const expressions = {
  angry: <>
    {pair(<>
      <path d="M12 23Q12 38 28 33L28 29Z" fill={white} />
      <ellipse cx="23" cy="29" rx="4.3" ry="5.3" />
      <circle cx="21.5" cy="28.5" r="1.25" fill="white" />
      <path d="M10 17Q18 22 29 25L30 31C20 29 11 25 10 17Z" />
    </>)}
    <path d="M18 48C22 34 42 34 46 48Q32 38 18 48Z" stroke="white" strokeOpacity=".22" strokeWidth="2" paintOrder="stroke" />
    <path d="M42 8Q46 14 42 16M50 10Q47 15 54 15M44 21Q46 16 51 20" fill="none" stroke="#be2135" strokeWidth="3" />
  </>,
  smug: <>
    {blush}
    <path d="M10 20Q18 12 27 23Q17 19 10 20ZM36 20Q45 7 54 17Q45 14 36 20Z" />
    <path d="M12 27L28 30Q17 37 12 27ZM36 28L52 22Q51 33 36 28Z" fill={white} />
    <circle cx="22" cy="29" r="3.7" /><circle cx="45" cy="25" r="3.7" />
    <path d="M12 26L27 29M37 27L52 21" fill="none" stroke={ink} strokeWidth="3.5" />
    <path d="M15 39Q32 45 49 32C47 53 24 56 15 39Z" stroke={ink} strokeWidth="2.6" />
    <path d="M18 40Q34 44 47 35Q45 40 42 41Q29 48 18 40Z" fill={white} />
    <path d="M28 48Q34 44 40 46Q34 50 28 48Z" fill={pink} />
    <path d="M50 30L52 35L57 37L52 39L50 44L48 39L43 37L48 35Z" fill="white" />
  </>,
  despair: <>
    {pair(<>
      <path d="M10 22Q20 21 26 12Q26 23 10 22Z" />
      <path d="M15 29Q15 45 9 52Q16 61 24 58Q20 48 23 28Z" fill="#28baff" stroke="#1961aa" strokeWidth="1.5" />
      <path d="M17 31Q17 43 14 51" fill="none" stroke="#baf6ff" strokeWidth="3" />
      <path d="M11 28Q20 24 26 30" fill="none" stroke={ink} strokeWidth="4.5" />
    </>)}
    <path d="M23 47C23 29 41 29 41 47Q41 52 32 51Q23 52 23 47Z" />
    <path d="M27 39Q32 32 37 39Q32 41 27 39Z" fill={white} />
    <path d="M25 47Q32 42 39 47Q39 50 32 50Q25 50 25 47Z" fill={pink} />
  </>,
  pleading: <>
    {blush}
    {pair(<>
      <path d="M11 20Q20 18 25 11Q26 20 11 20Z" />
      <circle cx="20" cy="30" r="10.5" fill={white} />
      <circle cx="21" cy="30" r="9.3" />
      <path d="M14 33Q21 39 28 33Q21 44 14 33Z" fill="#78caff" />
      <circle cx="18" cy="27" r="4" fill="white" />
      <circle cx="25" cy="31" r="1.85" fill="white" />
    </>)}
    <path d="M26 47Q32 41 38 47" fill="none" stroke={ink} strokeWidth="3.8" />
  </>,
  cheer: <>
    {blush}
    {pair(<path d="M12 31Q19 18 26 31" fill="none" stroke={ink} strokeWidth="4.6" />)}
    {smile}
    <path d="M6 22L9 -4L30 12Q21 23 6 22Z" fill="#ffcb37" stroke={ink} strokeWidth="2" />
    <path d="M9 0L14 3L8 9ZM8 14L18 5L23 9L9 21L7 21Z" fill="#ed366b" />
    <circle cx="9" cy="-3" r="4" fill="#6aeced" stroke={ink} strokeWidth="1.5" />
    <path d="M41 6L43 11L48 13L43 15L41 20L39 15L34 13L39 11ZM56 28L63 21L66 25L59 32Z" fill="#ffdf53" />
    <path d="M52 11L56 2M0 39L6 42" stroke="#ff5487" strokeWidth="4" />
    <path d="M61 36L63 42L68 44L63 46L61 52L59 46L53 44L59 42Z" fill="#74fcf8" />
  </>,
  love: <>
    {pair(<>
      <path d="M21 36C-5 24 13 8 20 20C27 7 40 19 21 36Z" fill="#ff2755" stroke="#8f143b" strokeWidth="1.7" />
      <path d="M10 24Q15 29 21 30L28 25L21 35Q13 30 10 24Z" fill="#bf134a" opacity=".65" />
      <path d="M12 22Q12 18 16 19" fill="none" stroke="#ffcec3" strokeWidth="2.6" />
    </>)}
    {smile}
  </>,
} satisfies Record<CatanReaction, ReactNode>;

export function ReactionFace({ reaction, color }: { reaction: CatanReaction; color: string }) {
  const light = useId();
  return <svg viewBox="0 0 64 64" aria-hidden="true" fill={ink} strokeLinecap="round" strokeLinejoin="round">
    <defs>
      <radialGradient id={light} cx=".5" cy=".5" r=".5" fx=".36" fy=".26">
        <stop stopColor="white" stopOpacity=".56" />
        <stop offset=".56" stopColor="white" stopOpacity=".06" />
        <stop offset=".7" stopColor={ink} stopOpacity="0" />
        <stop offset=".94" stopColor={ink} stopOpacity=".35" />
        <stop offset="1" stopColor={ink} stopOpacity=".16" />
      </radialGradient>
    </defs>
    <g transform={reaction === "cheer" ? "translate(3 7) scale(.88)" : undefined}>
      <circle cx="32" cy="32" r="29" fill={color} stroke={ink} strokeWidth="3" />
      <circle cx="32" cy="32" r="29" fill={`url(#${light})`} stroke="white" strokeOpacity=".56" strokeWidth="1.5" />
      <path d="M12 19Q17 9 29 8Q18 13 12 19Z" fill="white" opacity=".6" />
      {expressions[reaction]}
    </g>
  </svg>;
}
