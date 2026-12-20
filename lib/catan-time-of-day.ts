export const CATAN_TIMES_OF_DAY = ["auto", "morning", "noon", "evening", "night"] as const;
export type CatanTimeOfDay = typeof CATAN_TIMES_OF_DAY[number];
export type IslandTime = Exclude<CatanTimeOfDay, "auto">;
export const DEFAULT_CATAN_TIME_OF_DAY: CatanTimeOfDay = "auto";
export const CATAN_TIME_OF_DAY_HELP = "Die Tageszeit wechselt automatisch um 5, 10, 17 und 21 Uhr Berliner Zeit.";
export const CATAN_TIME_OF_DAY_LABELS: Record<CatanTimeOfDay, string> = {
  auto: "Nach Uhrzeit",
  morning: "Morgens",
  noon: "Mittags",
  evening: "Abends",
  night: "Nachts",
};

export function isCatanTimeOfDay(value: unknown): value is CatanTimeOfDay {
  return CATAN_TIMES_OF_DAY.some(time => time === value);
}

// Sample on receipt, before a long lobby wait or a later switch to 3D.
export function withServerOffset<T extends { serverNow: number }>(snapshot: T) {
  const serverOffsetMs = Number.isFinite(snapshot.serverNow) ? snapshot.serverNow - Date.now() : undefined;
  return { ...snapshot, serverOffsetMs };
}

// Use one civil clock for every seat, including spectators in other zones.
// The server supplies the instant, Intl handles summer and winter time.
let berlinHour: Intl.DateTimeFormat | undefined;
export function resolveIslandTime(choice: CatanTimeOfDay, now: number): IslandTime {
  if (choice !== "auto") return choice;
  berlinHour ??= new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/Berlin", hour: "2-digit", hourCycle: "h23" });
  const hour = Number(berlinHour.format(now));
  if (hour < 5 || hour >= 21) return "night";
  if (hour < 10) return "morning";
  return hour < 17 ? "noon" : "evening";
}
