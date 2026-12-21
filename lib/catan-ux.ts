import { COSTS, DEVELOPMENT_INFO, RESOURCE_INFO, RESOURCES, legalCities, legalRoads, legalSettlements, type CatanView, type DevCard, type Development, type Resources } from "./catan";

export const CATAN_MENU_PATH = "/catan?menu=1";
export type BuildKind = keyof typeof COSTS;

export function developmentUnavailable(game: CatanView, card: DevCard): string | undefined {
  if (card.type === "victory") return "Zählt bereits zu deinen Siegpunkten.";
  if (game.players[game.currentPlayer].id !== game.me!.id) return "Du kannst Karten in deinem eigenen Zug spielen.";
  if (!["roll", "main"].includes(game.phase)) return "Schließe zuerst deine aktuelle Aufgabe ab.";
  if (game.playedDevelopment) return "Du hast in diesem Zug schon eine Entwicklungskarte gespielt.";
  if (card.boughtOnTurn === game.turn) return "Neu gekauft: ab deinem nächsten Zug spielbar.";
  if (card.type === "road_building" && !legalRoads(game, game.me!.id).length) return "Es gibt keinen freien Platz für eine weitere Straße.";
}

/** Select an older copy first so a newly bought duplicate never hides a playable card. */
export function developmentGroups(game: CatanView) {
  return (Object.keys(DEVELOPMENT_INFO) as Development[]).flatMap((type) => {
    const cards = game.me!.development.filter((card) => card.type === type);
    if (!cards.length) return [];
    const card = cards.find((item) => item.boughtOnTurn < game.turn) ?? cards[0];
    return [{ type, card, count: cards.length, fresh: cards.filter((item) => item.boughtOnTurn === game.turn).length, reason: developmentUnavailable(game, card) }];
  });
}

function resourceShortfall(resources: Resources, cost: Partial<Resources>) {
  const missing = RESOURCES.filter((r) => resources[r] < (cost[r] ?? 0));
  if (!missing.length) return;
  const wanted: Partial<Resources> = {};
  for (const resource of missing) wanted[resource] = cost[resource]! - resources[resource];
  const summary = missing.map((r) => `${wanted[r]} ${RESOURCE_INFO[r].label}`).join(", ");
  return { missing, wanted, summary };
}

export function missingResources(resources: Resources, cost: Partial<Resources>): string | undefined {
  const shortage = resourceShortfall(resources, cost);
  return shortage && `Dir fehlen ${shortage.summary}.`;
}

export function buildPhaseUnavailable(game: CatanView): string | undefined {
  if (game.phase === "finished") return "Die Partie ist beendet.";
  if (game.players[game.currentPlayer].id !== game.me!.id) return "Du kannst in deinem eigenen Zug bauen.";
  if (game.phase === "roll") return "Würfle zuerst.";
  if (game.phase !== "main") return "Schließe zuerst deine aktuelle Aufgabe ab.";
}

/** The reason is shared by the build list and placement validation. */
export function buildAvailability(game: CatanView, kind: BuildKind): { reason?: string; shortage?: ReturnType<typeof resourceShortfall> } {
  const phaseReason = buildPhaseUnavailable(game);
  if (phaseReason) return { reason: phaseReason };
  const me = game.me!;
  const pieces = game.players.find((p) => p.id === me.id)!.pieces;
  if (kind === "development" && !game.deckCount) return { reason: "Der Kartenstapel ist leer." };
  if (kind !== "development" && pieces[kind] >= { road: 15, settlement: 5, city: 4 }[kind]) return { reason: `Keine ${kind === "road" ? "Straßen" : kind === "city" ? "Städte" : "Siedlungen"} mehr im Vorrat.` };
  const shortage = resourceShortfall(me.resources, COSTS[kind]);
  if (shortage) return { reason: `Dir fehlen ${shortage.summary}.`, shortage };
  const positions = kind === "road" ? legalRoads(game, me.id) : kind === "settlement" ? legalSettlements(game, me.id) : kind === "city" ? legalCities(game, me.id) : null;
  if (positions && !positions.length) return { reason: kind === "city" ? "Du brauchst eine eigene Siedlung zum Ausbauen." : "Kein gültiger Bauplatz. Erweitere zuerst dein Straßennetz." };
  return {};
}

export function buildUnavailable(game: CatanView, kind: BuildKind): string | undefined {
  return buildAvailability(game, kind).reason;
}

export function hasBuildOption(game: CatanView) {
  return (Object.keys(COSTS) as BuildKind[]).some((kind) => !buildUnavailable(game, kind));
}

export function buildingPreview(game: CatanView, kind: "road" | "settlement" | "city" | "robber", id: number) {
  const hexIds = kind === "robber" ? [id] : kind === "road" ? game.board.edges[id].hexes : game.board.vertices[id].hexes;
  const fields = hexIds.map((hexId) => game.board.hexes[hexId]).filter((hex) => hex.resource !== "desert").map((hex) => ({
    id: hex.id, resource: hex.resource as keyof Resources, number: hex.number!, blocked: hex.id === game.robberHex,
    combinations: 6 - Math.abs(7 - hex.number!),
  }));
  const harbor = kind === "settlement" || kind === "city" ? game.board.harbors.find((h) => {
    const edge = game.board.edges[h.edge]; return edge.a === id || edge.b === id;
  }) : undefined;
  const port = harbor ? harbor.resource === "any" ? "Hafen: alle Rohstoffe 3:1." : `${RESOURCE_INFO[harbor.resource].label}-Hafen: 2:1.` : "";
  const hint = kind === "road" ? "Eine Straße erschließt Bauplätze; sie liefert selbst keine Rohstoffe."
    : kind === "robber" ? "Dieses Feld liefert keinen Ertrag, solange der Räuber hier steht."
    : `Bei jeder passenden Zahl: ${kind === "city" ? "2" : "1"} Rohstoff${kind === "city" ? "e" : ""} pro Feld.${game.phase === "setup_settlement" && game.setupIndex >= game.players.length ? " Startrohstoffe sofort." : ""}`;
  return { fields, port, hint };
}
