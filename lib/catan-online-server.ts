import { applyCatanAction, settleCatanCheat, type CatanGame } from "./catan";
import { CATAN_PATCH_READ_SECONDS, type CatanOnlineState } from "./catan-live";
import type { CatanLobby } from "./catan-lobby-server";
import { CATAN_ABSENT_MS, CATAN_ONLINE_MS, lastSeen } from "./catan-presence-server";
import { catanRequiredActors, catanSubstituteAction } from "./catan-substitute";

type OnlineRules = {
  turnSeconds: number; substitute: boolean; readyIds: string[]; abortVotes: string[];
  readySince?: number; deadline: number | null; startedAt?: number; nextBotAt?: number; botMoves?: number;
};

export function onlineRules(lobby: CatanLobby): OnlineRules {
  return { turnSeconds: 0, substitute: false, readyIds: [], abortVotes: [], deadline: null, ...JSON.parse(lobby.online ?? "{}") };
}

export function resetOnlineRound(rules: OnlineRules, readySince: number) {
  return JSON.stringify({ readySince, turnSeconds: rules.turnSeconds, substitute: rules.substitute });
}

export function catanOnlineState(lobby: CatanLobby, ids: string[], game: CatanGame | null, now: number): CatanOnlineState {
  const { turnSeconds, substitute, deadline, startedAt, readyIds, abortVotes } = onlineRules(lobby);
  const seen = lastSeen(lobby);
  const playing = game && game.phase !== "finished";
  const onlineIds = ids.filter(id => now - (seen[id] ?? 0) < CATAN_ONLINE_MS);
  return {
    turnSeconds, substitute, deadline: playing ? deadline : null, actors: playing ? catanRequiredActors(game) : [],
    onlineIds, readyIds: game ? [] : readyIds.filter(id => onlineIds.includes(id)),
    botIds: playing && substitute ? ids.filter(id => now - Math.max(startedAt ?? 0, seen[id] ?? 0) >= CATAN_ABSENT_MS) : [],
    abortVotes: playing ? abortVotes : [], abortNeeded: Math.floor(ids.length / 2) + 1,
  };
}

// A trade or an ordinary build never buys a fresh clock. A shared ballot or
// discard has one deadline for all participants, including concurrent replies.
function clockKey(game: CatanGame) {
  if (game.mapVote && game.phase === "map_vote") {
    return game.mapVote.id + (Object.keys(game.mapVote.votes).length === game.players.length ? ":tie" : "");
  }
  if (game.phase.startsWith("setup")) return "setup:" + game.setupIndex;
  return game.turn + (game.phase === "discard" ? ":discard" : ":turn");
}

export function updateCatanClock(rules: OnlineRules, before: CatanGame | null, after: CatanGame, now = Date.now()) {
  if (!before) {
    rules.startedAt = now;
    rules.readyIds = [];
    rules.abortVotes = [];
  }
  if (after.phase === "finished" || !rules.turnSeconds) rules.deadline = null;
  if (!before || clockKey(before) !== clockKey(after)) {
    // A first-time device may still be showing the mandatory update notice.
    const extra = !before && after.phase === "map_vote" ? CATAN_PATCH_READ_SECONDS : 0;
    if (rules.turnSeconds && after.phase !== "finished") rules.deadline = now + (rules.turnSeconds + extra) * 1000;
    rules.botMoves = 0;
  }
}

/** Durable Object alarm and authenticated HTTP fallback share the same schedule. */
export function catanWakeAt(lobby: CatanLobby, game: CatanGame, now = Date.now()): number | null {
  if (game.pendingCheat) return game.pendingCheat.expiresAt;
  if (game.phase === "finished") return null;
  const rules = onlineRules(lobby);
  if (!rules.substitute && !rules.deadline) return null;
  const seen = lastSeen(lobby);
  // Never run an abandoned table indefinitely. The next authenticated read wakes it up.
  if (!game.players.some(p => now - (seen[p.id] ?? 0) < CATAN_ONLINE_MS)) return null;
  let wake = rules.deadline ?? Infinity;
  if (rules.substitute) {
    for (const id of catanRequiredActors(game)) {
      const absentAt = Math.max(seen[id] ?? 0, rules.startedAt ?? 0) + CATAN_ABSENT_MS;
      wake = Math.min(wake, Math.max(absentAt, rules.nextBotAt ?? 0));
    }
  }
  return Number.isFinite(wake) ? wake : null;
}

export function advanceCatanRound(lobby: CatanLobby, original: CatanGame, now = Date.now()) {
  const due = catanWakeAt(lobby, original, now);
  if (due === null || due > now) return original;
  if (original.pendingCheat) return settleCatanCheat(original, now);
  const rules = onlineRules(lobby);
  const seen = lastSeen(lobby);
  let game = original;
  // Give returning players a chance to take over between bot moves. On a
  // timeout finish only the expired task, never the following player's turn.
  for (let step = 0; step < 16; step++) {
    const timeout = rules.deadline !== null && rules.deadline <= now;
    const actor = catanRequiredActors(game).find(id => timeout || (rules.substitute &&
      now - Math.max(seen[id] ?? 0, rules.startedAt ?? 0) >= CATAN_ABSENT_MS));
    if (!actor) break;
    const mode = timeout || (rules.botMoves ?? 0) >= 12 ? "timeout" : "bot";
    const action = catanSubstituteAction(game, actor, mode);
    if (!action) break;
    const next = applyCatanAction(game, actor, action, undefined, now);
    const entry = next.log.find(item => item.id > game.sequence);
    if (entry) entry.text = (timeout ? "Zeit abgelaufen · " : "Vertretung · ") + entry.text;
    if (!timeout) {
      rules.botMoves = (rules.botMoves ?? 0) + 1;
      rules.nextBotAt = now + 1800;
    }
    updateCatanClock(rules, game, next, now);
    game = next;
    if (!timeout || !rules.deadline || rules.deadline > now) break;
  }
  lobby.online = JSON.stringify(rules);
  return game;
}
