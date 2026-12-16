"use client";

import { useEffect, useState } from "react";
import { VenetianMask, X } from "lucide-react";
import type { CatanView } from "@/lib/catan";

/** Skip the opening snapshot and show each subsequent catch once, even in a batched update. */
export function CheatNotice({ game }: { game: CatanView }) {
  const [seen, setSeen] = useState(game.sequence);
  const notice = game.notifications?.find((entry) => entry.kind === "cheat_caught" && entry.id > seen);
  const id = notice?.id;

  useEffect(() => {
    if (id === undefined) return;
    const timer = window.setTimeout(() => setSeen(id), 8000);
    return () => window.clearTimeout(timer);
  }, [id]);

  if (!notice) return null;
  return <div key={notice.id} className="catan-cheat-notice">
    <div role="alert" aria-atomic="true">
      <strong><VenetianMask aria-hidden="true" />{notice.title}</strong>
      <p>{notice.message}</p>
    </div>
    <button type="button" aria-label="Meldung schließen" onPointerDown={(event) => event.stopPropagation()} onClick={() => setSeen(notice.id)}>
      <X aria-hidden="true" />
    </button>
  </div>;
}
