import type { Metadata } from "next";
import "./catan.css";
import "@/components/catan/resource-feedback.css";
import "@/components/catan/event-notice.css";
import "@/components/catan/cheat-notice.css";
import "@/components/catan/board-effects.css";
import "@/components/catan/ambient-island.css";

export const metadata: Metadata = {
  title: "Die Siedler von Catan – Gameson",
  description: "Catan für 3–8 Personen in einer Online-Lobby oder für 3–4 an einem Gerät. Wählbares Siegpunktziel, standardmäßig 12.",
  openGraph: { title: "Die Siedler von Catan – Gameson", description: "Handelt, baut und besiedelt die Insel. Online für 3–8 Personen.", images: [] },
  twitter: { title: "Die Siedler von Catan – Gameson", description: "Handelt, baut und besiedelt die Insel. Online für 3–8 Personen.", images: [] },
};
export default function CatanLayout({ children }: { children: React.ReactNode }) { return <div className="catan-theme">{children}</div>; }
