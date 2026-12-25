import { ambientRandom } from "./catan-ambient";

export const WEATHER_CYCLE_MS = 10 * 60_000;
const RAIN_MS = 45_000;

// Each game has its own offset. Reloading or switching views never restarts a shower.
export function islandWeatherAt(gameId: string, now: number) {
  const random = ambientRandom("weather:" + gameId);
  const offset = Math.floor(random() * WEATHER_CYCLE_MS);
  const local = Math.max(0, now) + offset;
  const cycle = Math.floor(local / WEATHER_CYCLE_MS);
  const elapsed = local % WEATHER_CYCLE_MS;
  const mirror = (cycle + Number(random() < .5)) % 2 === 0;
  return elapsed < RAIN_MS
    ? { kind: "rain", duration: RAIN_MS, elapsed, mirror } as const
    : { kind: "clear", duration: WEATHER_CYCLE_MS - RAIN_MS, elapsed: elapsed - RAIN_MS, mirror } as const;
}

// Two independent repeat periods keep nearby and distant particles drifting
// past each other. Leave room inside each tile for the longest streak.
export function weatherParticles(near: boolean) {
  const random = ambientRandom("rain:" + near);
  const width = near ? 297 : 231;
  const height = near ? 229 : 183;
  const count = near ? 15 : 19;
  const drops = Array.from({ length: count }, (_, index) => {
    const length = (near ? 11 : 6) * (.7 + random() * .8);
    const radius = (near ? 1.4 : .8) * (.7 + random() * .65);
    const x = (index + random()) * (width - 4) / count + 2;
    const y = 2 + random() * (height - length - 4);
    return { x, y, length, radius, opacity: (.35 + .6 * random()) * (near ? .85 : .65) };
  });
  return { width, height, drops };
}
