import { useId, type ReactNode } from "react";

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
