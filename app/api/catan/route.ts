import { ensureSchema, getD1 } from "../../../db";
import { acceptsJson, catanSeatOwner, currentAccountId } from "../../../lib/account-server";
import { catanWin, saveCatanLobby, type CatanWin } from "../../../lib/catan-lobby-server";
import { CATAN_TURN_SECONDS } from "../../../lib/catan-live";
import { catanOnlineState, onlineRules, resetOnlineRound, updateCatanClock } from "../../../lib/catan-online-server";
import { CATAN_LOBBY_RETENTION_MS, listCatanSeats, resumeCatanSeat } from "../../../lib/catan-resume-server";
import { applyCatanAction, createCatanGame, DEFAULT_TARGET_POINTS, isCatanPlayerColor, randomIndex, validateTargetPoints, type CatanAction } from "../../../lib/catan";
import { authenticateCatanRequest as authenticate, catanLobbyGame as gameOf, catanLobbyIslandSize, catanLobbyIslandTier, catanLobbyMembers as members, catanLobbyMode as modeOf, catanLobbyOverview, catanLobbySpectatorView, catanLobbyView as view, catanTokenDigest as digest, readActiveCatanLobby, type CatanLobby as Lobby, type CatanLobbyMember } from "../../../lib/catan-lobby-server";
import { listLiveCatanRounds, liveCatanRound, publishCatanLobby, type CatanRoundCandidate } from "../../../lib/catan-live-server";
import { DEFAULT_CATAN_MAP_THEME, isCatanMapTheme } from "../../../lib/catan-map-theme";
import { CATAN_MAX_PLAYERS, CATAN_PLAYER_TIERS, catanLobbyPlayerLimits, isCatanPlayerMode } from "../../../lib/catan-player-count";
import { isCatanTimeOfDay } from "../../../lib/catan-time-of-day";

export const runtime = "edge";
const reply = (data: unknown, status = 200, cookie?: string | null) => Response.json(data, {
  status, headers: { "Cache-Control": "no-store", ...(cookie && { "Set-Cookie": cookie }) },
});
const fail = (error: string, status = 400) => reply({ error }, status);
const clean = (value: unknown, max: number) => typeof value === "string" ? value.normalize("NFKC").trim().replace(/\s+/g, " ").slice(0, max) : "";
const normalize = (value: string) => value.toLocaleLowerCase("de");
function readLobby(id: string, request?: Request) {
  const auth = request?.headers.get("authorization");
  return readActiveCatanLobby(id, getD1(), publishCatanLobby, auth?.startsWith("Bearer ") ? auth.slice(7) : undefined);
}
function token() { return Array.from(crypto.getRandomValues(new Uint8Array(32)), (byte) => byte.toString(16).padStart(2, "0")).join(""); }
const DISCOVERY_WINDOW = 15 * 60 * 1000;
const ACCOUNT_EXISTS = "EXISTS (SELECT 1 FROM accounts WHERE id = ?)";
async function saveColorPreference(lobby: Lobby, me: CatanLobbyMember, preferredColor: number | undefined) {
  // Updating one member's wish can be retried against the latest waiting lobby.
  for (let attempt = 0; attempt < CATAN_MAX_PLAYERS; attempt++) {
    const seats = members(lobby);
    const member = seats.find((seat) => seat.id === me.id && seat.tokenHash === me.tokenHash);
    if (!member) return fail("Du bist nicht in dieser Lobby angemeldet.", 401);
    if (lobby.game) return fail("Die Partie hat begonnen. Die Spielerfarben stehen fest.", 409);
    if (member.preferredColor === preferredColor) return reply({ state: view(lobby, member) });

    member.preferredColor = preferredColor;
    lobby.members = JSON.stringify(seats);
    if (await saveCatanLobby(getD1(), lobby)) {
      lobby.revision++;
      await publishCatanLobby(lobby);
      return reply({ state: view(lobby, member) });
    }
    const latest = await readLobby(lobby.id);
    if (!latest) return fail("Diese Lobby gibt es nicht mehr.", 404);
    lobby = latest;
  }
  return fail("Die Lobby wurde gerade geändert. Bitte wähle deine Wunschfarbe erneut.", 409);
}
// Only independent decisions on the very same round can survive revision conflicts.
async function saveDecision(lobby: Lobby, me: CatanLobbyMember, action: "ready" | "abortVote", body: Record<string, unknown>) {
  const abort = action === "abortVote";
  if (typeof body.vote !== "boolean") return fail("Wähle eine gültige Antwort.");
  for (let attempt = 0; attempt < CATAN_MAX_PLAYERS; attempt++) {
    const seats = members(lobby);
    if (!seats.some(s => s.id === me.id && s.tokenHash === me.tokenHash)) return fail("Dein Platz ist nicht mehr verfügbar.", 401);
    const game = gameOf(lobby);
    const rules = onlineRules(lobby);
    const staleReady = typeof body.revision !== "number" || body.revision < (rules.readySince ?? 1) || body.revision > lobby.revision;
    if (abort ? !game || game.phase === "finished" || game.id !== body.gameId : game || staleReady) {
      return fail("Die Partie oder die Einstellungen haben sich geändert. Bitte prüfe deine Auswahl.", 409);
    }
    const key = abort ? "abortVotes" : "readyIds";
    const ids = new Set(rules[key]);
    if (ids.has(me.id) === body.vote) return reply({ state: view(lobby, me) });
    if (body.vote) ids.add(me.id);
    else ids.delete(me.id);
    rules[key] = [...ids];
    lobby.online = JSON.stringify(rules);
    if (abort && ids.size > seats.length / 2) {
      lobby.game = null;
      lobby.spectators_allowed = 0;
      lobby.online = resetOnlineRound(rules, lobby.revision + 1);
    }
    if (await saveCatanLobby(getD1(), lobby)) {
      lobby.revision++;
      await publishCatanLobby(lobby);
      return reply({ state: view(lobby, me) });
    }
    const latest = await readLobby(lobby.id);
    if (!latest) return fail("Diese Lobby gibt es nicht mehr.", 404);
    lobby = latest;
  }
  return fail("Die Lobby hat sich geändert. Bitte stimme erneut ab.", 409);
}
async function rateLimit(request: Request, action: string) {
  const ip = request.headers.get("cf-connecting-ip") ?? request.headers.get("x-forwarded-for")?.split(",")[0] ?? "local";
  const key = await digest(`catan|${ip}|${action}|${Math.floor(Date.now() / 600000)}`);
  const row = await getD1().prepare("INSERT INTO rate_limits (key, count, expires_at) VALUES (?, 1, ?) ON CONFLICT(key) DO UPDATE SET count = count + 1 RETURNING count")
    .bind(key, Date.now() + 660000).first<{ count: number }>();
  return (row?.count ?? 31) <= 30;
}
function errorResponse() {
  console.error("Catan request failed");
  return fail("Die Verbindung zur Spiellobby ist gerade unterbrochen. Bitte versuche es erneut.", 503);
}

async function avatarReply(request: Request, avatars: Record<string, string>) {
  const body = JSON.stringify({ avatars });
  const headers = { "Cache-Control": "private, no-store", ETag: `"${await digest(body)}"` };
  if (request.headers.get("if-none-match") === headers.ETag) return new Response(null, { status: 304, headers });
  return new Response(body, { headers: { ...headers, "Content-Type": "application/json" } });
}

// Photos are read separately so neither a game snapshot nor the live channel retains them.
async function avatarResponse(request: Request, lobby: Lobby, access: { visible: { id: string }[] } | { me: CatanLobbyMember }) {
  const visible = "visible" in access ? new Set(access.visible.map(player => player.id)) : null;
  const seats = members(lobby).flatMap(({ id, owner }) =>
    owner && "accountId" in owner && (!visible || visible.has(id)) ? [[id, owner.accountId]] : []);
  if (!seats.length) return avatarReply(request, {});

  // A seat token alone cannot expose an unpublished photo, even to its holder.
  let ownSeat: string | null = null;
  if ("me" in access) {
    const { owner, id } = access.me;
    if (owner && "accountId" in owner && owner.accountId === await currentAccountId(request)) ownSeat = id;
  }
  const { results } = await getD1().prepare(`
    WITH seats(seat_id, account_id) AS (VALUES ${seats.map(() => "(?, ?)").join(", ")})
    SELECT seats.seat_id, accounts.avatar FROM seats
    JOIN accounts ON accounts.id = seats.account_id
    LEFT JOIN account_catan_photos photos ON photos.account_id = accounts.id
    WHERE accounts.avatar IS NOT NULL AND (photos.account_id IS NOT NULL OR seats.seat_id = ?)
    ORDER BY seats.seat_id
  `).bind(...seats.flat(), ownSeat).all<{ seat_id: string; avatar: string }>();
  return avatarReply(request, Object.fromEntries(results.map(row => [row.seat_id, row.avatar])));
}

export async function GET(request: Request) {
  try {
    const url = new URL(request.url);
    if (url.searchParams.get("clock") === "1") return reply({ serverNow: Date.now() });
    if (url.searchParams.get("mine") === "1") {
      await ensureSchema();
      return await listCatanSeats(request);
    }
    if (url.searchParams.get("nearby") === "1") {
      await ensureSchema();
      const db = getD1();
      const waiting = db.prepare(`
        WITH waiting AS (
          SELECT id, name, created_at, json_array_length(members) AS player_count,
            CASE player_mode WHEN 'auto' THEN ? WHEN '5-6' THEN ? WHEN '7-8' THEN ? ELSE ? END AS capacity
          FROM catan_lobbies WHERE discoverable = 1 AND game IS NULL AND updated_at > ?
        )
        SELECT id, name, player_count, capacity FROM waiting
        WHERE player_count > 0 AND player_count < capacity ORDER BY created_at DESC, id
      `).bind(CATAN_MAX_PLAYERS, CATAN_PLAYER_TIERS["5-6"].max, CATAN_PLAYER_TIERS["7-8"].max, CATAN_PLAYER_TIERS["3-4"].max, Date.now() - DISCOVERY_WINDOW);
      const running = db.prepare(`
        SELECT id AS lobbyId, name, revision, json_extract(game, '$.id') AS id,
          json_extract(game, '$.winner') AS winner,
          json_extract(game, '$.phase') AS phase, json_extract(game, '$.turn') AS turn,
          json_array_length(game, '$.players') AS playerCount
        FROM catan_lobbies
        WHERE discoverable = 1 AND spectators_allowed = 1 AND game IS NOT NULL AND updated_at >= ? AND json_valid(game)
          AND json_extract(game, '$.phase') <> 'finished'
        ORDER BY updated_at DESC
      `).bind(Date.now() - CATAN_LOBBY_RETENTION_MS);
      // Read both lists in one transaction so a start moves the lobby between them atomically.
      const [lobbies, candidates] = await db.batch([waiting, running]);
      const rounds = await listLiveCatanRounds(candidates.results as CatanRoundCandidate[]);
      return reply({ lobbies: lobbies.results ?? [], rounds });
    }
    const avatars = url.searchParams.get("avatars") === "1";
    const overview = url.searchParams.get("overview") === "1";
    const roundId = url.searchParams.get("spectate");
    const code = clean(url.searchParams.get("lobby"), 40);
    if (!code) return fail("Der Lobbycode fehlt.");
    const publicRead = overview || roundId !== null;
    const id = publicRead ? code.toUpperCase() : code;
    if (publicRead && !/^[A-Z0-9]{6}$/.test(id)) return fail("Der Lobbycode ist ungültig.");
    if (roundId === "") return fail("Die Partie fehlt.");
    await ensureSchema();
    const lobby = await readLobby(id, publicRead || avatars || url.searchParams.has("peek") ? undefined : request); if (!lobby) return fail("Diese Lobby gibt es nicht mehr.", 404);
    if (roundId !== null) {
      const state = catanLobbySpectatorView(lobby, roundId);
      if (!state) return fail("Diese Partie ist nicht mehr verfügbar.", 404);
      return avatars ? await avatarResponse(request, lobby, { visible: state.game.players }) : reply(state);
    }
    if (overview) {
      const game = lobby.spectators_allowed === 1 ? gameOf(lobby) : null;
      const round = game && await liveCatanRound({
        lobbyId: lobby.id, name: lobby.name, revision: lobby.revision,
        id: game.id, phase: game.phase, winner: game.winner, turn: game.turn, playerCount: game.players.length,
      });
      const state = catanLobbyOverview(lobby, round);
      return avatars ? await avatarResponse(request, lobby, { visible: state.members }) : reply(state);
    }
    const me = await authenticate(request, lobby); if (!me) return fail("Bitte tritt der Lobby erneut bei.", 401);
    if (avatars) return await avatarResponse(request, lobby, { me });
    if (url.searchParams.get("since") === String(lobby.revision)) {
      const serverNow = Date.now();
      const online = catanOnlineState(lobby, members(lobby).map(member => member.id), gameOf(lobby), serverNow);
      return reply({ revision: lobby.revision, serverNow, online });
    }
    return reply(view(lobby, me));
  } catch { return errorResponse(); }
}

export async function POST(request: Request) {
  let body: Record<string, unknown>;
  try {
    const raw = await request.text();
    if (raw.length > 12000) return fail("Die Anfrage ist zu groß.", 413);
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return fail("Ungültige Anfrage.");
    body = parsed;
  } catch { return fail("Ungültige Anfrage."); }
  try {
    await ensureSchema();
    const action = body.action;
    if (action === "resume") {
      if (!await rateLimit(request, action)) return fail("Zu viele Versuche. Bitte warte kurz.", 429);
      return await resumeCatanSeat(request, clean(body.lobbyId, 40));
    }
    if (action === "create" || action === "join") {
      if (!acceptsJson(request)) return fail("Ungültige Anfrage.", 403);
      if (!await rateLimit(request, action)) return fail("Zu viele Versuche. Bitte warte kurz.", 429);
      const name = clean(body.playerName, 24); if (!name) return fail("Bitte gib deinen Namen ein.");
      const preferredColor = body.preferredColor ?? undefined;
      if (preferredColor !== undefined && !isCatanPlayerColor(preferredColor)) return fail("Wähle eine gültige Wunschfarbe.");
      const { owner, setCookie } = await catanSeatOwner(request);
      const accountId = "accountId" in owner ? owner.accountId : undefined;
      const secret = token(); const member = { id: crypto.randomUUID(), name, tokenHash: await digest(secret), preferredColor, owner };
      if (action === "create") {
        const lobbyName = clean(body.name, 32); if (lobbyName.length < 2) return fail("Der Gruppenname braucht mindestens zwei Zeichen.");
        let points: number;
        try { points = validateTargetPoints(body.targetPoints ?? DEFAULT_TARGET_POINTS); } catch (e) { return fail((e as Error).message); }
        await getD1().prepare("DELETE FROM catan_lobbies WHERE updated_at < ?").bind(Date.now() - CATAN_LOBBY_RETENTION_MS).run();
        const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
        const id = Array.from({ length: 6 }, () => alphabet[randomIndex(alphabet.length)]).join("");
        const existing = await getD1().prepare("SELECT id FROM catan_lobbies WHERE normalized_name = ?").bind(normalize(lobbyName)).first();
        if (existing) return fail("Dieser Gruppenname ist schon vergeben.", 409);
        try {
          const created = await getD1().prepare("INSERT INTO catan_lobbies (id, name, normalized_name, host_player_id, target_points, members, presence, discoverable, revision, created_at, updated_at, player_mode, map_theme) SELECT ?, ?, ?, ?, ?, ?, ?, 1, 1, ?, ?, 'auto', ?"
            + (accountId ? " WHERE " + ACCOUNT_EXISTS : ""))
            .bind(id, lobbyName, normalize(lobbyName), member.id, points, JSON.stringify([member]), JSON.stringify({ [member.id]: Date.now() }), Date.now(), Date.now(), DEFAULT_CATAN_MAP_THEME, ...(accountId ? [accountId] : [])).run();
          if (!created.meta.changes) return fail("Dein Konto ist nicht mehr verfügbar. Bitte lade die Seite neu.", 409);
        } catch (e) {
          if (String(e).includes("UNIQUE")) return fail("Dieser Gruppenname ist inzwischen vergeben. Bitte wähle einen anderen.", 409);
          throw e;
        }
        const created = (await readLobby(id))!;
        await publishCatanLobby(created);
        return reply({ session: { lobbyId: id, token: secret }, state: view(created, member) }, 200, setCookie);
      }
      const code = clean(body.code, 40);
      let lobby = await getD1().prepare("SELECT * FROM catan_lobbies WHERE id = ? OR normalized_name = ?").bind(code.toUpperCase(), normalize(code)).first<Lobby>();
      // Retry against the same lobby ID after a competing join or settings change.
      // A single request still counts once against the network's join limit.
      for (let attempt = 0; lobby && attempt < CATAN_MAX_PLAYERS; attempt++) {
        if (lobby.game) return fail("Die Partie läuft bereits. Neue Personen können erst in der nächsten Lobby beitreten.", 409);
        const seats = members(lobby);
        const { capacity } = catanLobbyPlayerLimits(modeOf(lobby), seats.length);
        if (seats.length >= capacity) return fail(`Die Lobby ist voll. Es gibt ${capacity} Plätze.`, 409);
        if ("accountId" in owner && seats.some((seat) => seat.owner && "accountId" in seat.owner && seat.owner.accountId === owner.accountId)) {
          return fail("Mit diesem Konto spielst du bereits in der Lobby.", 409);
        }
        if (seats.some((p) => normalize(p.name) === normalize(name))) return fail("Dieser Name ist in der Lobby schon vergeben.", 409);
        lobby.members = JSON.stringify([...seats, member]);
        if (await saveCatanLobby(getD1(), lobby, { joiningAccount: accountId, presencePatch: { [member.id]: Date.now() } })) {
          lobby.revision++;
          await publishCatanLobby(lobby);
          return reply({ session: { lobbyId: lobby.id, token: secret }, state: view(lobby, member) }, 200, setCookie);
        }
        const latest = await readLobby(lobby.id);
        if (accountId && latest?.revision === lobby.revision) return fail("Dein Konto ist nicht mehr verfügbar. Bitte lade die Seite neu.", 409);
        lobby = latest;
      }
      if (!lobby) return fail("Keine Lobby mit diesem Code oder Gruppennamen gefunden.", 404);
      return fail("Die Lobby wurde gerade geändert. Bitte tritt erneut bei.", 409);
    }
    const lobby = await readLobby(clean(body.lobbyId, 40), request); if (!lobby) return fail("Diese Lobby gibt es nicht mehr.", 404);
    const me = await authenticate(request, lobby); if (!me) return fail("Du bist nicht in dieser Lobby angemeldet.", 401);
    if (action === "color") {
      const color = body.preferredColor;
      if (color !== null && !isCatanPlayerColor(color)) return fail("Wähle eine gültige Wunschfarbe.");
      return await saveColorPreference(lobby, me, color ?? undefined);
    }
    if (action === "ready" || action === "abortVote") {
      return await saveDecision(lobby, me, action, body);
    }
    if (body.revision !== lobby.revision) return fail("Der Spielstand hat sich geändert. Er wurde neu geladen; bitte wähle deinen Zug erneut.", 409);
    const isHost = me.id === lobby.host_player_id; const game = gameOf(lobby);
    let win: CatanWin | undefined;
    let presencePatch: Record<string, null> | undefined;
    const rules = onlineRules(lobby);
    if (["settings", "start", "reset", "remove"].includes(String(action)) && !isHost) return fail("Das kann nur die Spielleitung tun.", 403);
    if (action === "rename") {
      if (game) return fail("Den Rundennamen kannst du vor der nächsten Partie ändern.", 409);
      const name = clean(body.playerName, 24);
      if (!name) return fail("Bitte gib deinen Namen ein.");
      const seats = members(lobby);
      if (seats.some((seat) => seat.id !== me.id && normalize(seat.name) === normalize(name))) return fail("Dieser Name ist in der Lobby schon vergeben.", 409);
      me.name = name;
      lobby.members = JSON.stringify(seats.map((seat) => seat.id === me.id ? me : seat));
    } else if (action === "settings") {
      if (body.turnSeconds !== undefined || body.substitute !== undefined) {
        if (game) return fail("Zugzeit und Vertretung können nur vor der Partie geändert werden.");
        if (body.turnSeconds !== undefined) {
          if (!CATAN_TURN_SECONDS.some(seconds => seconds === body.turnSeconds)) return fail("Ungültige Zugzeit.");
          rules.turnSeconds = Number(body.turnSeconds);
        }
        if (body.substitute !== undefined) {
          if (typeof body.substitute !== "boolean") return fail("Ungültige Bot-Einstellung.");
          rules.substitute = body.substitute;
        }
      }
      if (!game) lobby.online = resetOnlineRound(rules, lobby.revision + 1);
      if (typeof body.discoverable === "boolean") lobby.discoverable = body.discoverable ? 1 : 0;
      if (body.spectatorsAllowed !== undefined) {
        if (typeof body.spectatorsAllowed !== "boolean") return fail("Ungültige Zuschauerfreigabe.");
        if (game?.phase === "finished" && body.spectatorsAllowed) return fail("Diese Partie ist beendet.");
        lobby.spectators_allowed = body.spectatorsAllowed ? 1 : 0;
      }
      if (body.targetPoints !== undefined) {
        if (game) return fail("Die Siegpunktzahl bleibt während einer Partie fest.");
        try { lobby.target_points = validateTargetPoints(body.targetPoints); } catch (e) { return fail((e as Error).message); }
      }
      if (body.playerMode !== undefined) {
        if (game) return fail("Die Größenstufe bleibt während einer Partie fest.");
        if (!isCatanPlayerMode(body.playerMode)) return fail("Wähle eine gültige Größenstufe.");
        const count = members(lobby).length;
        if (count > catanLobbyPlayerLimits(body.playerMode, count).capacity) return fail("Für diese Größenstufe sind schon zu viele Personen in der Lobby.");
        lobby.player_mode = body.playerMode;
      }
      if (body.islandSize !== undefined) {
        if (game) return fail("Die Inselgröße bleibt während einer Partie fest.");
        if (!isCatanPlayerMode(body.islandSize)) return fail("Wähle eine gültige Inselgröße.");
        lobby.island_size = body.islandSize;
      }
      if (body.mapTheme !== undefined) {
        if (!isCatanMapTheme(body.mapTheme)) return fail("Wähle ein gültiges Kartendesign.");
        lobby.map_theme = body.mapTheme;
      }
      if (body.timeOfDay !== undefined) {
        if (!isCatanTimeOfDay(body.timeOfDay)) return fail("Wähle eine gültige Tageszeit.");
        lobby.time_of_day = body.timeOfDay;
      }
      if (body.turnSeconds === undefined && body.substitute === undefined && body.targetPoints === undefined && body.playerMode === undefined && body.islandSize === undefined && body.mapTheme === undefined && body.timeOfDay === undefined && typeof body.discoverable !== "boolean" && body.spectatorsAllowed === undefined) return fail("Keine Einstellung übergeben.");
    } else if (action === "start") {
      if (game) return fail("Diese Partie wurde schon gestartet.");
      const seats = members(lobby);
      const { tier, minPlayers, maxPlayers } = catanLobbyPlayerLimits(modeOf(lobby), seats.length);
      if (seats.length < minPlayers || seats.length > maxPlayers) return fail(`Diese Größenstufe ist für ${minPlayers} bis ${maxPlayers} Personen.`);
      try {
        const colorPreferences = new Map(seats.map((seat) => [seat.id, seat.preferredColor]));
        const islandTier = catanLobbyIslandTier(catanLobbyIslandSize(lobby), tier);
        const started = createCatanGame(seats, lobby.target_points, randomIndex, lobby.host_player_id, tier, colorPreferences, islandTier);
        updateCatanClock(rules, null, started);
        lobby.online = JSON.stringify(rules);
        lobby.game = JSON.stringify(started);
      } catch (e) { return fail((e as Error).message); }
    } else if (action === "move") {
      if (!game) return fail("Startet zuerst eine Partie.");
      try {
        const next = applyCatanAction(game, me.id, body.move as CatanAction);
        if (next.sequence === game.sequence) return reply({ state: view(lobby, me) });
        win = catanWin(lobby, next);
        updateCatanClock(rules, game, next);
        lobby.online = JSON.stringify(rules);
        lobby.game = JSON.stringify(next);
      } catch (e) { return fail(e instanceof Error ? e.message : "Ungültiger Spielzug."); }
    } else if (action === "reset") {
      if (!game || game.phase !== "finished") return fail("Die laufende Partie muss zuerst beendet werden.");
      lobby.game = null;
      lobby.online = resetOnlineRound(rules, lobby.revision + 1);
      lobby.spectators_allowed = 0;
    } else if (action === "leave" || action === "remove") {
      if (game) return fail("Während einer Partie bleiben die Plätze erhalten. Du kannst später mit diesem Gerät weiterspielen.");
      const id = action === "leave" ? me.id : clean(body.playerId, 40);
      if (action === "remove" && id === me.id) return fail("Nutze „Lobby verlassen“, um selbst zu gehen.");
      const seats = members(lobby).filter((p) => p.id !== id);
      if (!seats.length) {
        const deleted = await getD1().prepare("DELETE FROM catan_lobbies WHERE id = ? AND revision = ?").bind(lobby.id, lobby.revision).run();
        if (deleted.meta.changes !== 1) return fail("Die Lobby wurde inzwischen geändert.", 409);
        await publishCatanLobby(null, { id: lobby.id, revision: lobby.revision + 1 });
        return reply({ left: true });
      }
      lobby.members = JSON.stringify(seats);
      presencePatch = { [id]: null };
      rules.readyIds = rules.readyIds.filter(seatId => seatId !== id);
      lobby.online = JSON.stringify(rules);
      if (!seats.some((p) => p.id === lobby.host_player_id)) {
        lobby.host_player_id = seats[0].id;
        lobby.spectators_allowed = 0;
      }
    } else return fail("Unbekannte Aktion.");
    if (!await saveCatanLobby(getD1(), lobby, { win, presencePatch })) return fail("Ein anderer Zug war schneller. Der aktuelle Spielstand wird geladen.", 409);
    lobby.revision++;
    await publishCatanLobby(lobby);
    return action === "leave" ? reply({ left: true }) : reply({ state: view(lobby, me) });
  } catch { return errorResponse(); }
}
