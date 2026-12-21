"use client";

import { Suspense, lazy, type FormEvent, type ReactNode, useCallback, useEffect, useId, useRef, useState } from "react";
import { ArrowLeft, ArrowRight, Copy, Crosshair, Info, Link2, LogOut, Map, Maximize2, Minimize2, Plus, Trophy, Users } from "lucide-react";
import { GameBackLink } from "@/components/game-entry";
import { GameFooter, GameLayout } from "@/components/gameson-footer";
import {
  BAINTPALL_DEFAULT_MAP_ID,
  BAINTPALL_DEFAULT_MARKER_ID,
  BAINTPALL_MAPS,
  BAINTPALL_MARKERS,
  BAINTPALL_MAX_NAME_LENGTH,
  BAINTPALL_MAX_PLAYERS,
  BAINTPALL_MAX_TARGET,
  BAINTPALL_MIN_TARGET,
  BAINTPALL_TEAM_COLORS,
  BAINTPALL_TEAM_LABELS,
  BAINTPALL_WALL_PAINT_LIMIT,
  getBaintpallPlayerColor,
  type BaintpallAim,
  type BaintpallClientMessage,
  type BaintpallInput,
  type BaintpallLobbySummary,
  type BaintpallMapId,
  type BaintpallMarkerId,
  type BaintpallMode,
  type BaintpallPlayer,
  type BaintpallServerMessage,
  type BaintpallSession,
  type BaintpallShot,
  type BaintpallState,
  type BaintpallTeam,
  type BaintpallWallSplash,
} from "@/lib/baintpall";
import { ElementFullscreenController } from "@/lib/element-fullscreen";
import "./baintpall.css";

const BaintpallArena = lazy(() => import("@/components/baintpall/arena").then((module) => ({ default: module.BaintpallArena })));
const SESSION_KEY = "baintpall-session";
const ROOM_ENDPOINT = "/api/baintpall/rooms";
const ROOM_CODE_LENGTH = 6;
const EMPTY_WALL_PAINT: readonly BaintpallWallSplash[] = [];
const LOBBY_REFRESH_MS = 5000;
const LOBBY_REQUEST_TIMEOUT_MS = 8000;
const TEAMS: BaintpallTeam[] = ["orange", "blue"];
const MODES = { ffa: "Alle gegen alle", teams: "Zwei Teams" } as const;
const MARKER_IDS = Object.keys(BAINTPALL_MARKERS) as BaintpallMarkerId[];

type EntryView = "menu" | "create" | "join";

function roomCode(input: string) {
  return input.trim().toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, ROOM_CODE_LENGTH);
}

function readSession() {
  try {
    const session = JSON.parse(sessionStorage.getItem(SESSION_KEY) ?? "null") as BaintpallSession | null;
    if (session?.code && session.playerId && session.token && session.code === roomCode(session.code)) return session;
  } catch {
    // The current tab can still play if session storage is disabled.
  }
  return null;
}

function storeSession(session: BaintpallSession | null) {
  try {
    if (session) sessionStorage.setItem(SESSION_KEY, JSON.stringify(session));
    else sessionStorage.removeItem(SESSION_KEY);
  } catch {
    // The current tab can still play if session storage is disabled.
  }
}

function invitationPath(code: string) {
  return `/baintpall?code=${encodeURIComponent(code)}`;
}

function mapIdFromValue(value: FormDataEntryValue | null): BaintpallMapId {
  return typeof value === "string" && Object.hasOwn(BAINTPALL_MAPS, value)
    ? value as BaintpallMapId : BAINTPALL_DEFAULT_MAP_ID;
}

function readRoomSettings(form: FormData) {
  const target = form.get("target");
  const mode: BaintpallMode = form.get("mode") === "teams" ? "teams" : "ffa";
  return {
    mode,
    mapId: mapIdFromValue(form.get("mapId")),
    manualTarget: typeof target === "string" && target !== "" ? Number(target) : null,
  };
}

function hasConnectedOpponent(state: BaintpallState, own: BaintpallPlayer) {
  return state.players.some((player) => player.id !== own.id && player.connected && !player.waiting &&
    (state.mode === "ffa" || player.team !== own.team));
}

export default function BaintpallPage() {
  const [session, setSession] = useState<BaintpallSession | null>(null);
  const [state, setState] = useState<BaintpallState | null>(null);
  const [shot, setShot] = useState<BaintpallShot | null>(null);
  const [wallPaint, setWallPaint] = useState(EMPTY_WALL_PAINT);
  const [connected, setConnected] = useState(false);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [code, setCode] = useState("");
  const [copied, setCopied] = useState(false);
  const [entryView, setEntryView] = useState<EntryView>("menu");
  const entryHeadingRef = useRef<HTMLHeadingElement>(null);
  const createChoiceRef = useRef<HTMLButtonElement>(null);
  const joinChoiceRef = useRef<HTMLButtonElement>(null);
  const joinNameRef = useRef<HTMLInputElement>(null);
  const socketRef = useRef<WebSocket | null>(null);
  const inputRef = useRef<BaintpallInput | null>(null);
  const playingRef = useRef(false);

  useEffect(() => {
    const frame = window.requestAnimationFrame(() => {
      const invite = roomCode(new URLSearchParams(window.location.search).get("code") ?? "");
      setCode((current) => current || invite);
      const stored = readSession();
      if (stored && (!invite || invite === stored.code)) {
        window.history.replaceState(null, "", invitationPath(stored.code));
        setSession(stored);
      } else if (invite.length === ROOM_CODE_LENGTH) {
        setEntryView((current) => current === "menu" ? "join" : current);
      }
    });
    return () => window.cancelAnimationFrame(frame);
  }, []);

  useEffect(() => {
    if (!session && entryView !== "menu") entryHeadingRef.current?.focus();
  }, [entryView, session]);

  const send = useCallback((message: BaintpallClientMessage) => {
    const socket = socketRef.current;
    if (socket?.readyState === WebSocket.OPEN) socket.send(JSON.stringify(message));
  }, []);

  const setInput = useCallback((input: BaintpallInput) => {
    const previous = inputRef.current;
    inputRef.current = input;
    if ((previous?.forward || previous?.strafe) && !input.forward && !input.strafe && playingRef.current) {
      send({ type: "input", ...input });
    }
  }, [send]);

  const fire = useCallback((aim: BaintpallAim) => {
    if (playingRef.current) send({ type: "fire", ...aim });
  }, [send]);

  useEffect(() => {
    if (!session) return;
    let socket: WebSocket | null = null;
    let retry: number | undefined;
    let connectTimeout: number | undefined;
    let active = true;
    let attempts = 0;
    const stopPlaying = () => {
      playingRef.current = false;
      inputRef.current = null;
    };
    const discard = (message: string) => {
      stopPlaying();
      storeSession(null);
      setCode(session.code);
      setEntryView("join");
      setSession(null);
      setState(null);
      setShot(null);
      setWallPaint(EMPTY_WALL_PAINT);
      setConnected(false);
      setError(message);
    };

    const connect = () => {
      const url = new URL(`${ROOM_ENDPOINT}/${session.code}/live`, window.location.href);
      url.protocol = url.protocol === "https:" ? "wss:" : "ws:";
      const current = new WebSocket(url);
      socketRef.current = current;
      socket = current;
      connectTimeout = window.setTimeout(() => current.close(), 4500);

      current.addEventListener("open", () => {
        if (active) send({ type: "authenticate", token: session.token });
      });
      current.addEventListener("message", (event) => {
        if (!active) return;
        let message: BaintpallServerMessage;
        try {
          message = JSON.parse(String(event.data)) as BaintpallServerMessage;
        } catch {
          return;
        }
        if (message.type === "snapshot") {
          window.clearTimeout(connectTimeout);
          attempts = 0;
          setConnected(true);
          const own = message.state.players.find((player) => player.id === session.playerId);
          const playing = message.state.phase === "playing" && own?.alive && own.connected && !own.waiting;
          if (!playing) stopPlaying();
          else playingRef.current = true;
          if (message.state.phase !== "playing") {
            setShot(null);
            setWallPaint(EMPTY_WALL_PAINT);
          }
          setState(message.state);
        } else if (message.type === "shot") {
          setShot(message);
          const splashes = [message, ...(message.trails ?? [])].flatMap(({ wallSplash }) => wallSplash ? [wallSplash] : []);
          if (splashes.length) setWallPaint((current) => [...current, ...splashes].slice(-BAINTPALL_WALL_PAINT_LIMIT));
        } else if (message.type === "wall-paint") {
          setWallPaint(message.splashes.length ? message.splashes.slice(-BAINTPALL_WALL_PAINT_LIMIT) : EMPTY_WALL_PAINT);
        } else if (message.type === "error") {
          setError(message.message);
        }
      });
      current.addEventListener("close", (event) => {
        window.clearTimeout(connectTimeout);
        if (!active) return;
        socketRef.current = null;
        setConnected(false);
        stopPlaying();
        if (event.code === 4001 || event.code === 4002) {
          discard(event.code === 4002 ? "Dieser Platz ist bereits in einem anderen Tab geöffnet." : "Dieser Raumplatz ist abgelaufen.");
        } else if (attempts >= 4) {
          discard("Die Verbindung zum Raum konnte nicht hergestellt werden. Tritt dem Raum erneut bei.");
        } else {
          retry = window.setTimeout(connect, Math.min(500 * 2 ** attempts, 2000));
          attempts += 1;
        }
      });
    };

    connect();
    const inputTick = window.setInterval(() => {
      if (playingRef.current && inputRef.current && !document.hidden) send({ type: "input", ...inputRef.current });
    }, 33);
    return () => {
      active = false;
      window.clearInterval(inputTick);
      window.clearTimeout(retry);
      window.clearTimeout(connectTimeout);
      socketRef.current = null;
      socket?.close();
      stopPlaying();
    };
  }, [send, session]);

  const selectEntryView = (view: EntryView) => {
    setError("");
    setEntryView(view);
    if (view === "menu") {
      const previousChoice = entryView === "join" ? joinChoiceRef : createChoiceRef;
      window.requestAnimationFrame(() => previousChoice.current?.focus());
    }
  };

  const enterRoom = async (event: FormEvent<HTMLFormElement>, joining: boolean) => {
    event.preventDefault();
    if (busy) return;
    const form = new FormData(event.currentTarget);
    const name = String(form.get("name") ?? "").trim();
    const requestedCode = roomCode(code);
    if (!name || (joining && requestedCode.length !== ROOM_CODE_LENGTH)) {
      setError(!name ? "Gib einen Namen ein." : "Gib den sechsstelligen Raumcode ein.");
      return;
    }
    setError("");
    setBusy(true);
    try {
      const url = joining ? `${ROOM_ENDPOINT}/${requestedCode}/join` : ROOM_ENDPOINT;
      const { mode, mapId, manualTarget } = readRoomSettings(form);
      const response = await fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(joining ? { name } : {
          name,
          mode,
          mapId,
          target: manualTarget,
          discoverable: form.has("discoverable"),
        }),
      });
      const data = await response.json() as BaintpallSession & { error?: string };
      if (!response.ok || !data.code || !data.playerId || !data.token) {
        throw new Error(data.error || "Der Raum konnte nicht geöffnet werden.");
      }
      storeSession(data);
      window.history.replaceState(null, "", invitationPath(data.code));
      setCode(data.code);
      setSession(data);
    } catch (reason) {
      setError(reason instanceof TypeError || reason instanceof SyntaxError
        ? "Die Verbindung zu Gameson ist fehlgeschlagen."
        : reason instanceof Error ? reason.message : "Der Raum konnte nicht geöffnet werden.");
    } finally {
      setBusy(false);
    }
  };

  const leaveRoom = () => {
    send({ type: "leave" });
    storeSession(null);
    window.history.replaceState(null, "", "/baintpall");
    setCode("");
    setEntryView("menu");
    setSession(null);
    setState(null);
    setShot(null);
    setWallPaint(EMPTY_WALL_PAINT);
    setConnected(false);
    setError("");
    setCopied(false);
  };

  const copyInvitation = async () => {
    if (!session) return;
    try {
      await navigator.clipboard.writeText(new URL(invitationPath(session.code), window.location.href).href);
      setCopied(true);
    } catch {
      setError("Kopieren ist hier nicht verfügbar. Du kannst den Raumcode oder den Einladungslink teilen.");
    }
  };

  const own = state?.players.find((player) => player.id === session?.playerId);
  const mapId = state?.mapId ?? BAINTPALL_DEFAULT_MAP_ID;
  const map = BAINTPALL_MAPS[mapId];
  if (session && state?.phase === "playing" && own && !own.waiting) {
    const canPlay = hasConnectedOpponent(state, own);
    return <BaintpallMatch state={state} playerId={session.playerId} onLeave={leaveRoom}>
      <Suspense fallback={<p className="baintpall-stage-notice" role="status">Arena wird geladen …</p>}>
        <BaintpallArena state={state} playerId={session.playerId} onInput={setInput} onFire={fire} shot={shot} wallPaint={wallPaint} disabled={!connected || !canPlay} />
      </Suspense>
      {!connected ? <p className="baintpall-stage-notice" role="status">Verbindung wird wiederhergestellt …</p>
        : !canPlay ? <p className="baintpall-stage-notice" role="status">Warte auf die Rückkehr der Gegenseite …</p>
          : !own.alive ? <p className="baintpall-stage-notice" data-testid="baintpall-respawn" role="status">Warte auf einen Spawnpunkt in Deckung …</p> : null}
    </BaintpallMatch>;
  }

  const roster = state?.players.filter((player) => player.connected) ?? [];
  const isHost = session !== null && state?.hostId === session.playerId;
  const canStart = roster.length >= 2 && (state?.mode !== "teams" ||
    TEAMS.every((team) => roster.some((player) => player.team === team)));
  const winner = state?.players.find((player) => player.id === state.winnerId);
  const winnerName = state?.winnerTeam ? teamName(state.winnerTeam) : state?.winnerName ?? winner?.name;
  const waiting = state?.phase === "playing";
  const lobby = state?.phase === "lobby";
  let status = "";
  if (!connected) status = "Verbindung wird aufgebaut …";
  else if (waiting) status = "Die Runde läuft. Du spielst ab der nächsten Runde mit.";
  else if (state?.phase === "finished") {
    if (!isHost) status = "Die Spielleitung bringt euch zurück zur Lobby.";
  } else if (roster.length < 2) status = "Warte auf mindestens eine weitere Person …";
  else if (!canStart) status = "Beide Teams brauchen mindestens eine verbundene Person.";
  else if (!isHost) status = "Die Spielleitung startet die Runde.";

  return <GameLayout theme="baintpall-page">
    <main className="baintpall-shell">
      <GameBackLink />
      <header className="baintpall-heading">
        <span className="baintpall-title-icon" aria-hidden="true"><Crosshair /></span>
        <div><h1>Baintpall</h1><p>3D-Paintball für 2–{BAINTPALL_MAX_PLAYERS} Personen</p></div>
      </header>
      {error && <p className="baintpall-error" role="alert">{error}</p>}
      {!session ? <div className="baintpall-entry">
        {entryView === "menu" ? <div className="baintpall-panel baintpall-entry-actions">
          <button ref={createChoiceRef} className="baintpall-primary" type="button" onClick={() => selectEntryView("create")}>
            <Plus aria-hidden="true" />Lobby erstellen
          </button>
          <button ref={joinChoiceRef} className="baintpall-secondary" type="button" onClick={() => selectEntryView("join")}>
            Lobby beitreten<ArrowRight aria-hidden="true" />
          </button>
        </div> : <form className="baintpall-panel" aria-labelledby="baintpall-entry-title" onSubmit={(event) => void enterRoom(event, entryView === "join")}>
          <button className="baintpall-entry-back" type="button" disabled={busy} onClick={() => selectEntryView("menu")}>
            <ArrowLeft aria-hidden="true" />Zurück
          </button>
          <h2 ref={entryHeadingRef} id="baintpall-entry-title" tabIndex={-1}>
            {entryView === "create" ? "Lobby erstellen" : "Lobby beitreten"}
          </h2>
          {entryView === "create" ? <>
            <label>Name<input name="name" autoComplete="nickname" maxLength={BAINTPALL_MAX_NAME_LENGTH} required /></label>
            <RoomSettingsFields mode="ffa" mapId={BAINTPALL_DEFAULT_MAP_ID} manualTarget={null} />
            <label className="baintpall-visibility"><input name="discoverable" type="checkbox" defaultChecked />In der Lobby-Liste anzeigen</label>
            <button className="baintpall-primary" type="submit" disabled={busy}>Lobby erstellen<ArrowRight aria-hidden="true" /></button>
          </> : <>
            <LobbyDiscovery code={code} busy={busy} onSelect={(room) => {
              setCode(room);
              setError("");
              joinNameRef.current?.focus();
            }} />
            <label>Raumcode<input name="code" autoComplete="off" autoCapitalize="characters" spellCheck={false} value={code} onChange={(event) => setCode(roomCode(event.target.value))} minLength={ROOM_CODE_LENGTH} required /></label>
            <label>Name<input ref={joinNameRef} name="name" autoComplete="nickname" maxLength={BAINTPALL_MAX_NAME_LENGTH} required /></label>
            <button className="baintpall-secondary" type="submit" disabled={busy}>Lobby beitreten<ArrowRight aria-hidden="true" /></button>
          </>}
        </form>}
      </div> : <section className="baintpall-panel baintpall-room" aria-labelledby="baintpall-room-title">
        {state?.phase === "finished" ? <>
          <h2 id="baintpall-room-title"><Trophy aria-hidden="true" /> Runde beendet</h2>
          <p className="baintpall-winner" data-testid="baintpall-winner">{winnerName ? `${winnerName} gewinnt` : "Die Runde ist vorbei."}</p>
          <Scoreboard state={state} playerId={session.playerId} />
        </> : <>
          <div className="baintpall-room-heading">
            <h2 id="baintpall-room-title"><Users aria-hidden="true" /> Lobby</h2>
            {state && <span className="baintpall-room-count" aria-label={`${state.players.length} von ${BAINTPALL_MAX_PLAYERS} Plätzen belegt`}>
              {state.players.length} / {BAINTPALL_MAX_PLAYERS}
            </span>}
          </div>
          {waiting && <p className="baintpall-room-status" role="status">{status}</p>}
          <div className="baintpall-invite">
            <div><span>Raumcode</span><strong data-testid="baintpall-room-code">{session.code}</strong></div>
            <button className="baintpall-secondary" type="button" onClick={() => void copyInvitation()}><Copy aria-hidden="true" />{copied ? "Link kopiert" : "Link kopieren"}</button>
            <a className="baintpall-invite-link" href={invitationPath(session.code)}><Link2 aria-hidden="true" />Einladungslink</a>
          </div>
          {state && <>
            <p className="baintpall-room-details">
              <strong>{MODES[state.mode]}</strong>
              <span>Punkteziel: {state.target} ({state.manualTarget === null ? "automatisch" : "fest"})</span>
            </p>
            <div className="baintpall-room-map" data-testid="baintpall-lobby-map" data-map-id={mapId}>
              <strong><Map aria-hidden="true" />{map.name}</strong>
              <span>{map.recommendedPlayers.join("–")} Personen empfohlen</span>
            </div>
            {lobby && own && <MarkerPicker selected={own.markerId ?? BAINTPALL_DEFAULT_MARKER_ID} disabled={!connected} onSelect={(markerId) => {
              setError("");
              send({ type: "marker", markerId });
            }} />}
            <LobbyRoster state={state} playerId={session.playerId} disabled={!connected || !lobby} onTeam={(team) => {
              setError("");
              send({ type: "team", team });
            }} />
            {isHost && lobby && <form
              key={`${state.mode}:${state.manualTarget}:${mapId}`}
              className="baintpall-settings"
              aria-label="Lobby-Einstellungen"
              onSubmit={(event) => {
                event.preventDefault();
                setError("");
                send({ type: "settings", ...readRoomSettings(new FormData(event.currentTarget)) });
              }}
            >
              <h3>Lobby-Einstellungen</h3>
              <RoomSettingsFields mode={state.mode} mapId={mapId} manualTarget={state.manualTarget} disabled={!connected} />
              <button className="baintpall-secondary" type="submit" disabled={!connected}>Einstellungen übernehmen</button>
            </form>}
          </>}
        </>}
        {!waiting && status && <p className="baintpall-room-status" role="status">{status}</p>}
        {isHost && (lobby || state?.phase === "finished") && <button className="baintpall-primary" type="button" disabled={!connected || (lobby && !canStart)} onClick={() => {
          setShot(null);
          setError("");
          send({ type: lobby ? "start" : "lobby" });
        }}>{lobby ? "Runde starten" : "Zurück zur Lobby"}<ArrowRight aria-hidden="true" /></button>}
        <button className="baintpall-leave" type="button" onClick={leaveRoom}><ArrowLeft aria-hidden="true" />Raum verlassen</button>
      </section>}
    </main>
  </GameLayout>;
}

function BaintpallMatch({ state, playerId, onLeave, children }: {
  state: BaintpallState;
  playerId: string;
  onLeave: () => void;
  children: ReactNode;
}) {
  const matchRef = useRef<HTMLElement>(null);
  const infoId = useId();
  const headerRef = useRef<HTMLElement>(null);
  const fullscreenRef = useRef<ElementFullscreenController>(null);
  const [expanded, setExpanded] = useState(false);

  useEffect(() => {
    const match = matchRef.current;
    const header = headerRef.current;
    if (!match || !header) return;

    const measureHeader = () => match.style.setProperty("--bp-hud-height", `${header.offsetHeight}px`);
    measureHeader();
    const observer = new ResizeObserver(measureHeader);
    observer.observe(header);

    const fullscreen = new ElementFullscreenController(match.ownerDocument, match, setExpanded);
    fullscreenRef.current = fullscreen;
    return () => {
      observer.disconnect();
      fullscreenRef.current = null;
      fullscreen.dispose();
    };
  }, []);

  const toggleFullscreen = () => {
    const fullscreen = fullscreenRef.current;
    if (fullscreen?.expanded) fullscreen.exit();
    else fullscreen?.enter();
  };
  const fullscreenLabel = expanded ? "Maximierte Spielansicht verlassen" : "Spielansicht maximieren";
  const FullscreenIcon = expanded ? Minimize2 : Maximize2;

  return <main ref={matchRef} className={expanded ? "baintpall-match baintpall-match--expanded" : "baintpall-match"}>
    <header ref={headerRef} className="baintpall-match-header">
      <button type="button" className="baintpall-match-caption" popoverTarget={infoId} title="Spielinfo und Rechtliches">
        <strong className="baintpall-match-title">{BAINTPALL_MAPS[state.mapId].name}</strong>
        <span>Ziel {state.target} <Info aria-hidden="true" /></span>
        <span className="sr-only">Spielinfo und Rechtliches</span>
      </button>
      <Scoreboard state={state} playerId={playerId} compact />
      <div className="baintpall-match-actions" role="group" aria-label="Spielmenü">
        <button className="baintpall-match-button" type="button" onClick={toggleFullscreen}
          aria-pressed={expanded} aria-label={fullscreenLabel} title={fullscreenLabel}>
          <FullscreenIcon aria-hidden="true" />
        </button>
        <button className="baintpall-match-button" type="button" onClick={onLeave} aria-label="Raum verlassen" title="Raum verlassen">
          <LogOut aria-hidden="true" />
        </button>
      </div>
    </header>
    <section className="baintpall-match-stage" aria-label="Laufende Runde">
      {children}
    </section>
    <div id={infoId} popover="auto" className="baintpall-match-info">
      <strong>{BAINTPALL_MAPS[state.mapId].name} · Ziel {state.target}</strong>
      <GameFooter />
    </div>
  </main>;
}

function RoomSettingsFields({ mode, mapId, manualTarget, disabled = false }: {
  mode: BaintpallMode;
  mapId: BaintpallMapId;
  manualTarget: number | null;
  disabled?: boolean;
}) {
  return <>
    <label>Spielmodus<select name="mode" defaultValue={mode} disabled={disabled}>
      <option value="ffa">{MODES.ffa}</option>
      <option value="teams">{MODES.teams}</option>
    </select></label>
    <label>Punkteziel<input name="target" type="number" inputMode="numeric" min={BAINTPALL_MIN_TARGET} max={BAINTPALL_MAX_TARGET} defaultValue={manualTarget ?? ""} placeholder="Automatisch" disabled={disabled} /></label>
    <p className="baintpall-room-status">Lass das Punkteziel frei, damit es sich an Modus und Spielerzahl anpasst.</p>
    <MapPicker initialMapId={mapId} disabled={disabled} />
  </>;
}

function MapPicker({ initialMapId, disabled }: { initialMapId: BaintpallMapId; disabled: boolean }) {
  const [mapId, setMapId] = useState(initialMapId);
  const selectId = useId();
  const descriptionId = `${selectId}-description`;

  return <div className="baintpall-map-picker">
    <label htmlFor={selectId}>Karte</label>
    <select id={selectId} name="mapId" value={mapId} aria-describedby={descriptionId} disabled={disabled} onChange={(event) => setMapId(mapIdFromValue(event.target.value))}>
      {Object.entries(BAINTPALL_MAPS).map(([id, map]) => <option key={id} value={id}>
        {map.name} · {map.recommendedPlayers.join("–")} empfohlen
      </option>)}
    </select>
    <p id={descriptionId}>{BAINTPALL_MAPS[mapId].description}</p>
  </div>;
}

function MarkerPicker({ selected, disabled, onSelect }: {
  selected: BaintpallMarkerId;
  disabled: boolean;
  onSelect: (markerId: BaintpallMarkerId) => void;
}) {
  const descriptionPrefix = useId();

  return <fieldset className="baintpall-markers" disabled={disabled}>
    <legend>Farbmarkierer</legend>
    <div className="baintpall-marker-list">
      {MARKER_IDS.map((markerId) => {
        const marker = BAINTPALL_MARKERS[markerId];
        const descriptionId = `${descriptionPrefix}-${markerId}`;
        return <label className="baintpall-marker-option" key={markerId} data-selected={selected === markerId}>
          <input type="radio" name="markerId" value={markerId} checked={selected === markerId}
            aria-label={marker.name} aria-describedby={descriptionId} onChange={() => onSelect(markerId)} />
          <span><strong>{marker.name}</strong><small id={descriptionId}>{marker.description}</small></span>
        </label>;
      })}
    </div>
  </fieldset>;
}

function teamName(team: BaintpallTeam) {
  return `Team ${BAINTPALL_TEAM_LABELS[team]}`;
}

function LobbyRoster({ state, playerId, disabled, onTeam }: {
  state: BaintpallState;
  playerId: string;
  disabled: boolean;
  onTeam: (team: BaintpallTeam) => void;
}) {
  if (state.mode === "ffa") return <RosterList players={state.players} playerId={playerId} />;
  const ownTeam = state.players.find((player) => player.id === playerId)?.team;
  return <div className="baintpall-teams">
    {TEAMS.map((team) => {
      const members = state.players.filter((player) => player.team === team);
      return <section className="baintpall-team" aria-label={teamName(team)} key={team}>
        <h3 style={{ color: BAINTPALL_TEAM_COLORS[team] }}>{teamName(team)} <span aria-hidden="true">{members.length}</span></h3>
        <RosterList players={members} playerId={playerId} />
        {state.phase === "lobby" && <button type="button" className="baintpall-secondary" disabled={disabled || ownTeam === team} onClick={() => onTeam(team)}>
          {`Zu ${teamName(team)} wechseln`}
        </button>}
      </section>;
    })}
    {state.players.some((player) => player.team === null) && <RosterList players={state.players.filter((player) => player.team === null)} playerId={playerId} />}
  </div>;
}

function RosterList({ players, playerId }: { players: BaintpallPlayer[]; playerId: string }) {
  return <ul className="baintpall-roster" aria-label="Spieler">
    {players.map((player) => <li key={player.id}>
      <strong>{player.name}{player.id === playerId ? " (du)" : ""}</strong>
      <span>{!player.connected ? "Verbindung fehlt" : player.waiting ? "Wartet" : "Bereit"}</span>
    </li>)}
    {players.length === 0 && <li><span>Noch niemand im Team</span></li>}
  </ul>;
}

type LobbyDiscoveryResult =
  | { status: "loading" | "unavailable" }
  | { status: "ready"; lobbies: BaintpallLobbySummary[] };

function LobbyDiscovery({ code, busy, onSelect }: {
  code: string;
  busy: boolean;
  onSelect: (code: string) => void;
}) {
  const [result, setResult] = useState<LobbyDiscoveryResult>({ status: "loading" });

  useEffect(() => {
    let mounted = true;
    let pending: AbortController | null = null;

    const refresh = async () => {
      if (!mounted || document.hidden || pending) return;
      const request = new AbortController();
      pending = request;
      const timeout = window.setTimeout(() => request.abort(), LOBBY_REQUEST_TIMEOUT_MS);
      try {
        const response = await fetch(ROOM_ENDPOINT, { cache: "no-store", signal: request.signal });
        if (!response.ok) throw new Error("Lobby-Liste nicht erreichbar");
        const { lobbies } = await response.json() as { lobbies: BaintpallLobbySummary[] };
        if (!Array.isArray(lobbies)) throw new Error("Ungültige Lobby-Liste");
        if (mounted) setResult({ status: "ready", lobbies });
      } catch {
        if (mounted) setResult({ status: "unavailable" });
      } finally {
        window.clearTimeout(timeout);
        pending = null;
      }
    };

    void refresh();
    const timer = window.setInterval(refresh, LOBBY_REFRESH_MS);
    document.addEventListener("visibilitychange", refresh);
    window.addEventListener("focus", refresh);
    return () => {
      mounted = false;
      pending?.abort();
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", refresh);
      window.removeEventListener("focus", refresh);
    };
  }, []);

  return <section className="baintpall-discovery" aria-labelledby="baintpall-discovery-title">
    <h3 id="baintpall-discovery-title">Offene Lobbys</h3>
    {result.status === "ready" && result.lobbies.length > 0
      ? <ul>
        {result.lobbies.map((lobby) => <li key={lobby.code}>
          <button type="button" className="baintpall-discovery-option" disabled={busy} aria-pressed={lobby.code === code} onClick={() => onSelect(lobby.code)}>
            <span><strong>{lobby.hostName}</strong><small>{lobby.code} · {lobby.playerCount} von {BAINTPALL_MAX_PLAYERS} Plätzen belegt</small></span>
            <ArrowRight aria-hidden="true" />
          </button>
        </li>)}
      </ul>
      : <p role="status">{result.status === "loading" ? "Lobbys werden geladen …"
        : result.status === "unavailable" ? "Die Lobby-Liste ist gerade nicht erreichbar. Du kannst per Raumcode beitreten."
          : "Gerade sind keine Lobbys offen."}</p>}
  </section>;
}

function Scoreboard({ state, playerId, compact = false }: { state: BaintpallState; playerId: string; compact?: boolean }) {
  const players = state.players.flatMap((player, index) => player.waiting ? [] : [{ player, index }]);
  const many = compact && state.mode === "ffa" && players.length > 2;
  const ownTeam = state.players.find((player) => player.id === playerId)?.team;
  return <div className={`baintpall-scoreboard${many ? " baintpall-scoreboard-many" : ""}`} aria-label={`Punktestand. Ziel: ${state.target}`}>
    {state.mode === "teams" ? TEAMS.map((team) => <div key={team} data-testid="baintpall-team-score" data-team={team}>
      <span style={{ color: BAINTPALL_TEAM_COLORS[team] }}>{teamName(team)}{team === ownTeam ? " (du)" : ""}</span>
      <strong>{state.teamScores[team]}</strong>
    </div>) : players.sort((a, b) => {
      if (compact) return Number(b.player.id === playerId) - Number(a.player.id === playerId);
      return b.player.score - a.player.score;
    }).map(({ player, index }) => <div key={player.id} data-testid="baintpall-score" data-player-id={player.id}>
      <span className="baintpall-score-name" title={player.name} style={{ borderInlineStartColor: getBaintpallPlayerColor(state.mode, player.team, index) }}>
        {player.name}{player.id === playerId ? " (du)" : ""}
      </span>
      <strong>{player.score}</strong>
    </div>)}
  </div>;
}
