import type { ReactNode } from "react";

export function LegalLinks({ newTab = false, className = "gameson-legal-links" }: { newTab?: boolean; className?: string }) {
  const target = newTab ? { target: "_blank", rel: "noopener noreferrer" } : {};
  return <nav className={className} aria-label="Rechtliches">
    <a href="/datenschutz" {...target}>Datenschutz</a>
    <a href="/nutzungsbedingungen" {...target}>Nutzungsbedingungen</a>
  </nav>;
}

export function GameFooter() {
  return <footer className="game-legal-footer"><LegalLinks newTab /></footer>;
}

export function GameLayout({ theme, children }: { theme: string; children: ReactNode }) {
  return <div className={`game-page ${theme}`}>
    {children}
    <GameFooter />
  </div>;
}
