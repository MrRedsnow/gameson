export const CATAN_REACTIONS = ["angry", "smug", "despair", "pleading", "cheer", "love"] as const;
export type CatanReaction = typeof CATAN_REACTIONS[number];
export type CatanReactionEvent = { gameId: string; playerId: string; reaction: CatanReaction };
// Fractions of the board bounds, independent of screen size and camera position.
export type CatanMapPingEvent = { gameId: string; playerId: string; x: number; y: number };

export function isCatanReaction(value: unknown): value is CatanReaction {
  return CATAN_REACTIONS.some(reaction => reaction === value);
}

export function isMapPingCoordinate(value: unknown): value is number {
  return typeof value === "number" && value >= 0 && value <= 1;
}

function eventChannel<T>() {
  const listeners = new Set<(event: T) => void>();
  return {
    receive(event: T) {
      for (const listener of listeners) listener(event);
    },
    subscribe(listener: (event: T) => void) {
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },
  };
}

// Keep transient messages out of the game snapshot and its render cycle.
export function createCatanReactions(
  send: (gameId: string, reaction: CatanReaction) => boolean,
  sendMapPing: (gameId: string, x: number, y: number) => boolean,
) {
  const mapPings = eventChannel<CatanMapPingEvent>();
  return {
    send, ...eventChannel<CatanReactionEvent>(),
    sendMapPing, receiveMapPing: mapPings.receive, subscribeMapPings: mapPings.subscribe,
  };
}
export type CatanReactions = ReturnType<typeof createCatanReactions>;
