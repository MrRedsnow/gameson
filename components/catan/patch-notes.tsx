"use client";

import { useEffect, useState } from "react";
import { ArrowLeftRight, Dices, Settings, Smartphone, Trophy } from "lucide-react";
import { GameDialog } from "@/components/game-entry";
import { Button } from "@/components/ui/button";
import { storePreference } from "./store-preference";

const STORAGE_KEY = "gameson-catan-patch-notes-v1";
const PATCH_DATE = "21. Dezember 2026";
const changes = [
  {
    Icon: ArrowLeftRight, title: "Bauen und handeln",
    text: "Tippe auf einen Rohstoff, um zu handeln. Im Baumenü kannst du fehlende Rohstoffe direkt anfragen.",
  },
  {
    Icon: Smartphone, title: "Zugende auf Touchgeräten",
    text: "Halte „Zug beenden“ 0,7 Sekunden gedrückt. Zugschutz und Vibration kannst du ausschalten.",
  },
  {
    Icon: Settings, title: "Persönliche Einstellungen",
    text: "Catan merkt sich deine Ansicht. Über das Zahnrad kannst du deine Einstellungen zurücksetzen.",
  },
  {
    Icon: Dices, title: "Würfel und Karten",
    text: "Entwicklungskarten haben neue Bilder. In 2D leuchten gewürfelte Felder wieder auf und Rohstoffe fliegen zu dir.",
  },
  {
    Icon: Trophy, title: "Punktetafel",
    text: "Ihr seht jetzt eure Platzierung. Zum Schluss gibt es Medaillen und ein Siegesbanner.",
  },
];

let shownWithoutStorage = false;

function isNewPatch() {
  if (shownWithoutStorage) return false;
  try { return window.localStorage.getItem(STORAGE_KEY) !== PATCH_DATE; }
  catch { return true; }
}

export function CatanPatchNotes() {
  const [open, setOpen] = useState(isNewPatch);
  useEffect(() => {
    if (open) shownWithoutStorage = !storePreference(STORAGE_KEY, PATCH_DATE);
  }, [open]);
  if (!open) return null;

  const close = () => setOpen(false);
  return <GameDialog theme="catan" kicker={`Patch-Notes · ${PATCH_DATE}`} title="Neu in Catan"
    closeLabel="Patch-Notes schließen" onClose={close}
    footer={<Button className="game-accept-action" onClick={close}>Zur Kartenabstimmung</Button>}>
    <ul className="catan-patch-notes">
      {changes.map(({ Icon, title, text }) => <li key={title}>
        <Icon aria-hidden="true" />
        <div><strong>{title}</strong><p>{text}</p></div>
      </li>)}
    </ul>
  </GameDialog>;
}
