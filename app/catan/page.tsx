"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { ArrowLeft, ChevronDown, Eye, Flag, LockKeyhole, LogOut, Plus, RotateCcw, Users, X } from "lucide-react";
import { ConfirmDialog, GameBackLink, GameDialog, GameModes, LobbyInviteDialog, LobbyLeaveButton, LobbyToolbar, ResumeSessionDialog, type ResumeLobbyInfo } from "@/components/game-entry";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { CatanGameUI, CatanRules, TargetPoints } from "@/components/catan/game-ui";
import { CatanDiceOverlay } from "@/components/catan/dice";
import { AccountSeats, OnlineRules, ReadyButton } from "@/components/catan/online-lobby";
import { CatanPhotoProvider, PlayerPhoto } from "@/components/catan/player-photos";
import { LobbyPlayerColors } from "@/components/catan/lobby-player-colors";
import { CatanPatchNotes } from "@/components/catan/patch-notes";
import { useBuildHandoff } from "@/components/catan/use-build-handoff";
import { useLocalCheatTimer } from "@/components/catan/use-local-cheat-timer";
import { useLocalGameVibration } from "@/components/catan/interactions";
import { CatanLeaderboard } from "@/components/catan/leaderboard";
import { useGamesonAccount } from "@/components/gameson-account";
import { CHEAT_WINDOW_MS, DEFAULT_TARGET_POINTS, PLAYER_COLORS, applyCatanAction, catchCatanCheat, catanView, createCatanGame, isCatanPlayerColor, localActorId, type CatanAction, type CatanGame } from "@/lib/catan";
import { buildHandoffViewer } from "@/lib/catan-build-handoff";
import { restoreLocalSeen } from "@/lib/catan-notifications";
import { CATAN_MENU_PATH } from "@/lib/catan-ux";
import { CATAN_DEFAULT_PLAYER_TIER, CATAN_MAX_PLAYERS, CATAN_PLAYER_MODES, CATAN_PLAYER_TIERS, isCatanPlayerMode, type CatanPlayerTier } from "@/lib/catan-player-count";
import { describeLobby, parseGameSession, resolveOnlineGameStartup, type GameSession } from "@/lib/game-session";
import { startCatanLive, type CatanLiveConnection } from "@/lib/catan-live-client";
import { createCatanReactions, type CatanReactions } from "@/lib/catan-reactions";
import type { CatanListedRound, CatanLobbyOverview, CatanLobbyState } from "@/lib/catan-live";
import { CATAN_MAP_THEMES, CATAN_MAP_THEME_LABELS, DEFAULT_CATAN_MAP_THEME, isCatanMapTheme } from "@/lib/catan-map-theme";
import { CATAN_TIMES_OF_DAY, CATAN_TIME_OF_DAY_HELP, CATAN_TIME_OF_DAY_LABELS, DEFAULT_CATAN_TIME_OF_DAY, isCatanTimeOfDay, withServerOffset } from "@/lib/catan-time-of-day";
import { CatanMapVoteError, submitCatanMapVote } from "@/lib/catan-map-vote-client";

const SESSION_KEY = "gameson-catan-session-v1";
const LOCAL_KEY = "gameson-catan-local-v1";
const PREFERRED_COLOR_KEY = "gameson-catan-preferred-color-v1";
type LobbyState = CatanLobbyState;
type ResponseData = { session?: GameSession; state?: LobbyState; left?: boolean; error?: string };
type EntryMode = "home" | "create" | "join" | "local";
type NearbyLobby = { id: string; name: string; player_count: number; capacity: number };
type LobbyListing = { lobbies: NearbyLobby[]; rounds: CatanListedRound[] };
const { min: classicMinimum, max: classicCapacity } = CATAN_PLAYER_TIERS[CATAN_DEFAULT_PLAYER_TIER];
const onlinePlayerLabel = `${classicMinimum}–${CATAN_MAX_PLAYERS} Personen online`;
const lobbyCodePattern = /^[A-Z0-9]{6}$/i;

function accountReturnPath(session: GameSession | null, overview: string | null, mode: EntryMode, code: string, menu: boolean) {
  // Only an invitation uses join=1. A seated player resumes with the locally stored session.
  if (session) return `/catan?lobby=${session.lobbyId}`;
  if (overview && lobbyCodePattern.test(overview)) return `/catan?lobby=${overview}&overview=1`;
  if (mode === "join") {
    const id = code.trim().toUpperCase();
    return lobbyCodePattern.test(id) ? `/catan?lobby=${id}&join=1` : "/catan?join=1";
  }
  if (mode === "create") return "/catan?create=1";
  return menu ? CATAN_MENU_PATH : "/catan";
}

function readPreferredColor(): number | undefined {
  try {
    const color: unknown = JSON.parse(localStorage.getItem(PREFERRED_COLOR_KEY) ?? "null");
    return isCatanPlayerColor(color) ? color : undefined;
  } catch {
    return undefined;
  }
}

// Import a wish from a session created before this browser started remembering colors.
function importExistingWish(state: LobbyState) {
  const color = state.members.find((member) => member.id === state.me.id)?.preferredColor;
  if (!isCatanPlayerColor(color)) return;
  try {
    if (localStorage.getItem(PREFERRED_COLOR_KEY) === null) localStorage.setItem(PREFERRED_COLOR_KEY, JSON.stringify(color));
  } catch { /* The lobby still holds the wish if browser storage is unavailable. */ }
}

const spectatorPath = (lobby: string, game: string) => `/catan/spectate?${new URLSearchParams({ lobby, game })}`;
function tierLabel(tier: CatanPlayerTier) {
  const { min, max } = CATAN_PLAYER_TIERS[tier];
  return `${min}–${max} Personen`;
}
const islandLabels: Record<CatanPlayerTier, string> = { "3-4": "Kleine Insel", "5-6": "Mittlere Insel", "7-8": "Große Insel" };
class ApiError extends Error { status: number; constructor(message: string, status: number) { super(message); this.status = status; } }
async function request<T>(url: string, options?: RequestInit): Promise<T> {
  const response = await fetch(url, { cache: "no-store", signal: AbortSignal.timeout(15000), ...options, headers: { "Content-Type": "application/json", ...options?.headers } });
  const data = await response.json() as T & { error?: string };
  if (!response.ok) throw new ApiError(data.error || "Die Anfrage konnte nicht abgeschlossen werden.", response.status);
  return data;
}
function loadLocal(): { game: CatanGame; seen: Record<string, number> } | null {
  const raw = localStorage.getItem(LOCAL_KEY); if (!raw) return null;
  const { localReceipts = [], localSeen, ...value } = JSON.parse(raw) as CatanGame & { localSeen?: Record<string, number>; localReceipts?: { playerId: string; afterSequence: number }[] };
  if (value.version !== 1 || !Array.isArray(value.players) || value.players.length < classicMinimum || value.players.length > classicCapacity || value.board?.hexes?.length !== 19 || !value.players[value.currentPlayer]) throw new Error("Die gespeicherte Partie kann nicht gelesen werden. Du kannst eine neue lokale Partie starten.");
  return { game: value, seen: restoreLocalSeen(value, localSeen, localReceipts) };
}

function openCatanRound(path: string) {
  const { history, location } = window;
  if (history.state?.catanRound && `${location.pathname}${location.search}` === path) return;
  // Keep the Catan menu in the browser history when entering a round.
  history.replaceState({ catanRound: true }, "", CATAN_MENU_PATH);
  history.pushState({ catanRound: true }, "", path);
}

function loadOverview(code: string) {
  return request<CatanLobbyOverview>(`/api/catan?overview=1&lobby=${encodeURIComponent(code)}`);
}

function useLobbyOverview(code: string) {
  const [result, setResult] = useState<{ code: string; overview?: CatanLobbyOverview; error?: string }>();
  // Discovery can take over temporarily. Never reuse an earlier link when the code lookup resumes.
  if (result && result.code !== code) setResult(undefined);

  useEffect(() => {
    if (!lobbyCodePattern.test(code)) return;
    let active = true;
    let timer: number;
    async function load() {
      try {
        const overview = await loadOverview(code);
        if (!active) return;
        setResult({ code, overview });
      } catch (failure) {
        if (!active) return;
        const missing = failure instanceof ApiError && [400, 404].includes(failure.status);
        const error = failure instanceof ApiError ? failure.message : "Die Lobbyübersicht ist gerade nicht erreichbar. Die Verbindung wird erneut versucht.";
        setResult((previous) => {
          const overview = !missing && previous?.code === code ? previous.overview : undefined;
          return { code, error, overview: overview && { ...overview, members: [], rounds: [] } };
        });
        if (missing) return;
      }
      timer = window.setTimeout(load, 10000);
    }
    void load();
    return () => { active = false; window.clearTimeout(timer); };
  }, [code]);
  return result?.code === code ? result : undefined;
}

function RoundList({ rounds, selected }: { rounds: CatanListedRound[]; selected?: string }) {
  return <ul className="catan-round-list">
    {rounds.map((round) => <li key={round.id}>
      <a href={spectatorPath(round.lobbyId, round.id)} className={round.id === selected ? "is-selected" : undefined}>
        <span><strong>{round.name}</strong><small>{describeLobby(round.playerCount, round.phase === "map_vote" ? "Kartenabstimmung" : round.turn === 0 ? "Gründungsphase" : `Zug ${round.turn}`)}</small></span>
        <span className="catan-round-watch"><Eye aria-hidden="true" />Zuschauen</span>
      </a>
    </li>)}
  </ul>;
}

function LobbyOverview({ code }: { code: string }) {
  const { overview, error } = useLobbyOverview(code) ?? {};
  const message = lobbyCodePattern.test(code) ? error : "Gib einen Lobbycode mit sechs Zeichen ein.";
  return <>
    <Button asChild variant="ghost"><a href="/catan?join=1"><ArrowLeft aria-hidden="true" />Lobbycode ändern</a></Button>
    <section className="catan-lobby-heading">
      {overview && <span className="catan-kicker">Lobbyübersicht</span>}
      <h1>{overview?.lobby.name ?? "Lobbyübersicht"}</h1>
    </section>
    {message && <div className="catan-notice" role="alert"><p>{message}</p></div>}
    {!overview && !message && <p role="status">Lobbyübersicht wird geladen …</p>}
    {overview && <>
      <section className="catan-panel catan-rounds" aria-labelledby="catan-running-rounds">
        <div className="catan-section-heading"><h2 id="catan-running-rounds"><Flag aria-hidden="true" />Laufende Runden</h2></div>
        {overview.rounds.length ? <RoundList rounds={overview.rounds.map((round) => ({ ...round, lobbyId: overview.lobby.id, name: "Catan-Partie" }))} /> : <p>Gerade ist keine Runde zum Zuschauen freigegeben.</p>}
        {overview.joinable && <Button asChild className="catan-primary"><a href={`/catan?lobby=${encodeURIComponent(overview.lobby.id)}&join=1`}>Lobby beitreten</a></Button>}
      </section>
      {overview.members.length > 0 && <section className="catan-panel" aria-labelledby="catan-overview-members">
        <div className="catan-section-heading"><h2 id="catan-overview-members"><Users aria-hidden="true" />Mitspielende</h2><span>{overview.members.length} von {overview.lobby.capacity} Plätzen</span></div>
        <CatanPhotoProvider access={{ lobbyId: overview.lobby.id, overview: true }} players={overview.members}>
          <ul className="catan-lobby-players">
            {overview.members.map(({ id, name }) => <li key={id}>
              <span aria-hidden="true"><PlayerPhoto playerId={id} fallback={Array.from(name)[0]?.toLocaleUpperCase("de")} /></span>
              <div>{name}</div>
            </li>)}
          </ul>
        </CatanPhotoProvider>
      </section>}
    </>}
  </>;
}

function PlayerNameField({ required = true, placeholder, profileName }: { required?: boolean; placeholder: string; profileName?: string }) {
  // An explicit round name (including a cleared field) takes precedence over profile changes.
  const [name, setName] = useState<string>();

  return <label className="catan-field" htmlFor="catan-player-name">
    <span>Dein Name</span>
    <Input id="catan-player-name" name="playerName" required={required} maxLength={24} autoComplete="nickname"
      value={name ?? profileName ?? ""} onChange={(event) => setName(event.target.value)} placeholder={placeholder} />
  </label>;
}

function LobbyJoin({ code, busy, profileName, onCodeChange, onJoin }: {
  code: string; busy: boolean; profileName?: string; onCodeChange: (code: string) => void; onJoin: (name: string) => void;
}) {
  const [listing, setListing] = useState<LobbyListing>();
  const [listingOffline, setListingOffline] = useState(false);

  useEffect(() => {
    let active = true;
    let loading = false;
    const load = async () => {
      if (loading || document.hidden) return;
      loading = true;
      try {
        const next = await request<LobbyListing>("/api/catan?nearby=1");
        if (active) { setListing(next); setListingOffline(false); }
      } catch {
        if (active) setListingOffline(true);
      } finally { loading = false; }
    };
    load(); const timer = setInterval(load, 10000);
    document.addEventListener("visibilitychange", load);
    return () => { active = false; clearInterval(timer); document.removeEventListener("visibilitychange", load); };
  }, []);
  const nearby = listing?.lobbies ?? [];
  const rounds = listingOffline ? [] : listing?.rounds ?? [];
  const normalizedCode = code.trim().toUpperCase();
  const selectedLobby = nearby.find((item) => item.id === normalizedCode);
  const listedRound = rounds.find((round) => round.lobbyId === normalizedCode);
  // Only rounds explicitly shared by the host can be watched via an invitation.
  const lookup = useLobbyOverview(!listedRound && !selectedLobby ? normalizedCode : "");
  const overview = lookup?.overview;
  const selectedRound = listedRound ?? (overview?.rounds[0] && { ...overview.rounds[0], lobbyId: overview.lobby.id, name: overview.lobby.name });
  const visibleRounds = selectedRound ? [selectedRound, ...rounds.filter((round) => round.lobbyId !== selectedRound.lobbyId)] : rounds;
  const showPlayerFields = Boolean(normalizedCode && !selectedRound && overview?.joinable !== false);
  const joinHint = selectedRound ? "Die Runde läuft. Du kannst direkt zuschauen."
    : overview?.joinable === false ? lookup?.error ?? "In dieser Lobby kannst du gerade weder mitspielen noch zuschauen."
    : "Bei freigegebenen Runden kannst du ohne Namen zuschauen.";

  return <>
    <form onSubmit={(event) => {
      event.preventDefault();
      if (selectedRound) window.location.assign(spectatorPath(selectedRound.lobbyId, selectedRound.id));
      else if (showPlayerFields) onJoin(String(new FormData(event.currentTarget).get("playerName") ?? ""));
    }}>
      {selectedLobby ? <div className="selected-lobby">
        <span><small>Ausgewählte Lobby</small><strong>{selectedLobby.name}</strong></span>
        <Button type="button" variant="outline" disabled={busy} onClick={() => onCodeChange("")}>Ändern</Button>
      </div> : <>
        <label className="catan-field" htmlFor="catan-join-code">
          <span>Lobbycode oder Gruppenname</span>
          <Input id="catan-join-code" required readOnly={busy} maxLength={40} autoComplete="off" value={code} onChange={(e) => onCodeChange(e.target.value)} placeholder="Code oder Gruppenname" aria-describedby="catan-join-help" />
        </label>
        <p id="catan-join-help" className="catan-muted" role="status">{joinHint}</p>
      </>}
      {showPlayerFields && <>
        <PlayerNameField profileName={profileName} required={Boolean(selectedLobby || overview) || !lobbyCodePattern.test(normalizedCode)} placeholder="Nur zum Mitspielen" />
        <p className="catan-muted">Wähle einen Spitznamen. Wenn die Spielleitung Zuschauen erlaubt, ist dein Rundenname für Zuschauer sichtbar.</p>
        <Button type="submit" className="catan-primary" disabled={busy}>{busy ? "Verbindung wird hergestellt …" : "Beitreten"}</Button>
      </>}
    </form>
    {!normalizedCode && nearby.length > 0 && <section className="nearby-section" aria-label="Öffentliche Lobbys">
      <div className="section-heading"><strong>Öffentliche Lobbys</strong><span>weltweit</span></div>
      <div className="nearby-list">{nearby.map((item) => <button type="button" key={item.id} onClick={() => onCodeChange(item.id)}>
        <span className="nearby-pulse" /><span><strong>{item.name}</strong><small>{item.player_count} von {item.capacity} Personen</small></span><b>→</b>
      </button>)}</div>
    </section>}
    <section className="catan-join-rounds" aria-labelledby="catan-running-rounds">
      <h3 id="catan-running-rounds"><Eye aria-hidden="true" />Laufende Runden</h3>
      {listingOffline && <p className="catan-muted" role="status">Die Liste konnte nicht aktualisiert werden. Wir versuchen es erneut.</p>}
      {visibleRounds.length ? <RoundList rounds={visibleRounds} selected={selectedRound?.id} /> : !listingOffline && <p className="catan-muted" role="status">{listing ? "Gerade läuft keine öffentliche Runde." : "Runden werden geladen …"}</p>}
    </section>
  </>;
}

export default function CatanPage() {
  const [historyEntry, setHistoryEntry] = useState(0);
  useEffect(() => {
    const restoreEntry = (event: PopStateEvent) => {
      if (window.location.pathname === "/catan" && event.state?.catanRound) setHistoryEntry((entry) => entry + 1);
    };
    window.addEventListener("popstate", restoreEntry);
    return () => window.removeEventListener("popstate", restoreEntry);
  }, []);
  return <CatanEntry key={historyEntry} />;
}

function CatanEntry() {
  const [mode, setMode] = useState<EntryMode>("home"); const [ready, setReady] = useState(false);
  const [overviewCode, setOverviewCode] = useState<string | null>(null);
  const [session, setSession] = useState<GameSession | null>(null); const [state, setState] = useState<(LobbyState & { serverOffsetMs?: number }) | null>(null);
  const [localGame, setLocalGame] = useState<CatanGame | null>(null); const [localSaved, setLocalSaved] = useState(false); const [unlocked, setUnlocked] = useState<string | null>(null);
  const [localSeen, setLocalSeen] = useState<Record<string, number>>({});
  const [notice, setNotice] = useState(""); const [busy, setBusy] = useState(false); const [connected, setConnected] = useState(true);
  const [groupName, setGroupName] = useState(""); const [code, setCode] = useState("");
  const [names, setNames] = useState(() => Array<string>(classicMinimum).fill("")); const [target, setTarget] = useState(DEFAULT_TARGET_POINTS);
  const [confirmNew, setConfirmNew] = useState(false);
  const [inviteOpen, setInviteOpen] = useState(false); const [settingsOpen, setSettingsOpen] = useState(false); const [leaveOpen, setLeaveOpen] = useState(false);
  const [storedSession, setStoredSession] = useState<GameSession | null>(null); const [storedLobby, setStoredLobby] = useState<ResumeLobbyInfo | null | undefined>(undefined);
  const [returningToMenu, setReturningToMenu] = useState(false);
  const [animationBaseline, setAnimationBaseline] = useState(0);
  const unsavedColor = useRef<number | null | undefined>(undefined);
  const stateRef = useRef<LobbyState | null>(null); const locked = useRef(false);
  const liveRef = useRef<{ session: GameSession; connection: CatanLiveConnection } | null>(null);
  const [reactions, setReactions] = useState<CatanReactions>();
  const pendingLeave = useRef<{ session: GameSession; completed: boolean } | null>(null);
  const completeOnlineLeave = useCallback(() => {
    setSession(null); setState(null); stateRef.current = null;
    try { localStorage.removeItem(SESSION_KEY); } catch { /* The in-memory session is still cleared. */ }
    setNotice(""); setMode("home"); window.history.replaceState({}, "", "/catan");
  }, []);
  const releaseBuildHandoff = useCallback(() => { locked.current = false; setBusy(false); setUnlocked(null); }, []);
  const buildHandoff = useBuildHandoff(releaseBuildHandoff);
  const store = (key: string, value: string | null) => { try { if (value === null) localStorage.removeItem(key); else localStorage.setItem(key, value); } catch { setNotice("Der Browser kann den Spielstand nicht speichern. Halte diese Seite geöffnet, bis die Partie beendet ist."); } };
  const saveLocalGame = (next: CatanGame) => {
    store(LOCAL_KEY, JSON.stringify({ ...next, localSeen }));
    setLocalGame(next);
  };
  useLocalCheatTimer(localGame, saveLocalGame);
  useLocalGameVibration(localGame);
  const acceptState = useCallback((next: LobbyState, baseline = false) => {
    setConnected(true);
    const previous = stateRef.current;
    if (previous?.lobby.id === next.lobby.id && previous.lobby.revision >= next.lobby.revision) {
      // A heartbeat carries presence only. Keep the board, camera and animations intact.
      if (previous.lobby.revision === next.lobby.revision && next.online && next.serverNow > previous.serverNow) {
        const updated = { ...previous, serverNow: next.serverNow, online: next.online };
        stateRef.current = updated;
        setState(withServerOffset(updated));
      }
      return;
    }
    if (!previous) importExistingWish(next);
    if (previous?.game && previous.game.phase !== "finished" && !next.game) {
      setNotice("Die Mehrheit hat die Partie ohne Wertung beendet. Ihr seid wieder in der Lobby.");
    }
    if (next.game && next.me.id !== next.lobby.hostPlayerId &&
        (Boolean(previous?.lobby.spectatorsAllowed) !== next.lobby.spectatorsAllowed ||
          (next.lobby.spectatorsAllowed && previous?.lobby.discoverable !== next.lobby.discoverable))) {
      const audience = next.lobby.discoverable ? "weltweit" : "mit Code oder Link";
      setNotice(next.lobby.spectatorsAllowed
        ? `Die Spielleitung erlaubt Zuschauen. Andere können ${audience} eure Rundennamen, freigegebene Profilfotos und Spielzüge sehen.`
        : "Die Spielleitung hat das Zuschauen ausgeschaltet.");
    }
    if (baseline) setAnimationBaseline((value) => value + 1);
    stateRef.current = next; setState(withServerOffset(next));
  }, []);
  useEffect(() => {
    const frame = requestAnimationFrame(() => {
    const params = new URLSearchParams(window.location.search);
    if (params.get("overview") === "1") {
      setOverviewCode((params.get("lobby") ?? "").trim().toUpperCase());
      setReady(true);
      return;
    }
    try {
      const startup = resolveOnlineGameStartup(window.location.search, localStorage.getItem(SESSION_KEY));
      const creating = params.get("create") === "1";
      setReturningToMenu(params.get("menu") === "1" || creating);
      if (creating) setMode("create");
      setLocalSaved(Boolean(localStorage.getItem(LOCAL_KEY)));
      if (startup.kind === "resume") setSession(startup.session);
      if (startup.kind === "choose") setStoredSession(startup.session);
      if (startup.kind === "join") { setMode("join"); setCode(startup.lobbyId); }
      if (startup.kind === "local") { const saved = loadLocal(); if (saved) { setLocalGame(saved.game); setLocalSeen(saved.seen); } else setMode("local"); }
    } catch (error) { setNotice(error instanceof Error ? error.message : "Der letzte Spielstand konnte nicht geladen werden."); }
    setReady(true);
    });
    if ("serviceWorker" in navigator) void navigator.serviceWorker.register("/sw.js").catch(() => {});
    const hide = () => { if (document.hidden) setUnlocked(null); }; document.addEventListener("visibilitychange", hide);
    return () => { cancelAnimationFrame(frame); document.removeEventListener("visibilitychange", hide); };
  }, []);
  const refresh = useCallback(async (current: GameSession) => {
    if (liveRef.current?.session.lobbyId === current.lobbyId && liveRef.current.session.token === current.token) {
      await liveRef.current.connection.refresh();
      return;
    }
    const next = await request<LobbyState>(`/api/catan?lobby=${encodeURIComponent(current.lobbyId)}`, { headers: { Authorization: `Bearer ${current.token}` } });
    acceptState(next);
  }, [acceptState]);
  useEffect(() => {
    if (!session) return;
    const channel = createCatanReactions(
      (gameId, reaction) => live.sendReaction(gameId, reaction),
      (gameId, x, y) => live.sendMapPing(gameId, x, y),
    );
    const live = startCatanLive(session, {
      initialState: stateRef.current ?? undefined,
      onState: (next, { baseline }) => acceptState(next, baseline),
      onConnection: setConnected,
      onReaction: channel.receive,
      onMapPing: channel.receiveMapPing,
      onReactionReady: ready => setReactions(ready ? channel : undefined),
      onRevoked: (_status, message) => {
        if (pendingLeave.current?.session === session) {
          pendingLeave.current.completed = true;
          completeOnlineLeave();
          return;
        }
        setSession(null); setState(null); stateRef.current = null;
        try {
          if (parseGameSession(localStorage.getItem(SESSION_KEY))?.token === session.token) localStorage.removeItem(SESSION_KEY);
        } catch { /* The expired in-memory session is still cleared. */ }
        setNotice(message); setMode("join"); setCode(session.lobbyId);
      },
    });
    liveRef.current = { session, connection: live };
    return () => {
      live.dispose(); if (liveRef.current?.connection === live) liveRef.current = null;
      if (pendingLeave.current?.session === session && pendingLeave.current.completed) pendingLeave.current = null;
    };
  }, [session, acceptState, completeOnlineLeave]);
  // Recover a missed live update without relying on the phone and server clocks agreeing.
  const pendingAttempt = state?.game?.pendingCheat?.id;
  useEffect(() => {
    if (pendingAttempt === undefined) return;
    const timer = window.setTimeout(() => void liveRef.current?.connection.refresh(), CHEAT_WINDOW_MS + 500);
    return () => window.clearTimeout(timer);
  }, [pendingAttempt]);
  // Normally the live alarm pushes the next turn. Reconcile promptly if that push was missed.
  const deadline = state?.online?.deadline;
  const offset = state?.serverOffsetMs ?? 0;
  useEffect(() => {
    if (!deadline) return;
    const timer = window.setTimeout(() => void liveRef.current?.connection.refresh(), Math.max(500, deadline - Date.now() - offset + 500));
    return () => window.clearTimeout(timer);
  }, [deadline, offset]);
  // Describe the stored round while the player decides; an invalid session leaves only "new game" to choose.
  useEffect(() => {
    if (!storedSession || returningToMenu) return;
    let active = true;
    request<LobbyState>(`/api/catan?lobby=${encodeURIComponent(storedSession.lobbyId)}&peek=1`, { headers: { Authorization: `Bearer ${storedSession.token}` } })
      .then((next) => {
        if (!active) return;
        importExistingWish(next);
        setStoredLobby({ name: next.lobby.name, detail: describeLobby(next.members.length, next.game ? next.game.phase === "finished" ? "Partie beendet" : next.game.phase === "map_vote" ? "Kartenabstimmung läuft" : "Partie läuft" : "Lobby wartet auf den Start") });
      })
      .catch((error: unknown) => { if (active) setStoredLobby(error instanceof ApiError && [401, 404].includes(error.status) ? null : { detail: "Gerade keine Verbindung. Du kannst trotzdem entscheiden." }); });
    return () => { active = false; };
  }, [storedSession, returningToMenu]);
  async function enter(kind: "create" | "join" | "resume", playerName: string, lobbyId?: string) {
    if (locked.current) return; locked.current = true; setBusy(true); setNotice("");
    try {
      if (kind === "join" && !playerName.trim()) {
        // Enter can arrive before discovery or the code lookup has completed.
        const normalizedCode = code.trim().toUpperCase();
        const { rounds: [round], joinable } = await loadOverview(normalizedCode);
        if (round) window.location.assign(spectatorPath(normalizedCode, round.id));
        else if (joinable) setNotice("Hier läuft gerade keine Runde. Zum Mitspielen gib bitte deinen Namen ein.");
        return;
      }
      const preferredColor = unsavedColor.current === undefined ? readPreferredColor() : unsavedColor.current;
      const data = await request<ResponseData>("/api/catan", { method: "POST", body: JSON.stringify(kind === "resume" ? { action: kind, lobbyId } : { action: kind, playerName, name: groupName, code, targetPoints: target, preferredColor }) });
      if (data.session && data.state) { store(SESSION_KEY, JSON.stringify(data.session)); setStoredSession(null); acceptState(data.state); setSession(data.session); openCatanRound(`/catan?lobby=${data.session.lobbyId}`); }
    } catch (error) { setNotice(error instanceof ApiError ? error.message : "Keine Verbindung. Deine Eingaben bleiben erhalten; versuche es erneut."); }
    finally { locked.current = false; setBusy(false); }
  }
  async function post(action: string, extra: Record<string, unknown> = {}): Promise<boolean> {
    if (locked.current || !session || !stateRef.current) return false;
    locked.current = true; setBusy(true); setNotice("");
    const leaving = action === "leave" ? { session, completed: false } : null;
    const move = extra.move as CatanAction | undefined;
    if (leaving) pendingLeave.current = leaving;
    try {
      const submit = (revision: number) => request<ResponseData>("/api/catan", { method: "POST", headers: { Authorization: `Bearer ${session.token}` }, body: JSON.stringify({ action, lobbyId: session.lobbyId, revision, ...extra }) });
      const data = action === "move" && move?.type === "map_vote"
        ? await submitCatanMapVote(move, stateRef.current.game!.id, { readState: () => stateRef.current, submit, refresh: () => refresh(session), isConflict: (error) => error instanceof ApiError && error.status === 409 })
        : await submit(stateRef.current.lobby.revision);
      if (leaving?.completed) return true;
      if (!data) return true;
      if (data.state) acceptState(data.state);
      if (data.left) { if (leaving) leaving.completed = true; completeOnlineLeave(); }
      return true;
    } catch (error) {
      if (leaving?.completed) return true;
      const message = error instanceof ApiError || error instanceof CatanMapVoteError ? error.message : "Die Bestätigung fehlt. Der Spielstand wird neu geladen; prüfe deinen Zug, bevor du ihn erneut sendest.";
      if (move?.type !== "catch_cheat") setNotice(message);
      try { await refresh(session); } catch { if (!leaving?.completed) setConnected(false); }
      if (move?.type === "catch_cheat") {
        // Two players can tap the same hint. The first report already notified both of them.
        const game = stateRef.current?.game;
        if (game?.notifications?.some((entry) => entry.kind === "cheat_caught" && entry.actionId === move.attemptId)) return true;
        setNotice(game && game.pendingCheat?.id !== move.attemptId ? "Der Mogelversuch ist bereits vorbei." : message);
      }
      return leaving?.completed ?? false;
    } finally { if (pendingLeave.current === leaving && !leaving?.completed) pendingLeave.current = null; locked.current = false; setBusy(false); }
  }
  async function changePreferredColor(preferredColor: number | null) {
    if (!await post("color", { preferredColor })) return;
    try {
      // Remember an explicit "Kein Wunsch" too, so older sessions cannot restore a cleared color.
      localStorage.setItem(PREFERRED_COLOR_KEY, JSON.stringify(preferredColor));
      unsavedColor.current = undefined;
    } catch {
      unsavedColor.current = preferredColor;
      setNotice("Dein Browser kann die Wunschfarbe nur bis zum Neuladen der Seite behalten.");
    }
  }
  function startLocal() {
    try {
      const game = createCatanGame(names.map((name, i) => ({ id: `local-${i}`, name })), target);
      const seen = Object.fromEntries(game.players.map((p) => [p.id, 0]));
      store(LOCAL_KEY, JSON.stringify({ ...game, localSeen: seen })); setLocalGame(game); setLocalSeen(seen); setLocalSaved(true); setUnlocked(null); setNotice("");
      openCatanRound("/catan?local=1");
    } catch (error) { setNotice((error as Error).message); }
  }
  async function sendLocal(action: CatanAction) {
    if (!localGame || locked.current) return false;
    locked.current = true;
    let holding = false;
    try {
      const previousActor = localActorId(localGame);
      const next = action.type === "catch_cheat"
        ? catchCatanCheat(localGame, action.attemptId, null)
        : applyCatanAction(localGame, previousActor, action);
      saveLocalGame(next);
      if (localActorId(next) !== previousActor) {
        holding = action.type === "build" && buildHandoff.start({ gameId: next.id, sequence: next.sequence, viewerId: previousActor });
        if (holding) setBusy(true);
        else setUnlocked(null);
      }
      return true;
    } catch (error) { setNotice((error as Error).message); return false; }
    finally { if (!holding) locked.current = false; }
  }
  const resumeStoredSession = () => { if (!storedSession) return; setStoredSession(null); setStoredLobby(undefined); setSession(storedSession); openCatanRound(`/catan?lobby=${storedSession.lobbyId}`); };
  const discardStoredSession = () => { store(SESSION_KEY, null); setStoredSession(null); setStoredLobby(undefined); };
  const actor = localGame ? localActorId(localGame) : null;
  const holdingBuild = Boolean(localGame && buildHandoff.transition?.gameId === localGame.id && buildHandoff.transition.sequence === localGame.sequence);
  const viewActor = localGame ? buildHandoffViewer(localGame, buildHandoff.transition) : null;
  const readLocalActivity = (sequence: number) => {
    if (!localGame || !viewActor) return;
    const seen = { ...localSeen, [viewActor]: sequence };
    setLocalSeen(seen); store(LOCAL_KEY, JSON.stringify({ ...localGame, localSeen: seen }));
  };
  const isHost = Boolean(state && state.me.id === state.lobby.hostPlayerId);
  const inviteUrl = state && typeof window !== "undefined" ? `${window.location.origin}/catan?lobby=${state.lobby.id}&join=1` : "";
  const memberCount = state?.members.length ?? 0;
  const playerMode = state?.lobby.playerMode ?? CATAN_DEFAULT_PLAYER_TIER;
  const playerTier = state?.lobby.playerTier ?? CATAN_DEFAULT_PLAYER_TIER;
  const islandSize = state?.lobby.islandSize ?? "auto";
  const islandTier = state?.lobby.islandTier ?? playerTier;
  const mapTheme = state?.lobby.mapTheme ?? DEFAULT_CATAN_MAP_THEME;
  const gameMapTheme = localGame ? DEFAULT_CATAN_MAP_THEME : mapTheme;
  const timeOfDay = state?.lobby.timeOfDay ?? DEFAULT_CATAN_TIME_OF_DAY;
  const capacity = state?.lobby.capacity ?? classicCapacity;
  const { min, max } = CATAN_PLAYER_TIERS[playerTier];
  const missingPlayers = Math.max(0, min - memberCount);
  const waitingFor = missingPlayers === 1 ? "Noch 1 Person fehlt" : `Noch ${missingPlayers} Personen fehlen`;
  const active = localGame || state?.game;
  const needsHandoff = localGame && actor && !holdingBuild && unlocked !== actor && localGame.phase !== "finished";
  const back = () => { setMode("home"); setNotice(""); window.history.replaceState(window.history.state, "", returningToMenu ? CATAN_MENU_PATH : "/catan"); };
  // A running game owns the whole screen: the page header steps aside, and the way out moves into "Übersicht".
  const playing = Boolean(active) && !needsHandoff;
  const showAccount = !active && mode !== "local";
  const audience = state?.lobby.discoverable ? "weltweit" : "mit Code oder Link";
  const spectatorSetting = state && (isHost ?
    <div className="catan-target catan-discoverable">
      <label htmlFor="catan-spectators">
        <strong>Zuschauen erlauben</strong>
        <small>Für diese Partie können andere {audience} zuschauen. Sie sehen eure Rundennamen, freigegebene Profilfotos und Spielzüge. Handkarten bleiben geheim.</small>
      </label>
      <Switch id="catan-spectators" checked={state.lobby.spectatorsAllowed} disabled={busy || !connected}
        onCheckedChange={(spectatorsAllowed) => void post("settings", { spectatorsAllowed })} />
    </div> : <p className="catan-inline-hint" role="status">{state.lobby.spectatorsAllowed ? `Andere können ${audience} zuschauen.` : "Zuschauen ist ausgeschaltet."}</p>);
  const { profile, profileName, profileButton, loginButton, logoutButton, accountDialog, openLogin } = useGamesonAccount({
    returnTo: accountReturnPath(session, overviewCode, mode, code, returningToMenu),
    inLobby: Boolean(session), onNotice: setNotice,
  });
  const page = <main className={`catan-shell ${playing ? "catan-shell-wide catan-shell-play" : needsHandoff ? "catan-shell-handoff" : ""}`}>
    {!playing && <header className="catan-header">
      <GameBackLink href={session || localGame ? CATAN_MENU_PATH : undefined} />
      <div className="catan-brand"><Flag aria-hidden="true" /><span>CATAN <small>by Gameson</small></span></div>
      <span className={`catan-connection ${!connected && session ? "is-offline" : ""}`}>{localGame || mode === "local" ? "Ein Gerät · lokal" : session ? connected ? "Verbunden" : "Verbindung unterbrochen" : onlinePlayerLabel}</span>
      {showAccount && <div className="catan-account">{profileButton ?? loginButton}{logoutButton}</div>}
    </header>}
    {showAccount && accountDialog}
    {notice && <div className="catan-notice" role="alert"><p>{notice}</p><Button variant="ghost" size="icon" aria-label="Hinweis schließen" onClick={() => setNotice("")}><X /></Button></div>}
    {!ready ? <p role="status">Spiel wird geladen …</p> : overviewCode !== null ? <LobbyOverview code={overviewCode} /> : session && !state ? <section className="catan-panel"><h1>Lobby wird geladen …</h1><p role="status">{connected ? "Deine letzte Partie wird fortgesetzt." : "Die Verbindung fehlt. Wir versuchen es erneut."}</p><Button variant="outline" onClick={() => { setSession(null); back(); }}>Zur Spielauswahl von Catan</Button></section> : needsHandoff ? <section className="catan-handoff">
      <LockKeyhole aria-hidden="true" /><span className="catan-kicker">{localGame.phase === "map_vote" ? "Eure Kartenabstimmung" : "Handkarten bleiben geheim"}</span><h1>Weitergeben an<br /><span style={{ color: PLAYER_COLORS[localGame.players.find((p) => p.id === actor)!.color] }}>{localGame.players.find((p) => p.id === actor)!.name}</span></h1>
      <p>{localGame.phase === "map_vote" ? Object.keys(localGame.mapVote!.votes).length === localGame.players.length ? "Gleichstand: Du entscheidest als Spielleitung, ob ihr die Karte annehmt oder eine neue erzeugt." : "Schau dir die Karte an und stimme ab. Alle dürfen die Karte gemeinsam ansehen." : <>{localGame.phase === "discard" ? "Du musst Rohstoffe abgeben." : localGame.trade ? "Für dich liegt ein Handelsangebot vor." : "Dein nächster Spielzug wartet."} Nur du schaust auf den Bildschirm.</>}</p>
      <Button className="catan-primary" onClick={() => setUnlocked(actor)}>Ich bin {localGame.players.find((p) => p.id === actor)!.name}</Button>
    </section> : active ? <CatanGameUI key={localGame ? `${localGame.id}-${viewActor}` : state!.game!.id}
      online={localGame ? undefined : state?.online}
      reactions={localGame ? undefined : reactions}
      onAbortVote={localGame ? undefined : vote => post("abortVote", { gameId: active.id, vote })}
      spectatorSetting={!localGame && (state?.game?.phase !== "finished" || state.lobby.spectatorsAllowed) ? spectatorSetting : undefined}
      game={localGame ? catanView(localGame, viewActor!) : state!.game!} defaultMapTheme={gameMapTheme} defaultTimeOfDay={localGame ? DEFAULT_CATAN_TIME_OF_DAY : timeOfDay} serverOffsetMs={localGame ? undefined : state?.serverOffsetMs} animationBaseline={animationBaseline} send={localGame ? sendLocal : (move) => post("move", { move })} busy={busy || Boolean(session && !connected)} local={Boolean(localGame)} offline={Boolean(session && !connected)} afterNotificationSequence={localGame ? localSeen[viewActor!] ?? localGame.sequence : undefined} onActivityRead={localGame ? readLocalActivity : undefined} onHide={() => { buildHandoff.finish(); setUnlocked(null); }} onRematch={localGame ? () => { buildHandoff.finish(); setNames([...localGame.players].sort((a, b) => a.color - b.color).map((p) => p.name)); setTarget(localGame.targetPoints); setLocalGame(null); setMode("local"); store(LOCAL_KEY, null); setLocalSaved(false); } : isHost ? () => void post("reset") : undefined} /> : state ? <>
      <section className="catan-lobby-heading"><span className="catan-kicker">Eure Catan-Lobby</span><h1>{state.lobby.name}</h1><p>Teilt den Code oder Einladungslink.</p></section>
      <LobbyToolbar onInvite={() => setInviteOpen(true)} onSettings={isHost ? () => setSettingsOpen(true) : undefined} busy={busy} />
      <section className="catan-panel">
        <div className="catan-section-heading"><h2><Users />Mitspielende</h2><span aria-live="polite">{memberCount} von {capacity} Plätzen</span></div>
        <LobbyPlayerColors members={state.members} online={state.online} playerId={state.me.id} hostId={state.lobby.hostPlayerId} busy={busy}
          onRename={(playerName) => post("rename", { playerName })} onColorChange={changePreferredColor}
          onRemove={isHost ? (playerId) => void post("remove", { playerId }) : undefined} />
        {state.online && <ReadyButton online={state.online} playerId={state.me.id} count={memberCount} busy={busy || !connected}
          onChange={vote => void post("ready", { vote })} />}
        <div className="catan-target"><div><strong>Eure Spielregeln</strong><p aria-live="polite">{tierLabel(playerTier)} {playerMode === "auto" ? "· automatisch" : "· manuell gewählt"}</p><p aria-live="polite">{islandLabels[islandTier]}{islandSize === "auto" ? " · automatisch" : ""}</p><p aria-live="polite">Kartendesign · {CATAN_MAP_THEME_LABELS[mapTheme]}</p><p aria-live="polite">Tageszeit in 3D · {CATAN_TIME_OF_DAY_LABELS[timeOfDay]}</p><p>Siegpunktziel {state.lobby.targetPoints}</p>
          {state.online && <p aria-live="polite">Zugtimer {state.online.turnSeconds ? state.online.turnSeconds + " s" : "aus"} · Bot-Vertretung {state.online.substitute ? "an" : "aus"}</p>}
          <p aria-live="polite">{state.lobby.discoverable ? "Weltweit sichtbar" : "Lobby ausgeblendet"} · {state.lobby.spectatorsAllowed ? `Zuschauen ${audience} erlaubt` : "Zuschauen aus"}</p>
        </div></div>
        {isHost && state.online && state.online.onlineIds.length < memberCount && <p className="catan-muted" role="status">Mindestens eine Person ist offline. Ohne Zugtimer oder Vertretung kann die Partie auf sie warten.</p>}
        {isHost ? <Button className="catan-primary" disabled={busy || !connected || missingPlayers > 0 || memberCount > max} onClick={() => void post("start")}><Flag />{missingPlayers > 0 ? waitingFor : "Partie starten"}</Button> : <p className="catan-muted" aria-live="polite">{missingPlayers > 0 ? `${waitingFor}.` : "Die Spielleitung kann die Partie starten."}</p>}
      </section><LobbyLeaveButton busy={busy} onClick={() => setLeaveOpen(true)} /><CatanRules />
      {inviteOpen && <LobbyInviteDialog theme="catan" name={state.lobby.name} code={state.lobby.id} codeLabel="Lobbycode" url={inviteUrl} onClose={() => setInviteOpen(false)} onError={() => setNotice(`Einladungslink: ${inviteUrl}`)} />}
      {settingsOpen && isHost && <GameDialog theme="catan" className="catan-lobby-settings" kicker="Einstellungen" title="Eure Spielregeln" description="Änderungen gelten sofort für die ganze Lobby." busy={busy} onClose={() => setSettingsOpen(false)} closeLabel="Einstellungen schließen" footer={<Button className="game-accept-action" disabled={busy} onClick={() => setSettingsOpen(false)}>Fertig</Button>}>
        <div className="catan-field catan-lobby-select">
          <label htmlFor="catan-player-mode"><strong>Spielerzahl</strong></label>
          <div className="catan-lobby-select-control">
            <select id="catan-player-mode" value={playerMode} disabled={busy} aria-describedby="catan-player-mode-help" onChange={(event) => {
              const value = event.currentTarget.value;
              if (isCatanPlayerMode(value)) void post("settings", { playerMode: value });
            }}>
              {CATAN_PLAYER_MODES.map((value) => <option key={value} value={value} disabled={value !== "auto" && memberCount > CATAN_PLAYER_TIERS[value].max}>{value === "auto" ? "Automatisch" : tierLabel(value)}</option>)}
            </select>
            <ChevronDown aria-hidden="true" />
          </div>
          <small id="catan-player-mode-help">{playerMode === "auto" ? `Bis zu ${capacity} Plätze · aktuell ${tierLabel(playerTier)}` : `Start ab ${min} Personen`}</small>
        </div>
        <div className="catan-field catan-lobby-select">
          <label htmlFor="catan-island-size"><strong>Inselgröße</strong></label>
          <div className="catan-lobby-select-control">
            <select id="catan-island-size" value={islandSize} disabled={busy} aria-describedby="catan-island-size-help" onChange={(event) => {
              const value = event.currentTarget.value;
              if (isCatanPlayerMode(value)) void post("settings", { islandSize: value });
            }}>
              {CATAN_PLAYER_MODES.map((value) => <option key={value} value={value}>{value === "auto" ? "Automatisch" : islandLabels[value]}</option>)}
            </select>
            <ChevronDown aria-hidden="true" />
          </div>
          <small id="catan-island-size-help">Bei „Automatisch“ richtet sich die Inselgröße nach der Spielerzahl.</small>
        </div>
        <div className="catan-field catan-lobby-select">
          <label htmlFor="catan-lobby-map-theme"><strong>Kartendesign</strong></label>
          <div className="catan-lobby-select-control">
            <select id="catan-lobby-map-theme" value={mapTheme} disabled={busy} aria-describedby="catan-lobby-map-theme-help" onChange={(event) => {
              const value = event.currentTarget.value;
              if (isCatanMapTheme(value)) void post("settings", { mapTheme: value });
            }}>
              {CATAN_MAP_THEMES.map((value) => <option key={value} value={value}>{CATAN_MAP_THEME_LABELS[value]}</option>)}
            </select>
            <ChevronDown aria-hidden="true" />
          </div>
          <small id="catan-lobby-map-theme-help">Gilt für alle, die beim Kartendesign „Automatisch“ wählen.</small>
        </div>
        <div className="catan-field catan-lobby-select">
          <label htmlFor="catan-lobby-time-of-day"><strong>Tageszeit in 3D</strong></label>
          <div className="catan-lobby-select-control">
            <select id="catan-lobby-time-of-day" value={timeOfDay} disabled={busy} aria-describedby="catan-lobby-time-of-day-help" onChange={(event) => {
              const value = event.currentTarget.value;
              if (isCatanTimeOfDay(value)) void post("settings", { timeOfDay: value });
            }}>
              {CATAN_TIMES_OF_DAY.map((value) => <option key={value} value={value}>{CATAN_TIME_OF_DAY_LABELS[value]}</option>)}
            </select>
            <ChevronDown aria-hidden="true" />
          </div>
          <small id="catan-lobby-time-of-day-help">{timeOfDay === "auto" ? CATAN_TIME_OF_DAY_HELP : "Alle können die Tageszeit über das Zahnrad im Spiel für sich ändern."}</small>
        </div>
        {state.online && <OnlineRules online={state.online} busy={busy} onChange={options => void post("settings", options)} />}
        <TargetPoints value={state.lobby.targetPoints} onChange={(targetPoints) => void post("settings", { targetPoints })} disabled={busy} />
        <div className="catan-target catan-discoverable">
          <label htmlFor="catan-discoverable"><strong>Lobby weltweit anzeigen</strong>
            <small>Alle können eure Lobby vor dem Start finden. Die laufende Runde erscheint nur in der Liste, wenn du Zuschauen erlaubst.</small>
          </label>
          <Switch id="catan-discoverable" checked={state.lobby.discoverable} disabled={busy} onCheckedChange={(discoverable) => void post("settings", { discoverable })} />
        </div>
        {spectatorSetting}
      </GameDialog>}
      {leaveOpen && <ConfirmDialog theme="catan" title="Lobby verlassen?" description={isHost ? "Du gibst deinen Platz frei. Die Spielleitung geht an die nächste Person in der Lobby." : "Du gibst deinen Platz frei. Über den Lobbycode kannst du jederzeit wieder beitreten."} confirmLabel="Lobby verlassen" cancelLabel="In der Lobby bleiben" confirmIcon={<LogOut aria-hidden="true" />} busy={busy} onCancel={() => setLeaveOpen(false)} onConfirm={() => { setLeaveOpen(false); void post("leave"); }} />}
    </> : <>
      <section className={`catan-intro ${mode !== "home" ? "is-compact" : ""}`}><span className="catan-kicker">Handel · Strategie · Inselglück</span><h1>Die Siedler{mode === "home" ? <br /> : " "}von <span>Catan.</span></h1><p>Straßen verbinden. Siedlungen wachsen.<br />Wer erreicht zuerst das Punktziel?</p><div className="catan-intro-meta"><span>{mode === "local" ? tierLabel(CATAN_DEFAULT_PLAYER_TIER) : onlinePlayerLabel}</span><span>60–120 Minuten</span><span>Ab 10 Jahren</span></div></section>
      {profileName && (mode === "home" || mode === "join") && <AccountSeats key={profileName} busy={busy} onResume={id => void enter("resume", "", id)} />}
      {mode === "home" ? <>
        <GameModes onCreate={() => setMode("create")} onJoin={() => setMode("join")} onLocal={() => setMode("local")} joinDescription="Tritt einer Lobby bei oder schau bei einer laufenden Partie zu." />
        {returningToMenu && storedSession && <Button className="catan-resume" variant="outline" onClick={resumeStoredSession}><RotateCcw />Online-Partie fortsetzen</Button>}
        {localSaved && <Button className="catan-resume" variant="outline" onClick={() => { try { const saved = loadLocal(); if (saved) { setLocalGame(saved.game); setLocalSeen(saved.seen); setUnlocked(null); openCatanRound("/catan?local=1"); } else setLocalSaved(false); } catch (error) { setNotice((error as Error).message); } }}><RotateCcw />Lokale Partie fortsetzen</Button>}
      </> : <section className="catan-panel catan-setup"><Button variant="ghost" onClick={back}><ArrowLeft />Zurück</Button><h2>{mode === "create" ? "Lobby erstellen" : mode === "join" ? "Lobby beitreten" : "Ein Gerät für alle"}</h2>
        {mode === "local" ? <><p>Tragt eure Namen ein. Beim Wechsel verdecken wir die Handkarten, bis die nächste Person übernimmt.</p>
          {names.map((name, i) => <div className="catan-field" key={i}>
            <label htmlFor={`catan-name-${i}`}>Person {i + 1}</label>
            <div className="catan-name-field">
              <Input id={`catan-name-${i}`} autoComplete="off" maxLength={24} aria-label={`Name von Person ${i + 1}`} value={name} onChange={(e) => setNames(names.map((n, j) => i === j ? e.target.value : n))} placeholder={`Name ${i + 1}`} />
              {i >= classicMinimum && <Button variant="ghost" size="icon" aria-label={`Person ${i + 1} entfernen`} onClick={() => setNames(names.filter((_, j) => j !== i))}><X /></Button>}
            </div>
          </div>)}
          {names.length < classicCapacity && <Button variant="outline" onClick={() => setNames([...names, ""])}><Plus />{names.length === 2 ? "Dritte Person hinzufügen" : "Vierte Person hinzufügen"}</Button>}
          <TargetPoints value={target} onChange={setTarget} /><Button className="catan-primary" disabled={names.some((name) => !name.trim())} onClick={() => { if (localSaved) setConfirmNew(true); else startLocal(); }}>Partie starten</Button>
        </> : mode === "join" ? <LobbyJoin code={code} busy={busy} profileName={profileName} onCodeChange={(value) => { setCode(value); setNotice(""); }} onJoin={(name) => void enter("join", name)} /> :
          <form onSubmit={(event) => { event.preventDefault(); void enter("create", String(new FormData(event.currentTarget).get("playerName") ?? "")); }}>
            <PlayerNameField profileName={profileName} placeholder="Wie heißt du?" />
            <label className="catan-field" htmlFor="catan-group-name"><span>Gruppenname</span><Input id="catan-group-name" required minLength={2} maxLength={32} autoComplete="off" value={groupName} onChange={(e) => setGroupName(e.target.value)} placeholder="Zum Beispiel: Inselrunde" /></label>
            <p className="catan-muted">Euer Gruppenname ist weltweit sichtbar. Du kannst die Lobby in den Einstellungen ausblenden. Zuschauen ist ausgeschaltet.</p>
            <TargetPoints value={target} onChange={setTarget} disabled={busy} />
            <Button type="submit" className="catan-primary" disabled={busy}>{busy ? "Verbindung wird hergestellt …" : "Lobby erstellen"}</Button>
          </form>}
      </section>}
      {mode === "home" ? <div className="catan-entry-links"><CatanRules /><CatanLeaderboard onLogin={openLogin} /></div> : <CatanRules />}
    </>}
    {playing && active?.phase === "map_vote" && (localGame || state?.game?.me) && <CatanPatchNotes />}
    <CatanDiceOverlay game={active} animationBaseline={animationBaseline} defaultMapTheme={gameMapTheme} />
    {storedSession && !returningToMenu && <ResumeSessionDialog theme="catan" lobby={storedLobby} onResume={resumeStoredSession} onDiscard={discardStoredSession} />}
    {confirmNew && <ConfirmDialog theme="catan" title="Neue lokale Partie starten?" description="Die bisher auf diesem Gerät gespeicherte Catan-Partie wird ersetzt." confirmLabel="Neue Partie starten" cancelLabel="Gespeicherte Partie behalten" onCancel={() => setConfirmNew(false)} onConfirm={() => { setConfirmNew(false); startLocal(); }} />}
  </main>;
  return <CatanPhotoProvider access={state && !localGame ? session : null} players={state?.members} profile={profile}>{page}</CatanPhotoProvider>;
}
