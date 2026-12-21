import { useId } from "react";

export function ScoreCup() {
  const gold = useId();
  return <svg className="catan-score-cup" viewBox="0 0 24 24" aria-hidden="true">
    <defs>
      <linearGradient id={gold}>
        <stop stopColor="#b56c25" /><stop offset=".18" stopColor="#ffe99e" /><stop offset=".38" stopColor="#fff4b7" />
        <stop offset=".55" stopColor="#f4b849" /><stop offset=".85" stopColor="#cb7e23" /><stop offset="1" stopColor="#ffdc70" />
      </linearGradient>
    </defs>
    <path d="M7 5H2C2 10 5 12 9 13M17 5H22C22 10 19 12 15 13" fill="none" stroke="#ffe59a" strokeWidth="1.7" strokeLinejoin="round" />
    <path fill={`url(#${gold})`} d="M5.5 2H18.5Q18.4 12 13 15Q12.7 18.5 16 19V21H8V19Q11.3 18.5 11 15Q5.6 12 5.5 2" />
    <path d="M5.5 2.4H18.5M7 21H17" fill="none" stroke="#ffe399" strokeWidth="1.6" strokeLinecap="round" />
    <path d="M7 22H17" stroke="#b9762b" strokeLinecap="round" />
  </svg>;
}

export function ScoreCrown() {
  const gold = useId();
  return <svg className="catan-score-crown" viewBox="0 0 26 24" aria-hidden="true">
    <defs>
      <linearGradient id={gold}>
        <stop stopColor="#d69132" /><stop offset=".33" stopColor="#fff2a1" /><stop offset=".52" stopColor="#ffc552" />
        <stop offset=".74" stopColor="#dd8a2c" /><stop offset="1" stopColor="#ffe89c" />
      </linearGradient>
    </defs>
    <path fill={`url(#${gold})`} d="M2 7L8 11L13 3L18 11L24 7L21.5 18H4.5ZM4.5 19H21.5V22H4.5Z" />
    <g fill="#ffdf81"><circle cx="2" cy="7" r="1.5" /><circle cx="13" cy="3" r="1.8" /><circle cx="24" cy="7" r="1.5" /></g>
  </svg>;
}

export function ScoreLaurel() {
  return <svg className="catan-score-laurel" viewBox="0 0 18 40" aria-hidden="true">
    <path d="M17 39C3 31 1 13 12 4" fill="none" stroke="#dfae5f" strokeWidth="1.2" />
    <path fill="#ffe59b" d="M10 7Q10 2 16 1Q15 6 10 7M7 11Q12 11 14 7Q9 7 7 11M5 17Q10 16 11 12Q6 13 5 17M5 23Q10 20 9 16Q5 18 5 23M7 29Q11 25 9 21Q6 24 7 29M11 34Q14 29 11 26Q8 30 11 34" />
    <path fill="#eac47b" d="M8 10Q4 7 8 3Q10 7 8 10M5 16Q1 13 4 9Q7 12 5 16M5 22Q0 21 1 15Q5 17 5 22M6 28Q1 27 1 22Q5 23 6 28M10 33Q4 34 3 29Q8 29 10 33M15 38Q9 40 7 35Q12 34 15 38" />
  </svg>;
}

export function VictoryTrim() {
  const gem = useId();
  return <svg className="catan-victory-trim" viewBox="0 0 180 16" aria-hidden="true">
    <defs>
      <radialGradient id={gem} cx=".38" cy=".35">
        <stop stopColor="white" /><stop offset=".6" stopColor="#82e7ff" /><stop offset="1" stopColor="#2781b3" />
      </radialGradient>
    </defs>
    {[false, true].map((mirror) => <g key={String(mirror)} transform={mirror ? "translate(180 0) scale(-1 1)" : undefined}>
      <path d="M4 8Q18 0 29 6T56 4Q71 -2 85 8M38 8Q55 9 63 4Q76 0 85 8" stroke="#ffdf93" strokeWidth="1.5" fill="none" />
      <path fill="#daa454" d="M16 8Q25 4 31 8M48 8Q62 0 72 8M72 7Q80 7 83 11Q79 5 72 7" />
    </g>)}
    <path d="M90 1L97 8L90 15L83 8Z" fill={`url(#${gem})`} stroke="#ffe8a6" strokeWidth="2" />
  </svg>;
}
