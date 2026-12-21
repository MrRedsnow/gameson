"use client";

import { useEffect, useRef, useState } from "react";
import { ChevronLeft, ChevronRight, LogIn, RotateCcw, Trophy } from "lucide-react";
import { GameDialog } from "@/components/game-entry";
import { Button } from "@/components/ui/button";
import { fetchLeaderboard, LEADERBOARD_PAGE_SIZE, type LeaderboardPage } from "@/lib/account";
import "./leaderboard.css";

const number = new Intl.NumberFormat("de-DE");

function Standings({ entries, myId }: LeaderboardPage) {
  return <table className="catan-standings" aria-label="Catan-Siege weltweit">
    <thead><tr><th scope="col">Rang</th><th scope="col">Profil</th><th scope="col">Siege</th></tr></thead>
    <tbody>
      {entries.map(({ id, rank, name, avatar, wins }) => <tr key={id} className={id === myId ? "is-me" : undefined}>
        <td><span className="catan-rank" data-rank={rank}>{number.format(rank)}</span></td>
        <th scope="row">
          <div className="catan-ranked-player">
            <span className="catan-ranked-avatar" aria-hidden="true">
              {avatar ? <picture><img src={avatar} alt="" width={36} height={36} /></picture>
                : name.split(/\s+/).slice(0, 2).map((part) => Array.from(part)[0]).join("").toLocaleUpperCase("de")}
            </span>
            <bdi>{name}</bdi>
            {id === myId && <small>Du</small>}
          </div>
        </th>
        <td>{number.format(wins)}</td>
      </tr>)}
    </tbody>
  </table>;
}

// null closes the dialog. An open page is either loading, unavailable or ready.
type Ranking = { offset: number; page?: LeaderboardPage | null };

export function CatanLeaderboard({ onLogin }: { onLogin?: () => void }) {
  const [ranking, setRanking] = useState<Ranking | null>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const results = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!ranking || ranking.page !== undefined) return;
    const { offset } = ranking;
    let active = true;
    fetchLeaderboard(offset).then(
      (page) => { if (active) setRanking({ offset, page }); },
      () => { if (active) setRanking({ offset, page: null }); },
    );
    return () => { active = false; };
  }, [ranking]);

  function show(offset: number) {
    results.current?.focus();
    setRanking({ offset });
  }
  function close() {
    setRanking(null);
    requestAnimationFrame(() => trigger.current?.focus());
  }

  const { offset = 0, page } = ranking ?? {};
  const pagination = (offset > 0 || page?.hasMore) && <nav className="catan-rank-pages" aria-label="Seiten der Rangliste">
    <Button type="button" variant="outline" aria-label="Vorherige Seite" disabled={!offset || page === undefined} onClick={() => show(offset - LEADERBOARD_PAGE_SIZE)}><ChevronLeft /></Button>
    <span aria-live="polite">Seite {number.format(offset / LEADERBOARD_PAGE_SIZE + 1)}</span>
    <Button type="button" variant="outline" aria-label="Nächste Seite" disabled={!page?.hasMore} onClick={() => show(offset + LEADERBOARD_PAGE_SIZE)}><ChevronRight /></Button>
  </nav>;

  return <>
    <Button type="button" ref={trigger} className="catan-ranking-button" aria-haspopup="dialog" onClick={() => show(0)}>
      <Trophy aria-hidden="true" />Globale Rangliste
    </Button>
    {ranking && <GameDialog theme="catan" className="catan-ranking-dialog" kicker="Catan · Online" title="Globale Rangliste"
      closeLabel="Rangliste schließen" onClose={close} footer={pagination}>
      {/* The scrollable table has no focusable cells. Let keyboard users reach it to scroll. */}
      {/* eslint-disable-next-line jsx-a11y/no-noninteractive-tabindex */}
      <div className="catan-rank-results" role="region" aria-label="Ergebnisse" tabIndex={page?.entries.length ? 0 : -1} ref={results}>
        {page?.myId === null && onLogin && <div className="catan-rank-login">
          <p><strong>Melde dich an, um an der Rangliste teilzunehmen.</strong>
            Danach kannst du deine Gastsiege aus diesem Browser übernehmen und die Anzeige im Profil freigeben.</p>
          <Button type="button" className="game-accept-action" aria-haspopup="dialog"
            onClick={() => { setRanking(null); onLogin(); }}>
            <LogIn aria-hidden="true" />Jetzt anmelden
          </Button>
        </div>}
        {page?.myId && <div className="catan-rank-login">
          <p>Im Profil kannst du die Anzeige deiner Siege und deines Fotos jederzeit ein- oder ausschalten.</p>
        </div>}
        {page === undefined ? <p role="status">Die Rangliste wird geladen …</p>
          : page === null ? <>
            <p role="alert">Die Rangliste ist gerade nicht erreichbar.</p>
            <Button type="button" variant="outline" onClick={() => show(offset)}><RotateCcw />Erneut versuchen</Button>
          </> : page.entries.length ? <Standings {...page} />
          : <p role="status">{offset ? "Auf dieser Seite gibt es keine weiteren Einträge." : "Hier erscheinen die ersten Catan-Siege aus freigegebenen Profilen."}</p>}
      </div>
    </GameDialog>}
  </>;
}
