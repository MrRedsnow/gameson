"use client";

import { useEffect, useRef } from "react";
import type { Board } from "@/lib/catan";
import { AtmosphereClock } from "@/lib/catan-atmosphere";
import { cargoFrame, cargoRoutes } from "@/lib/catan-cargo";
import type { CatanShipStyle } from "@/lib/catan-rewards";
import { cargoCrate, cargoTrail, cargoVessel } from "./cargo-art";

export function CargoVoyages({ board, shipStyle = "classic", winter, active }: {
  board: Board; shipStyle?: CatanShipStyle; winter: boolean; active: boolean;
}) {
  const group = useRef<SVGGElement>(null);
  const vessel = useRef<SVGGElement>(null);
  const crate = useRef<SVGGElement>(null);
  const trail = useRef<SVGGElement>(null);
  const clock = useRef(new AtmosphereClock());
  useEffect(() => {
    if (!active) return;
    const motion = window.matchMedia("(prefers-reduced-motion: reduce)");
    const time = clock.current;
    let routes: ReturnType<typeof cargoRoutes> | undefined;
    let pending = 0, last = 0;
    function tick(now: number) {
      if (now - last >= 1000 / 24) {
        last = now;
        routes ??= cargoRoutes(board);
        if (!routes.length) return;
        const frame = cargoFrame(routes, time.sample(now, true) / 1000);
        group.current?.setAttribute("opacity", String(frame?.opacity ?? 0));
        if (frame) {
          const { point, yaw, parcel, lift, wake } = frame;
          const rotation = "rotate(" + yaw * 180 / Math.PI + ")";
          vessel.current?.setAttribute("transform", "translate(" + point.x + " " + point.y + ") " + rotation);
          crate.current?.setAttribute("transform", "translate(" + parcel.x + " " + (parcel.y - lift) + ") " + rotation);
          trail.current?.setAttribute("opacity", String(.77 * wake));
          trail.current?.setAttribute("transform", "translate(" + (-13 - wake * 10) + " 0) scale(" + wake * 20 / 26 + " 1)");
        }
      }
      pending = requestAnimationFrame(tick);
    }
    function pause() { cancelAnimationFrame(pending); time.pause(); }
    function sync() {
      pause();
      if (!motion.matches && !document.hidden) pending = requestAnimationFrame(tick);
    }
    sync();
    motion.addEventListener("change", sync);
    document.addEventListener("visibilitychange", sync);
    return () => {
      pause();
      motion.removeEventListener("change", sync);
      document.removeEventListener("visibilitychange", sync);
    };
  }, [active, board, winter]);
  return <g ref={group} data-catan-cargo={shipStyle} pointerEvents="none" aria-hidden="true" opacity="0">
    <g ref={vessel}>
      <g ref={trail}>{cargoTrail(winter).map(([fill, d]) => <path key={d} d={d} fill={fill} />)}</g>
      {cargoVessel(shipStyle, winter).map(([fill, d]) => <path key={d} d={d} fill={fill} />)}
    </g>
    <g ref={crate}>{cargoCrate.map(([fill, d]) => <path key={d} d={d} fill={fill} />)}</g>
  </g>;
}
