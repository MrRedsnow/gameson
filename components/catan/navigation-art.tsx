import { useId, type ReactNode } from "react";

export function NavigationCrest() {
  const rim = useId();
  const glow = useId();
  return <svg className="catan-nav-crest" viewBox="0 0 260 22" aria-hidden="true">
    <defs>
      <linearGradient id={rim}>
        <stop stopColor="#ffdc91" stopOpacity="0" />
        <stop offset=".4" stopColor="#ffe2a0" />
        <stop offset=".5" stopColor="#fff7d4" />
        <stop offset=".6" stopColor="#ffe2a0" />
        <stop offset="1" stopColor="#ffdc91" stopOpacity="0" />
      </linearGradient>
      <radialGradient id={glow}>
        <stop stopColor="#66ffef" stopOpacity=".65" />
        <stop offset="1" stopColor="#24cec9" stopOpacity="0" />
      </radialGradient>
    </defs>
    <path d="M106 9.5Q121 9.5 130 1Q139 9.5 154 9.5V10H106Z" fill="#204258" />
    <ellipse cx="130" cy="9" rx="22" ry="9" fill={`url(#${glow})`} />
    <path d="M0 9.5H106Q121 9.5 130 1Q139 9.5 154 9.5H260" stroke={`url(#${rim})`} strokeWidth="1.6" fill="none" />
    <path d="M124 11L130 5L136 11L130 9Z" fill="#befff6" />
    <path d="M124 11L130 9L136 11L130 13Z" fill="#50dcda" />
  </svg>;
}

function NavigationSymbol({ children }: { children: ReactNode }) {
  const metal = useId();
  return <svg viewBox="0 0 24 24" aria-hidden="true" fill={`url(#${metal})`}>
    <defs>
      <linearGradient id={metal} x2="0" y2="1">
        <stop stopColor="currentColor" />
        <stop offset="1" stopColor="var(--catan-nav-metal, #96b1c6)" />
      </linearGradient>
    </defs>
    {children}
  </svg>;
}

export function NavigationMap() {
  return <NavigationSymbol>
    <path d="M1 5L7.5 2V19L1 22Z M9 2L15 5V22L9 19Z M16.5 5L23 2V19L16.5 22Z" />
    <path d="M9 2L15 5V22L9 19Z" fill="#372913" opacity=".13" />
  </NavigationSymbol>;
}

export function NavigationHammer() {
  return <NavigationSymbol>
    <path d="M1.5 18.5L11 9L15 13L5.5 22.5Q4.5 23.5 3.5 22.5L1.5 20.5Q.5 19.5 1.5 18.5Z" />
    <path d="M8 3Q13-1 18 4L20 6Q19 7 20 8L21 9L22 8L24 10L19 15L17 13L18 12L17 11Q16 10 15 11L11 7Q12 5 8 3Z" />
  </NavigationSymbol>;
}

export function NavigationPlayers() {
  return <NavigationSymbol>
    <circle cx="8.5" cy="7" r="5" />
    <path d="M1 21Q1 13.5 8.5 13.5T16 21Q16 22 15 22H2Q1 22 1 21Z" />
    <path d="M13.5 3A5 5 0 1 1 13.5 11Q17 7 13.5 3 M14 13.5Q23 13 23 21Q23 22 22 22H18Q18 16 14 13.5Z" opacity=".85" />
  </NavigationSymbol>;
}
