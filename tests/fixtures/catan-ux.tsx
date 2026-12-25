import { acceptMap } from "../catan-helpers.mjs";
// Local browser QA only. This file is not an application route or part of a deployment.
import { useState } from "react";
import { createRoot } from "react-dom/client";
import { CatanDiceOverlay } from "../../components/catan/dice";
import { CatanGameUI } from "../../components/catan/game-ui";
import { CatanPhotoProvider } from "../../components/catan/player-photos";
import { useLocalCheatTimer } from "../../components/catan/use-local-cheat-timer";
import { catanRequiredActors, catanSubstituteAction } from "../../lib/catan-substitute";
import { ambientRandom } from "../../lib/catan-ambient";
import { RESOURCES, applyCatanAction, catchCatanCheat, catanView, createCatanGame, legalRoads, legalSettlements, type CatanAction } from "../../lib/catan";
import { CATAN_MAP_THEME_LABELS, DEFAULT_CATAN_MAP_THEME, isCatanMapTheme, type CatanMapTheme } from "../../lib/catan-map-theme";
import { isCatanTimeOfDay, withServerOffset } from "../../lib/catan-time-of-day";

const seats = ["Anna", "Benjamin Alexander", "Clara", "Dominik Maximilian"].map((name, i) => ({ id: `qa-${i}`, name }));
const query = new URLSearchParams(window.location.search);
// Seed a fresh QA client without overwriting later choices on reload or scenario changes.
if (query.get("initialView") === "map" && !localStorage.getItem("catan-island-view")) {
  localStorage.setItem("catan-island-view", "map");
}
const lobbyTime = query.get("defaultTimeOfDay");
const { serverOffsetMs } = withServerOffset({ serverNow: Date.parse(query.get("serverNow") ?? "") });
// Exercise the expanded layout without native fullscreen changing the QA viewport.
Object.defineProperty(document, "fullscreenEnabled", { value: false });
function fixture(name: string) {
  if (name.startsWith("statistics-")) {
    const large = name === "statistics-8";
    const names = [...seats, ...["Elisabeth", "Fritz", "Gabriele", "Henrik"].map((name, i) => ({ id: "qa-" + (i + 4), name }))];
    let seed = large ? 79 : 75;
    const random = (size: number) => {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      return Math.floor(seed / 4294967296 * size);
    };
    let game = createCatanGame(large ? names : seats, 12, random, seats[1].id, large ? "7-8" : "3-4");
    let now = 0, swaps = 0;
    for (let i = 0; !game.winner && i < 1500; i++) {
      if (game.turn === 13 && game.phase === "roll" && (name === "statistics-live" || name === "statistics-legacy")) {
        if (name === "statistics-legacy") delete game.statistics!.history;
        return { game, viewer: game.players[3].id };
      }
      const [actor] = catanRequiredActors(game);
      // Include direct trades, which the substitute never initiates.
      if (game.phase === "main" && swaps < 3) {
        const partner = game.players[(game.currentPlayer + 1) % game.players.length];
        const give = RESOURCES.find(r => game.players[game.currentPlayer].resources[r]);
        const receive = RESOURCES.find(r => r !== give && partner.resources[r]);
        if (give && receive) {
          game = applyCatanAction(game, actor, { type: "offer_trade", toId: partner.id, give: { [give]: 1 }, receive: { [receive]: 1 } }, random, now);
          game = applyCatanAction(game, partner.id, { type: "accept_trade", offerId: game.trade!.id }, random, now);
          swaps++;
        }
      }
      const action = catanSubstituteAction(game, actor, "bot")!;
      now += 4500 + i % 8 * 2000;
      game = applyCatanAction(game, actor, action, random, now);
    }
    if (!game.winner) throw new Error("Die Testpartie ist nicht beendet.");
    return { game, viewer: game.winner };
  }
  const island = query.get("islandTier");
  const seed = name === "rich" && query.get("mapSeed");
  const random = seed ? ambientRandom(seed) : () => 0;
  let game = createCatanGame(seats, 12, max => Math.floor(random() * max), seats[0].id, "3-4", undefined, island === "7-8" || island === "5-6" ? island : "3-4");
  if (seed) game.id = seed;
  if (name.startsWith("map-")) {
    const mapId = game.mapVote!.id;
    if (name === "map-waiting") game = applyCatanAction(game, seats[0].id, { type: "map_vote", mapId, accept: true });
    if (name.startsWith("map-tie")) for (let i = 0; i < seats.length; i++) game = applyCatanAction(game, seats[i].id, { type: "map_vote", mapId, accept: i < 2 });
    return { game, viewer: name === "map-tie-guest" ? seats[1].id : seats[0].id };
  }
  game = acceptMap(game, applyCatanAction);
  if (["setup", "setup-road"].includes(name)) {
    const viewer = game.players[0].id;
    if (name === "setup-road") game = applyCatanAction(game, viewer, { type: "build", building: "settlement", position: legalSettlements(game, viewer, true)[0] }, () => 0);
    return { game, viewer };
  }
  while (game.phase.startsWith("setup")) {
    const id = game.players[game.currentPlayer].id; const road = game.phase === "setup_road";
    const choices = road ? legalRoads(game, id, game.setupVertex) : legalSettlements(game, id, true);
    game = applyCatanAction(game, id, { type: "build", building: road ? "road" : "settlement", position: choices[Math.floor(random() * choices.length)] }, () => 0);
  }
  game.turn = 3;
  const mixed = { wood: 1, brick: 1, wool: 0, grain: 1, ore: 2 };
  for (const p of game.players) for (const r of RESOURCES) {
    game.bank[r] += p.resources[r];
    p.resources[r] = name === "poor" ? 0 : p.id !== game.players[0].id ? 1 : name === "build-mixed" ? mixed[r] : 5;
    game.bank[r] -= p.resources[r];
  }
  game.phase = name === "roll" ? "roll" : "main"; game.dice = name === "roll" ? null : [3, 3];
  let viewer = game.players[0].id;
  if (name === "island-designs") {
    game.id = query.get("designGame") ?? game.id;
    const { board } = game;
    const ring = board.hexes.find(hex => hex.q === 0 && hex.r === 0)!.vertices;
    for (const v of board.vertices) { v.owner = null; v.building = null; }
    for (const edge of board.edges) edge.owner = ring.includes(edge.a) && ring.includes(edge.b) ? viewer : null;
    const port = board.edges[board.harbors[0].edge];
    for (const id of [ring[0], ring[3], port.a]) Object.assign(board.vertices[id], { owner: viewer, building: "city" });
    const settlement = legalSettlements(game, viewer, true)[0];
    Object.assign(board.vertices[settlement], { owner: viewer, building: "settlement" });
    game.longestRoad = viewer;
  }
  if (name === "build-settlement") {
    while (!legalSettlements(game, viewer).length) {
      const position = legalRoads(game, viewer)[0];
      if (position === undefined) throw new Error("Die Bauprüfung benötigt einen erreichbaren Siedlungsplatz.");
      const player = game.players[0];
      for (const resource of ["wood", "brick"] as const) if (!player.resources[resource]) { player.resources[resource]++; game.bank[resource]--; }
      game = applyCatanAction(game, viewer, { type: "build", building: "road", position });
    }
    for (const resource of RESOURCES) { game.bank[resource] += game.players[0].resources[resource] - 5; game.players[0].resources[resource] = 5; }
  }
  if (["cards", "empty-bank"].includes(name)) {
    for (const type of ["knight", "plenty", "monopoly", "road_building", "victory", ...Array(10).fill("knight")] as const) {
      game.players[0].development.push({ id: `card-${game.players[0].development.length}`, type, boughtOnTurn: 1 });
      const i = game.deck.indexOf(type); if (i >= 0) game.deck.splice(i, 1);
    }
    game.players[0].development.push({ id: "new-card", type: "knight", boughtOnTurn: game.turn });
  }
  if (name === "empty-bank") for (const r of RESOURCES) { game.players[1].resources[r] += game.bank[r]; game.bank[r] = 0; }
  if (name === "discard") { game.phase = "discard"; game.discards = { [viewer]: 12 }; game.dice = [3, 4]; }
  if (name === "robber") game.phase = "robber";
  if (name === "robber-after-seven") {
    for (const player of game.players) for (const resource of RESOURCES) {
      game.bank[resource] += player.resources[resource] - 1; player.resources[resource] = 1;
    }
    let face = 2;
    game = applyCatanAction({ ...game, phase: "roll" }, viewer, { type: "roll" }, () => face++);
  }
  if (name === "robber-after-knight") {
    game.phase = "roll";
    game.players[0].development.push({ id: "qa-knight", type: "knight", boughtOnTurn: 1 });
    game = applyCatanAction(game, viewer, { type: "play_development", cardId: "qa-knight" });
  }
  if (name === "steal") { game.phase = "steal"; game.victims = game.players.slice(1).map((p) => p.id); }
  if (name === "steal-single") { game.phase = "steal"; game.victims = [game.players[1].id]; }
  if (name === "free-roads") { game.phase = "free_roads"; game.freeRoads = 2; }
  if (["incoming", "outgoing"].includes(name)) {
    game = applyCatanAction(game, viewer, { type: "offer_trade", toId: game.players[1].id, give: { wood: 1, brick: 1 }, receive: { wool: 1, grain: 1, ore: 1 } });
    if (name === "incoming") viewer = game.players[1].id;
  }
  if (name === "waiting") viewer = game.players[1].id;
  if (name === "scoreboard") {
    game.longestRoad = game.players[1].id;
    game.largestArmy = game.players[2].id;
    game.players[0].development.push({ id: "own-victory", type: "victory", boughtOnTurn: 1 });
    game.players[1].development.push({ id: "opponent-victory", type: "victory", boughtOnTurn: 1 });
  }
  if (name === "finished") {
    game.phase = "finished"; game.winner = viewer; game.turn = 67;
    game.players[0].development.push(...Array.from({ length: 10 }, (_, i) => ({ id: `point-${i}`, type: "victory" as const, boughtOnTurn: 1 })));
    game.players.forEach((player, index) => {
      player.robberMoves = [2, 5, 1, 3][index];
      player.timesRobbed = [3, 0, 4, 1][index];
    });
  }
  if (name === "history") game.log.push(...Array.from({ length: 60 }, (_, i) => ({ id: ++game.sequence, text: `${i + 1}. Benjamin Alexander und Dominik Maximilian handeln miteinander. Anschließend wird eine neue Straße gebaut.` })));
  return { game, viewer };
}

function Preview() {
  const [scenario, setScenario] = useState(query.has("designGame") ? "island-designs" : "rich");
  const [state, setState] = useState(() => fixture(scenario));
  const [error, setError] = useState("");
  const [largeText, setLargeText] = useState(false);
  const [rejectAction, setRejectAction] = useState(false);
  const [busy, setBusy] = useState(false);
  const [local, setLocal] = useState(false);
  const [offline, setOffline] = useState(false);
  const [returned, setReturned] = useState(false);
  const [abortVote, setAbortVote] = useState(false);
  const [deadline] = useState(() => Date.now() + 180000);
  const [hideCount, setHideCount] = useState(0);
  const [defaultMapTheme, setDefaultMapTheme] = useState<CatanMapTheme | undefined>(() => {
    const theme = query.get("defaultMapTheme");
    return isCatanMapTheme(theme) ? theme : undefined;
  });
  useLocalCheatTimer(state.game, (game) => setState({ ...state, game }));
  const view = catanView(state.game, state.viewer);
  // Deliberately mix single and double digits without changing game-engine state.
  if (scenario === "overview-stats") view.players.forEach((player, index) => {
    player.resourceCount = [25, 5, 14, 9][index];
    player.knights = [10, 3, 12, 1][index];
    player.roadLength = [12, 3, 10, 1][index];
  });
  const online = scenario === "overview-stats" ? {
    onlineIds: returned ? ["qa-0", "qa-1", "qa-3"] : ["qa-0", "qa-3"], botIds: returned ? [] : ["qa-1"],
    actors: ["qa-0"], turnSeconds: 180, deadline, substitute: true, readyIds: [],
    abortVotes: abortVote ? [state.viewer] : [], abortNeeded: 3,
  } : undefined;
  async function send(action: CatanAction) {
    if (rejectAction) { setError("Prüfung: Die Aktion wurde abgelehnt. Deine Auswahl bleibt erhalten."); return false; }
    try {
      const game = local && action.type === "catch_cheat"
        ? catchCatanCheat(state.game, action.attemptId, null)
        : applyCatanAction(state.game, state.viewer, action, () => 2);
      setState({ ...state, game }); setError(""); return true;
    }
    catch (e) { setError((e as Error).message); return false; }
  }
  return <><style>{`html { font-size:${largeText ? 32 : 16}px; } .qa-controls { max-height:calc(100dvh - 8px); overflow-y:auto; }`}</style><details className="qa-controls"><summary>QA</summary>
    <label>Prüfsituation<select value={scenario} onChange={(e) => { setScenario(e.target.value); setState(fixture(e.target.value)); setError(""); }}>{["map-vote", "map-waiting", "map-tie", "map-tie-guest", "rich", "island-designs", "overview-stats", "scoreboard", "poor", "build-mixed", "build-settlement", "setup", "setup-road", "roll", "discard", "robber", "robber-after-seven", "robber-after-knight", "steal", "steal-single", "free-roads", "cards", "empty-bank", "incoming", "outgoing", "waiting", "finished", "statistics-live", "statistics-legacy", "statistics-4", "statistics-8", "history"].map((name) => <option key={name}>{name}</option>)}</select></label>
    <label>Perspektive<select value={state.viewer} onChange={(e) => { setState({ ...state, viewer: e.target.value }); setError(""); }}>{state.game.players.map((player) => <option key={player.id} value={player.id}>{player.name}</option>)}</select></label>
    <label>Kartendesign der Lobby<select aria-label="Kartendesign der Lobby" value={defaultMapTheme ?? DEFAULT_CATAN_MAP_THEME} onChange={(event) => {
      const theme = event.target.value;
      if (isCatanMapTheme(theme)) setDefaultMapTheme(theme);
    }}>{Object.entries(CATAN_MAP_THEME_LABELS).map(([theme, label]) => <option key={theme} value={theme}>{label}</option>)}</select></label>
    <label><input type="checkbox" checked={largeText} onChange={(e) => setLargeText(e.target.checked)} />Text 200%</label>
    <label><input type="checkbox" checked={rejectAction} onChange={(e) => setRejectAction(e.target.checked)} />Aktion ablehnen</label>
    <label><input type="checkbox" checked={busy} onChange={(e) => setBusy(e.target.checked)} />Aktion blockieren</label>
    <label><input type="checkbox" checked={local} onChange={(e) => setLocal(e.target.checked)} />Lokales Spiel</label>
    <label><input type="checkbox" checked={offline} onChange={(e) => setOffline(e.target.checked)} />Verbindung unterbrochen</label>
    {online && <label><input type="checkbox" checked={returned} onChange={(e) => setReturned(e.target.checked)} />Spieler zurück</label>}
    {scenario === "statistics-live" && state.game.phase === "roll" && <button type="button" onClick={() => {
      const { game } = state;
      const actor = game.players[game.currentPlayer].id;
      const now = game.turnStartedAt ?? 0;
      const rolled = applyCatanAction(game, actor, { type: "roll" }, () => 0, now + 2000);
      setState({ ...state, game: applyCatanAction(rolled, actor, { type: "end_turn" }, () => 0, now + 12000) });
    }}>Zug simulieren</button>}
    {["island-designs", "statistics-live"].includes(scenario) && <button type="button" onClick={event => {
      event.currentTarget.closest("details")!.open = false;
      setState(current => ({
        ...current, game: { ...current.game, phase: "finished", winner: current.viewer, sequence: current.game.sequence + 1 },
      }));
    }}>Sieg auslösen</button>}
    <output aria-label="Verdeckte Handkarten">{hideCount}</output>
    <button type="button" onClick={() => setState((current) => ({ ...current, game: { ...current.game, victims: current.game.victims.slice(1) } }))}>Erste Opferauswahl entfernen</button>
    <button type="button" onClick={() => setState((current) => {
      const next = structuredClone(current.game); const player = next.players.find((entry) => entry.id === current.viewer)!;
      for (const resource of RESOURCES) { next.bank[resource] += player.resources[resource]; player.resources[resource] = 0; }
      return { ...current, game: next };
    })}>Bestand leeren</button>
    <button type="button" onClick={() => {
      let face = 2;
      setState({ ...state, game: applyCatanAction({ ...state.game, phase: "roll" }, state.game.players[state.game.currentPlayer].id, { type: "roll" }, () => face++) });
    }}>7 auslösen</button>
    </details>
    <div className="catan-theme"><main className="catan-shell catan-shell-wide catan-shell-play">{error && <div className="catan-notice" role="alert">{error}</div>}<CatanGameUI key={`${scenario}:${state.game.id}:${state.viewer}`} game={view} send={send} busy={busy} local={local} offline={offline}
      online={online} onAbortVote={async vote => { if (rejectAction) return false; setAbortVote(vote); return true; }}
      defaultMapTheme={defaultMapTheme} defaultTimeOfDay={isCatanTimeOfDay(lobbyTime) ? lobbyTime : undefined} serverOffsetMs={serverOffsetMs} onHide={() => setHideCount((count) => count + 1)} afterNotificationSequence={0} onRematch={() => setState(fixture("setup"))} />{query.has("diceOverlay") && <CatanDiceOverlay game={state.game} defaultMapTheme={defaultMapTheme} />}</main></div>
  </>;
}
createRoot(document.getElementById("root")!).render(query.has("playerPhotos")
  ? <CatanPhotoProvider access={{ lobbyId: "PHOTOS", spectate: "preview" }} players={seats}><Preview /></CatanPhotoProvider>
  : <Preview />);
