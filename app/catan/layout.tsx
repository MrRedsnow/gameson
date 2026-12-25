import type { Metadata } from "next";
import { GameLayout } from "@/components/gameson-footer";
import "./catan.css";
import "@/components/catan/island-designs.css";
import "@/components/catan/island-weather.css";
import "@/components/catan/reactions.css";
import "@/components/catan/longest-route.css";
import "@/components/catan/scoreboard.css";
import "@/components/catan/statistics.css";
import "@/components/catan/statistics-charts.css";
import "@/components/catan/online-status.css";
import "@/components/catan/resource-feedback.css";
import "@/components/catan/event-notice.css";
import "@/components/catan/cheat-notice.css";
import "@/components/catan/board-effects.css";
import "@/components/catan/ambient-island.css";
import "@/components/catan/interactions.css";
import "@/components/catan/development-art.css";

export const metadata: Metadata = {
  title: "Die Siedler von Catan – Gameson",
  description: "Catan für 2–8 Personen in einer Online-Lobby oder für 2–4 an einem Gerät. Wählbares Siegpunktziel, standardmäßig 12.",
  openGraph: { title: "Die Siedler von Catan – Gameson", description: "Handelt, baut und besiedelt die Insel. Online für 2–8 Personen.", images: [] },
  twitter: { title: "Die Siedler von Catan – Gameson", description: "Handelt, baut und besiedelt die Insel. Online für 2–8 Personen.", images: [] },
};
export default function CatanLayout({ children }: { children: React.ReactNode }) {
  return <GameLayout theme="catan-theme">{children}</GameLayout>;
}
