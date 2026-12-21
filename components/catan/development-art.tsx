import { useId } from "react";
import type { Development } from "@/lib/catan";

// Keep the same silhouette and highlights in the hand and on the enlarged card.
const scenes = {
  knight: <g>
    <path d="M5 77Q10 55 27 52L50 51Q68 57 73 79" fill="#234f8c" />
    <path d="M6 69Q13 53 30 53L40 61L29 69L18 60L21 69Z" fill="#438eba" />
    <path d="M33 25Q36 11 22 14L26 10Q11 12 10 29Q15 23 19 24L16 28Q24 21 31 28Z" fill="#ab3134" />
    <path d="M39 22C42 5 20 1 13 19L23 14L20 18Q31 14 34 24Z" fill="#f06444" />
    <path d="M23 11Q30 8 35 14" stroke="#ffb169" strokeWidth="2" fill="none" />
    <path d="M31 27L30 19L40 17L45 25" fill="#e9a23c" stroke="#ffe096" strokeWidth="2" />
    <path d="M22 48Q13 22 39 21Q54 19 59 35L54 57L39 66L19 55Z" fill="#738fa7" stroke="#152f45" strokeWidth="2" />
    <path d="M21 39Q20 23 39 22L33 39ZM40 23Q52 21 57 33L48 34Z" fill="#e5f7fc" />
    <path d="M26 48L19 55L33 58L36 45L51 45L51 60L40 66L28 60Z" fill="#3c5976" />
    <path d="M27 37L61 31L59 41L36 48Z" fill="#122738" />
    <path d="M24 37L45 29L62 30L61 34L43 36L29 41Z" fill="#fce0a2" stroke="#96612b" strokeWidth="1.3" />
    <path d="M29 40L42 45L61 38L58 53L46 63L31 57Z" fill="#94b7ca" stroke="#254058" strokeWidth="1.5" />
    <path d="M43 45L61 38L58 52L46 62Z" fill="#ebf6f7" />
    <path d="M32 43L46 47L60 40M44 47L46 60" fill="none" stroke="#fff" strokeWidth="1.6" />
    <path d="M49 49L50 54M53 47L54 51M57 45V48" stroke="#365367" strokeWidth="2" />
    <circle cx="27" cy="40" r="5" fill="#d08a31" stroke="#ffe79b" strokeWidth="1.8" />
    <circle cx="26" cy="39" r="2" fill="#fff1ba" />
  </g>,
  road_building: <g>
    <path d="M0 0H80V46H0Z" fill="#83d8e6" />
    <circle cx="51" cy="21" r="12" fill="#ffefaf" />
    <path d="M3 25H39Q36 20 30 21Q23 10 16 21Q10 20 3 25Z" fill="#f6fff1" />
    <path d="M0 43L23 27L30 32L43 20L63 37L80 26V50H0Z" fill="#5c8f95" />
    <path d="M31 31L43 20L52 28L44 25L40 29L38 27Z" fill="#d4f4e3" />
    <path d="M0 44Q14 31 47 37Q64 29 80 35V80H0Z" fill="#95c844" />
    <path d="M0 40Q29 36 42 52Q64 36 80 39V80H0Z" fill="#5c9e39" />
    <path d="M0 46Q29 49 34 65Q59 48 80 54V80H0Z" fill="#2c753e" />
    <path d="M45 36Q30 39 50 42C75 46 67 54 49 58Q30 65 51 79H13Q5 60 41 54C65 50 55 47 42 45Q23 41 45 36Z" fill="#c4873f" />
    <path d="M45 36Q32 39 51 42C72 47 64 52 47 56Q26 64 51 79H19Q6 63 42 53C64 48 54 46 42 44Q26 41 45 36Z" fill="#ffe5a0" />
    <path d="M27 65L36 67M45 53L49 55M57 45L55 47" stroke="#d7a55b" strokeWidth="2" />
    <path d="M20 31V56M66 26V41" stroke="#63391e" strokeWidth="4" />
    <path d="M20 23L11 39H14L7 49L20 47L31 49L25 39H28ZM66 18L60 30H62L57 37L66 36L74 37L69 30H71Z" fill="#14584a" />
    <path d="M20 23L11 39L20 35ZM20 36L7 49L19 44ZM66 18L60 30L66 28ZM66 28L57 37L65 34Z" fill="#51a763" />
    <path d="M58 54V70" stroke="#79442b" strokeWidth="4" />
    <path d="M45 52L62 50L68 54L63 59L46 61Z" fill="#d78838" stroke="#703f28" strokeWidth="1.6" />
    <path d="M46 53L62 51L66 54" fill="none" stroke="#ffdc8a" strokeWidth="2" />
  </g>,
  plenty: <g>
    <path d="M39 8V13M17 16L22 21M8 36H15M16 54L22 49M63 16L58 21M72 36H65M64 54L58 49" stroke="#ffdd70" strokeWidth="3.5" />
    <path d="M31 55C31 48 21 47 21 35A19 19 0 1 1 59 35C59 47 49 48 49 55Z" fill="#f3aa32" stroke="#ffe19c" strokeWidth="2.4" />
    <circle cx="39" cy="33" r="15" fill="#ffde58" />
    <path d="M27 32Q28 24 36 22" fill="none" stroke="#fffbce" strokeWidth="4" />
    <path d="M37 54L32 36L40 41L48 36L43 54" fill="none" stroke="#b65c15" strokeWidth="3" />
    <path d="M37 53L33 37L40 41L47 37L43 53" fill="none" stroke="#fffdeb" strokeWidth="2.2" />
    <path d="M30 54H50L48 64L43 69H37L32 64Z" fill="#68849e" stroke="#234255" strokeWidth="1.5" />
    <path d="M31 56H49M32 61L48 60M35 65L45 64" stroke="#d9eff6" strokeWidth="2.8" />
    <path d="M58 8L60 14L66 16L60 18L58 24L56 18L50 16L56 14Z" fill="#fff9cc" />
  </g>,
  monopoly: <g>
    <path d="M20 56C19 42 23 38 35 26L26 14L36 16L41 9L46 16L57 11L51 26C72 40 77 66 48 66Q21 68 20 56Z" fill="#a84033" stroke="#532331" strokeWidth="2" />
    <path d="M22 52Q23 38 36 27L29 16L39 19L41 11L46 19L55 14L49 27Q68 51 46 57Z" fill="#df6040" />
    <path d="M25 42Q28 34 38 28L34 39L44 31L38 48ZM31 16L41 23L40 17Z" fill="#ff9860" />
    <path d="M38 27Q48 28 51 44L45 32ZM53 30Q67 44 58 54L56 43Z" fill="#8d3031" />
    <path d="M34 25Q42 22 51 25Q61 23 57 33L54 39" stroke="#ffc46a" strokeWidth="4" fill="none" />
    <path d="M34 24Q42 21 51 24" fill="none" stroke="#fff2b7" strokeWidth="1.8" />
    <path d="M11 45H37V60A13 5 0 0 1 11 60Z" fill="#d48924" stroke="#7e431f" strokeWidth="1.4" />
    <path d="M15 46V61M20 46V63" stroke="#ffdf72" strokeWidth="3" />
    <path d="M11 50Q24 58 37 50M11 55Q24 63 37 55" stroke="#a85719" strokeWidth="1.6" fill="none" />
    <ellipse cx="24" cy="45" rx="13" ry="5" fill="#ffbd37" stroke="#ffea8b" strokeWidth="2" />
    <ellipse cx="24" cy="45" rx="7" ry="2" fill="#e39422" />
    <circle cx="47" cy="56" r="14" fill="#b5611c" stroke="#813919" strokeWidth="1.4" />
    <circle cx="45" cy="55" r="13" fill="#ffbe30" stroke="#ffea92" strokeWidth="2" />
    <circle cx="45" cy="55" r="10" fill="none" stroke="#db7e19" strokeWidth="1.6" />
    <path d="M45 47L51 55L45 62L39 55Z" fill="#fff3a1" />
    <path d="M45 47L51 55L45 62Z" fill="#d6871a" />
  </g>,
  victory: <g>
    <path d="M40 68Q22 65 17 51M40 68Q58 65 63 51" fill="none" stroke="#ddb25f" strokeWidth="1.7" />
    <path d="M18 54Q12 54 9 46Q18 47 18 54M24 61Q14 63 12 56Q19 55 24 61M32 66Q24 70 19 64Q28 61 32 66M27 63Q28 55 20 53Q22 61 27 63M37 67Q35 59 28 59Q29 65 37 67" fill="#ffdf88" />
    <path d="M62 54Q68 54 71 46Q62 47 62 54M56 61Q66 63 68 56Q61 55 56 61M48 66Q56 70 61 64Q52 61 48 66M53 63Q52 55 60 53Q58 61 53 63M43 67Q45 59 52 59Q51 65 43 67" fill="#eab45a" />
    <path d="M13 24L29 34L40 15L51 34L67 24L59 51Q40 56 21 51Z" fill="#f6ae33" stroke="#ffe794" strokeWidth="2.6" />
    <path d="M15 27L30 45L40 17L52 45L65 27L58 49H22Z" fill="#c27026" />
    <path d="M15 28L19 31L26 44L20 42ZM40 18L32 41L40 36L48 41ZM64 28L58 42L53 44L61 31Z" fill="#fff1a4" />
    <path d="M21 46Q40 50 59 46" fill="none" stroke="#ffda67" strokeWidth="5" />
    <path d="M40 28L48 39L40 49L32 39Z" fill="#1786bb" stroke="#ffefae" strokeWidth="2.4" />
    <path d="M40 30L40 39H34Z" fill="#90fffb" /><path d="M40 47L40 39H46Z" fill="#154278" />
    <g fill="#fff4b1"><circle cx="13" cy="24" r="3" /><circle cx="40" cy="14" r="4" /><circle cx="67" cy="24" r="3" /></g>
  </g>,
};

const backgrounds = {
  knight: ["#74c5d5", "#203851"],
  road_building: ["#87c857", "#2c753e"],
  plenty: ["#e6ab3f", "#115265"],
  monopoly: ["#d6a86a", "#572d40"],
  victory: ["#7761ad", "#282b55"],
};

export function DevelopmentArt({ type }: { type: Development }) {
  const id = useId();
  const [light, dark] = backgrounds[type];
  return <svg className="catan-development-art" data-art={type} width="80" height="80" viewBox="0 0 80 80" aria-hidden="true" strokeLinecap="round" strokeLinejoin="round">
    <defs>
      <clipPath id={`${id}-clip`}><circle cx="40" cy="40" r="37" /></clipPath>
      <radialGradient id={`${id}-sky`} cx=".46" cy=".42" r=".56">
        <stop stopColor={light} /><stop offset="1" stopColor={dark} />
      </radialGradient>
      <linearGradient id={`${id}-rim`} x2=".3" y2="1">
        <stop stopColor="#fff7c0" /><stop offset=".48" stopColor="#d39141" /><stop offset=".82" stopColor="#f8d884" /><stop offset="1" stopColor="#bc7736" />
      </linearGradient>
    </defs>
    <circle cx="40" cy="40" r="39" fill={`url(#${id}-rim)`} />
    <circle cx="40" cy="40" r="37" fill={`url(#${id}-sky)`} />
    <g clipPath={`url(#${id}-clip)`}>{scenes[type]}</g>
    <circle cx="40" cy="40" r="36.5" fill="none" stroke="#432f1e" strokeOpacity=".5" />
  </svg>;
}
