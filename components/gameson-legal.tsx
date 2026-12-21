import type { ReactNode } from "react";
import { GameBackLink } from "./game-entry";
import "./gameson-legal.css";

const email = "gadia545@googlemail.com";

export function GamesonContact() {
  return <a href={`mailto:${email}`}>{email}</a>;
}

export function GamesonLegal({ title, intro, children }: {
  title: "Datenschutz" | "Nutzungsbedingungen";
  intro: ReactNode;
  children: ReactNode;
}) {
  return <div className="gameson-home gameson-legal">
    <div className="gameson-glow gameson-glow-one" aria-hidden="true" />
    <header>
      <div className="gameson-wordmark"><span aria-hidden="true">G</span>GAMESON</div>
      <GameBackLink />
    </header>
    <main>
      <h1>{title}</h1>
      <p className="gameson-legal-intro">{intro}</p>
      {children}
    </main>
    <footer>
      <GameBackLink />
      {title === "Datenschutz"
        ? <a href="/nutzungsbedingungen">Nutzungsbedingungen</a>
        : <a href="/datenschutz">Datenschutz</a>}
    </footer>
  </div>;
}
