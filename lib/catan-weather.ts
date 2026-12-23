import { ambientRandom } from "./catan-ambient";

type Weather = "clear" | "sun" | "rain" | "storm" | "moon" | "snow" | "blizzard";

// Leave clear skies between events. The clock keeps the same weather on a
// reload, when passing the device, or when changing the camera or renderer.
const phases = [
  ["sun", 26], ["clear", 18], ["rain", 25],
  ["clear", 15], ["storm", 22], ["clear", 20],
] as const;
export const WEATHER_CYCLE_MS = phases.reduce((sum, [, seconds]) => sum + seconds * 1000, 0);

export function islandWeatherAt(gameId: string, now: number, winter: boolean, night: boolean) {
  const random = ambientRandom("weather:" + gameId);
  const offset = Math.floor(random() * WEATHER_CYCLE_MS);
  const local = Math.max(0, now) + offset;
  let elapsed = local % WEATHER_CYCLE_MS;
  for (const [phase, seconds] of phases) {
    const duration = seconds * 1000;
    if (elapsed < duration) {
      let kind: Weather = phase;
      if (night && phase === "sun") kind = "moon";
      if (winter && phase === "rain") kind = "snow";
      if (winter && phase === "storm") kind = "blizzard";
      const cycle = Math.floor(local / WEATHER_CYCLE_MS);
      return { kind, duration, elapsed, mirror: (cycle + Number(random() < .5)) % 2 === 0 };
    }
    elapsed -= duration;
  }
  throw new RangeError("Invalid weather time");
}

// Two independent repeat periods keep nearby and distant particles drifting
// past each other. Leave room inside each tile for the longest streak.
export function weatherParticles(near: boolean, snow: boolean) {
  const random = ambientRandom("precipitation:" + near + ":" + snow);
  const width = near ? 297 : 231;
  const height = near ? 229 : 183;
  const count = snow ? (near ? 12 : 14) : (near ? 15 : 19);
  const drops = Array.from({ length: count }, (_, index) => {
    const length = (near ? 11 : 6) * (.7 + random() * .8);
    const radius = (near ? 1.4 : .8) * (.7 + random() * .65);
    const x = (index + random()) * (width - 4) / count + 2;
    const y = 2 + random() * (height - length - 4);
    return { x, y, length, radius, opacity: (.35 + .6 * random()) * (near ? .85 : .65) };
  });
  return { width, height, drops };
}
