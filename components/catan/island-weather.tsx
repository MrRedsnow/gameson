"use client";

import { memo, useEffect, useId, useState, type CSSProperties } from "react";
import { islandWeatherAt, weatherParticles } from "@/lib/catan-weather";

type WeatherFrame = ReturnType<typeof islandWeatherAt>;
type WeatherProps = { gameId: string; winter: boolean; night: boolean; serverOffsetMs?: number };

const Precipitation = memo(function Precipitation({ near, snow }: { near: boolean; snow: boolean }) {
  const id = useId();
  const { width, height, drops } = weatherParticles(near, snow);
  return <svg className={near ? "is-near" : "is-far"} style={{ "--tile-height": height + "px" } as CSSProperties}>
    <defs>
      <linearGradient id={id + "-streak"} x2="0" y2="1">
        <stop stopColor="#b6def2" stopOpacity="0" />
        <stop offset=".8" stopColor="#d2ebff" />
        <stop offset="1" stopColor="#f4fbff" />
      </linearGradient>
      <pattern id={id} width={width} height={height} patternUnits="userSpaceOnUse">
        {drops.map(({ x, y, length, radius, opacity }, i) => snow
          ? <circle key={i} cx={x} cy={y} r={radius} fill="#f3fbff" opacity={opacity} />
          : <rect key={i} x={x} y={y} width={radius} height={length} rx={radius / 2} fill={`url(#${id}-streak)`} opacity={opacity} />)}
      </pattern>
    </defs>
    <rect width="100%" height="100%" fill={`url(#${id})`} />
  </svg>;
});

function WeatherSky({ gameId, winter, night, serverOffsetMs = 0 }: WeatherProps) {
  const [frame, setFrame] = useState<WeatherFrame | null>(null);
  useEffect(() => {
    const motion = window.matchMedia("(prefers-reduced-motion: reduce)");
    let timer: number;
    function update() {
      window.clearTimeout(timer);
      if (document.hidden || motion.matches) { setFrame(null); return; }
      const next = islandWeatherAt(gameId, Date.now() + serverOffsetMs, winter, night);
      // A new server clock sample can adjust the timer but must not advance
      // an already running CSS animation by its elapsed time a second time.
      setFrame(previous => previous?.kind === next.kind && previous.mirror === next.mirror ? previous : next);
      // The compositor handles all movement. Wake only at phase boundaries.
      timer = window.setTimeout(update, next.duration - next.elapsed);
    }
    update();
    motion.addEventListener("change", update);
    document.addEventListener("visibilitychange", update);
    return () => {
      window.clearTimeout(timer);
      motion.removeEventListener("change", update);
      document.removeEventListener("visibilitychange", update);
    };
  }, [gameId, winter, night, serverOffsetMs]);

  if (!frame || frame.kind === "clear") return null;
  const light = frame.kind === "sun" || frame.kind === "moon";
  const storm = frame.kind === "storm" || frame.kind === "blizzard";
  return <div key={frame.kind} aria-hidden="true" className="catan-weather" data-weather={frame.kind}
    data-night={night || undefined} data-mirror={frame.mirror || undefined}
    style={{ "--weather-period": frame.duration + "ms", "--weather-delay": -frame.elapsed + "ms" } as CSSProperties}>
    <div className="catan-weather-sky">
      {light ? <div className="catan-weather-rays" /> : <>
        <div className="catan-weather-rain">
          <Precipitation near={false} snow={winter} /><Precipitation near snow={winter} />
        </div>
        {storm && <div className="catan-weather-glow" />}
      </>}
    </div>
  </div>;
}

export const IslandWeather = memo(function IslandWeather({ active, ...props }: WeatherProps & { active: boolean }) {
  return active ? <WeatherSky {...props} /> : null;
});
