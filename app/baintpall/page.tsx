"use client";

import { Suspense, lazy, type FormEvent, useCallback, useEffect, useRef, useState } from "react";
import { ArrowLeft, ArrowRight, Copy, Crosshair, Link2, LogOut, Trophy, Users } from "lucide-react";
import { GameBackLink } from "@/components/game-entry";
import {
  BAINTPALL_DEFAULT_TARGET,
  BAINTPALL_MAX_NAME_LENGTH,
  BAINTPALL_MAX_TARGET,
  BAINTPALL_MIN_TARGET,
  type BaintpallAim,
  type BaintpallClientMessage,
  type BaintpallInput,
  type BaintpallLobbySummary,
  type BaintpallServerMessage,
  type BaintpallSession,
  type BaintpallShot,
  type BaintpallState,
} from "@/lib/baintpall";
import "./baintpall.css";

const BaintpallArena = lazy(() => import("@/components/baintpall/arena").then((module) => ({ default: module.BaintpallArena })));
const SESSION_KEY = "baintpall-session";
const ROOM_ENDPOINT = "/api/baintpall/rooms";
const ROOM_CODE_LENGTH = 6;
const LOBBY_REFRESH_MS = 5000;
const LOBBY_REQUEST_TIMEOUT_MS = 8000;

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

export default function BaintpallPage() {
  const [session, setSession] = useState<BaintpallSession | null>(null);
  const [state, setState] = useState<BaintpallState | null>(null);
  const [shot, setShot] = useState<BaintpallShot | null>(null);
  const [connected, setConnected] = useState(false);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [code, setCode] = useState("");
  const [copied, setCopied] = useState(false);
  const joinNameRef = useRef<HTMLInputElement>(null);
  const socketRef = useRef<WebSocket | null>(null);
  const inputRef = useRef<BaintpallInput | null>(null);
  const playingRef = useRef(false);

  useEffect(() => {
    const frame = window.requestAnimationFrame(() => {
      const invite = roomCode(new URLSearchParams(window.location.search).get("code") ?? "");
      setCode(invite);
      const stored = readSession();
      if (stored && (!invite || invite === stored.code)) {
        window.history.replaceState(null, "", invitationPath(stored.code));
        setSession(stored);
      }
    });
    return () => window.cancelAnimationFrame(frame);
  }, []);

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
      setSession(null);
      setState(null);
      setShot(null);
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
          const playing = message.state.phase === "playing" && own?.alive && own.connected;
          if (!playing) stopPlaying();
          else playingRef.current = true;
          setState(message.state);
        } else if (message.type === "shot") {
          setShot(message);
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
      const response = await fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(joining ? { name } : {
          name,
          target: Number(form.get("target")),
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
    setSession(null);
    setState(null);
    setShot(null);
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

  if (session && state?.phase === "playing") {
    const own = state.players.find((player) => player.id === session.playerId);
    const opponent = state.players.find((player) => player.id !== session.playerId);
    return <main className="baintpall-match">
      <header className="baintpall-match-header">
        <strong className="baintpall-match-title">Baintpall</strong>
        <Scoreboard state={state} playerId={session.playerId} />
        <button className="baintpall-match-leave" type="button" onClick={leaveRoom} aria-label="Raum verlassen" title="Raum verlassen"><LogOut aria-hidden="true" /></button>
      </header>
      <section className="baintpall-match-stage" aria-label="Duell">
        <Suspense fallback={<p className="baintpall-stage-notice" role="status">Arena wird geladen …</p>}>
          <BaintpallArena state={state} playerId={session.playerId} onInput={setInput} onFire={fire} shot={shot} disabled={!connected || !opponent?.connected} />
        </Suspense>
        {!connected ? <p className="baintpall-stage-notice" role="status">Verbindung wird wiederhergestellt …</p>
          : !opponent?.connected ? <p className="baintpall-stage-notice" role="status">Warte auf die andere Person …</p>
            : own && !own.alive ? <p className="baintpall-stage-notice" data-testid="baintpall-respawn" role="status">Wiedereinstieg …</p> : null}
      </section>
    </main>;
  }

  const connectedCount = state?.players.filter((player) => player.connected).length ?? 0;
  const isHost = session && state?.hostId === session.playerId;
  const winner = state?.players.find((player) => player.id === state.winnerId);

  return <main className="baintpall-page">
    <div className="baintpall-shell">
      <GameBackLink />
      <header className="baintpall-heading">
        <span className="baintpall-title-icon" aria-hidden="true"><Crosshair /></span>
        <div><h1>Baintpall</h1><p>3D-Paintball für zwei Personen</p></div>
      </header>
      {error && <p className="baintpall-error" role="alert">{error}</p>}
      {!session ? <div className="baintpall-entry">
        <form className="baintpall-panel" aria-label="Raum erstellen" onSubmit={(event) => void enterRoom(event, false)}>
          <h2>Raum erstellen</h2>
          <label>Name<input name="name" autoComplete="nickname" maxLength={BAINTPALL_MAX_NAME_LENGTH} required /></label>
          <label>Punkteziel<input name="target" type="number" inputMode="numeric" min={BAINTPALL_MIN_TARGET} max={BAINTPALL_MAX_TARGET} defaultValue={BAINTPALL_DEFAULT_TARGET} required /></label>
          <label className="baintpall-visibility"><input name="discoverable" type="checkbox" defaultChecked />In der Lobby-Liste anzeigen</label>
          <button className="baintpall-primary" type="submit" disabled={busy}>Raum erstellen<ArrowRight aria-hidden="true" /></button>
        </form>
        <form className="baintpall-panel" aria-label="Raum beitreten" onSubmit={(event) => void enterRoom(event, true)}>
          <h2>Raum beitreten</h2>
          <LobbyDiscovery code={code} busy={busy} onSelect={(room) => {
            setCode(room);
            setError("");
            joinNameRef.current?.focus();
          }} />
          <label>Raumcode<input name="code" autoComplete="off" autoCapitalize="characters" spellCheck={false} value={code} onChange={(event) => setCode(roomCode(event.target.value))} minLength={ROOM_CODE_LENGTH} required /></label>
          <label>Name<input ref={joinNameRef} name="name" autoComplete="nickname" maxLength={BAINTPALL_MAX_NAME_LENGTH} required /></label>
          <button className="baintpall-secondary" type="submit" disabled={busy}>Raum beitreten<ArrowRight aria-hidden="true" /></button>
        </form>
      </div> : <section className="baintpall-panel baintpall-room" aria-labelledby="baintpall-room-title">
        {state?.phase === "finished" ? <>
          <h2 id="baintpall-room-title"><Trophy aria-hidden="true" /> Runde beendet</h2>
          <p className="baintpall-winner" data-testid="baintpall-winner">{winner ? `${winner.name} gewinnt` : "Die Runde ist vorbei."}</p>
          <Scoreboard state={state} playerId={session.playerId} />
        </> : <>
          <h2 id="baintpall-room-title"><Users aria-hidden="true" /> Lobby</h2>
          <div className="baintpall-invite">
            <div><span>Raumcode</span><strong data-testid="baintpall-room-code">{session.code}</strong></div>
            <button className="baintpall-secondary" type="button" onClick={() => void copyInvitation()}><Copy aria-hidden="true" />{copied ? "Link kopiert" : "Link kopieren"}</button>
            <a className="baintpall-invite-link" href={invitationPath(session.code)}><Link2 aria-hidden="true" />Einladungslink</a>
          </div>
          {state && <ul className="baintpall-roster" aria-label="Spieler">
            {state.players.map((player) => <li key={player.id}><strong>{player.name}{player.id === session.playerId ? " (du)" : ""}</strong><span>{player.connected ? "Bereit" : "Verbindung fehlt"}</span></li>)}
            {state.players.length < 2 && <li><span>Freier Platz</span></li>}
          </ul>}
        </>}
        <p className="baintpall-room-status" role="status">{state && `Punkteziel: ${state.target}`}
          {state && (!connected || connectedCount < 2 || !isHost) && " · "}
          {!connected ? "Verbindung wird aufgebaut …" : connectedCount < 2 ? "Warte auf die andere Person …"
            : !isHost ? "Die Raumleitung startet die Runde." : null}</p>
        {isHost && <button className="baintpall-primary" type="button" disabled={!connected || connectedCount !== 2} onClick={() => {
          setShot(null);
          setError("");
          send({ type: "start" });
        }}>{state?.phase === "finished" ? "Neue Runde" : "Runde starten"}<ArrowRight aria-hidden="true" /></button>}
        <button className="baintpall-leave" type="button" onClick={leaveRoom}><ArrowLeft aria-hidden="true" />Raum verlassen</button>
      </section>}
    </div>
  </main>;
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
            <span><strong>{lobby.hostName}</strong><small>{lobby.code} · {lobby.playerCount} von 2 Plätzen belegt</small></span>
            <ArrowRight aria-hidden="true" />
          </button>
        </li>)}
      </ul>
      : <p role="status">{result.status === "loading" ? "Lobbys werden geladen …"
        : result.status === "unavailable" ? "Die Lobby-Liste ist gerade nicht erreichbar. Du kannst per Raumcode beitreten."
          : "Gerade sind keine Lobbys offen."}</p>}
  </section>;
}

function Scoreboard({ state, playerId }: { state: BaintpallState; playerId: string }) {
  const first = state.players.find((player) => player.id === playerId);
  const second = state.players.find((player) => player.id !== playerId);
  return <div className="baintpall-scoreboard" aria-label={`Punktestand. Ziel: ${state.target}`}>
    {[first, second].map((player) => player && <div key={player.id} data-testid="baintpall-score" data-player-id={player.id}>
      <span className={player.id === state.players[0]?.id ? "baintpall-side-one" : "baintpall-side-two"}>{player.name}{player.id === playerId ? " (du)" : ""}</span>
      <strong>{player.score}</strong>
    </div>)}
  </div>;
}
