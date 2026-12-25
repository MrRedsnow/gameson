export const CATAN_REACTIONS = ["angry", "smug", "despair", "pleading", "cheer", "love"] as const;
export type CatanReaction = typeof CATAN_REACTIONS[number];
export type CatanReactionEvent = { gameId: string; playerId: string; reaction: CatanReaction };

export function isCatanReaction(value: unknown): value is CatanReaction {
  return CATAN_REACTIONS.some(reaction => reaction === value);
}

// Keep transient messages out of the game snapshot and its render cycle.
export function createCatanReactions(send: (gameId: string, reaction: CatanReaction) => boolean) {
  const listeners = new Set<(event: CatanReactionEvent) => void>();
  return {
    send,
    receive(event: CatanReactionEvent) {
      for (const listener of listeners) listener(event);
    },
    subscribe(listener: (event: CatanReactionEvent) => void) {
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },
  };
}
export type CatanReactions = ReturnType<typeof createCatanReactions>;
