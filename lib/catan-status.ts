import { isTradeRecipient, mapVoteProgress, type CatanView } from "./catan";

export function catanTurnStatus(game: CatanView, { choosingBuild = false } = {}): string {
  const active = game.players[game.currentPlayer];
  const viewer = game.me?.id;
  const own = active.id === viewer;

  if (game.phase === "map_vote") {
    if (mapVoteProgress(game).tied) return viewer === game.mapVote?.hostPlayerId
      ? "Gleichstand · Du entscheidest" : "Gleichstand · Spielleitung entscheidet";
    if (!viewer) return "Die Spielenden stimmen über die Insel ab.";
    return Object.hasOwn(game.mapVote?.votes ?? {}, viewer)
      ? "Stimme abgegeben · Warte auf weitere Stimmen" : "Stimme über die Insel ab.";
  }
  if (game.phase === "finished") return "Hat die Partie gewonnen!";
  if (game.pendingCheat) return "Hat gemogelt.";
  const last = game.notifications?.at(-1);
  if (last?.kind === "cheat_caught" && last.id === game.sequence) return "Wurde beim Mogeln erwischt.";
  if (choosingBuild && game.phase === "main") return "Bauplatz wählen.";

  const discardCount = viewer && game.phase === "discard" ? game.discards[viewer] ?? 0 : 0;
  const discardPrompt = discardCount ? `Gib ${discardCount} ${discardCount === 1 ? "Rohstoffkarte" : "Rohstoffkarten"} ab.` : null;
  if (discardPrompt && !own) return discardPrompt;

  const latest = game.log.findLast(({ status }) => status?.playerId === active.id && status.turn === game.turn && status.phase === game.phase);
  if (latest?.status) return latest.status.text;
  if (discardPrompt) return discardPrompt;

  switch (game.phase) {
    case "setup_settlement": return own ? "Setze eine Siedlung." : "Setzt eine Siedlung.";
    case "setup_road": return own ? "Setze eine Straße." : "Setzt eine Straße.";
    case "roll": return own ? "Jetzt würfeln." : "Muss würfeln.";
    case "main": {
      if (viewer && isTradeRecipient(game.trade, viewer)) return "Handelsangebot offen.";
      if (viewer && game.trade?.fromId === viewer) return "Dein Handelsangebot ist offen.";
      if (game.dice) return `Hat eine ${game.dice[0] + game.dice[1]} gewürfelt.`;
      return own ? "Bauen oder handeln." : "Kann bauen oder handeln.";
    }
    case "discard": return "Rohstoffe werden abgegeben.";
    case "robber": return own ? "Räuberfeld wählen." : "Muss den Räuber versetzen.";
    case "steal": return own ? "Person zum Bestehlen wählen." : "Wählt eine Person zum Bestehlen.";
    case "free_roads": return own ? "Kostenlose Straßen setzen." : "Platziert kostenlose Straßen.";
  }
}
