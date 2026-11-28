import type { CSSProperties } from "react";
import {
  ATMOSPHERE_CLOUD_OPACITY, atmosphereCloudFrame, atmosphereFogFrame, atmosphereSurfFrame,
  type AtmosphereSpec, type SurfSpec,
} from "@/lib/catan-atmosphere";
import type { AmbientGame } from "@/lib/catan-ambient";

function CloudCrop({ artId, variant, shadow = false }: { artId: string; variant: number; shadow?: boolean }) {
  // Centre the painted alpha footprints, whose atlas margins differ slightly.
  const offset = (shadow ? [[-3.668, -2.073], [-.239, -.797]] : [[-3.987, -10.925], [0, -8.134]])[variant];
  return <svg x={-50} y={-20} width={100} height={40} viewBox={`${variant * 100} ${shadow ? 130 : 30} 100 40`} preserveAspectRatio="none" overflow="hidden">
    <use href={`#${artId}-cloud-atlas`} transform={`translate(${offset[0]} ${offset[1]})`} />
  </svg>;
}

function ShoreWave({ surf }: { surf: SurfSpec }) {
  const { shore, tangent, outward } = surf;
  return <g data-atmosphere-kind="surf" data-catan-surf-edge={surf.edgeId} transform={`matrix(${tangent.x} ${tangent.y} ${outward.x} ${outward.y} ${shore.x} ${shore.y})`}>
    <g data-atmosphere-id={surf.id} className="catan-atmosphere-surf-crest" opacity={0}>
      <path fill="#428c8a" fillOpacity=".68" d="M-19 4C-10 .8 -6 -1.8 0 -.8C7 -1.7 13 1.8 20 4C13 4.5 8 7 1 6.7C-7 7.5 -13 5.5 -19 4Z" />
      <path className="catan-atmosphere-surf-line" d="M-19 4C-10 .8 -6 -1.8 0 -.8C7 -1.7 13 1.8 20 4" vectorEffect="non-scaling-stroke" />
      <path className="catan-atmosphere-surf-line is-secondary" d="M-13 5.5Q-6 8 0 6.5M4 6.7Q9 6.9 15 4.5" vectorEffect="non-scaling-stroke" />
    </g>
    <g data-atmosphere-id={`${surf.id}-foam`} className="catan-atmosphere-surf-foam" opacity={0}>
      <path fill="#e3ede0" d="M-19 2.8Q-15 .8 -12 1.3Q-9 -.9 -6 .7Q-3 -1.8 1 .2Q5 -1 7 1.1Q12 .1 18 2.5Q14 3.9 9 3Q6 4.8 2 3.3Q-2 5.4 -7 3.2Q-11 4.6 -15 2.9Z" />
      <path className="catan-atmosphere-surf-line is-secondary" d="M-16 4.7l2 .5M-10 5.8q3 1 5 .5M-.8 6.8l2 .3M5 5.7q2 1 4.5 0M13 5l2 -.5" vectorEffect="non-scaling-stroke" />
    </g>
  </g>;
}

/** Geometry clips are static; all softness is painted into the small atlas. */
export function AtmosphereDefinitions({ game, artId, cloudsReady }: { game: AmbientGame; artId: string; cloudsReady: boolean }) {
  return <>
    {cloudsReady && <image id={`${artId}-cloud-atlas`} href="/catan/clouds-atlas-v1.png" width={200} height={200} preserveAspectRatio="none" />}
    <clipPath id={`${artId}-atmosphere-land`}>
      {game.board.hexes.map((hex) => <polygon key={hex.id} points={hex.vertices.map((id) => `${game.board.vertices[id].x},${game.board.vertices[id].y}`).join(" ")} />)}
    </clipPath>
  </>;
}

/** Kept beneath every play marking, with paired clouds sharing one clock. */
export function AtmosphereLayer({ spec, artId, cloudsReady, sky = false, waterEnabled = true }: {
  spec: AtmosphereSpec; artId: string; cloudsReady: boolean; sky?: boolean; waterEnabled?: boolean;
}) {
  if (sky) return <g className="catan-atmosphere catan-atmosphere-sky">
    {cloudsReady && spec.clouds.map((cloud, index) => <g key={cloud.id} data-atmosphere-kind="cloud" data-atmosphere-id={cloud.id} className={`catan-atmosphere-cloud${index ? " is-desktop-cloud" : ""}`} opacity={0}>
      <g className="catan-atmosphere-cloud-size" style={{ "--catan-cloud-width": cloud.width } as CSSProperties}><CloudCrop artId={artId} variant={cloud.variant} /></g>
    </g>)}
    {cloudsReady && spec.fog && <g clipPath={`url(#${artId}-harbor-sea-clip)`}>
      <g data-atmosphere-kind="sea_fog" data-atmosphere-id={spec.fog.id} opacity={0}>
        <g transform={`scale(${spec.fog.width / 100} ${spec.fog.height / 40})`}><CloudCrop artId={artId} variant={1} /></g>
      </g>
    </g>}
  </g>;
  return <g className="catan-atmosphere catan-atmosphere-ground">
    {cloudsReady && <g clipPath={`url(#${artId}-atmosphere-land)`}>
      {spec.clouds.map((cloud, index) => <g key={cloud.id} data-atmosphere-kind="shadow" data-atmosphere-id={`${cloud.id}-shadow`} className={index ? "is-desktop-cloud" : undefined} opacity={0}>
        <g className="catan-atmosphere-cloud-size" style={{ "--catan-cloud-width": cloud.width } as CSSProperties}><CloudCrop artId={artId} variant={cloud.variant} shadow /></g>
      </g>)}
    </g>}
    <g clipPath={`url(#${artId}-harbor-sea-clip)`}>
      {waterEnabled && spec.surf.map((surf) => <ShoreWave key={surf.id} surf={surf} />)}
    </g>
  </g>;
}

export function atmosphereNodes(layer: SVGGElement) {
  return new Map([...layer.querySelectorAll<SVGGElement>("[data-atmosphere-id]")].map((node) => [node.getAttribute("data-atmosphere-id"), node]));
}

export function paintAtmosphere(nodes: ReturnType<typeof atmosphereNodes>, spec: AtmosphereSpec, elapsed: number, scale: number, mobile: boolean, cloudsReady: boolean, preview: boolean, blocked: () => boolean, fogState: { visible: boolean }, waterEnabled = true) {
  if (cloudsReady) {
    for (const [index, cloud] of spec.clouds.entries()) {
      if (mobile && index) continue;
      const frame = atmosphereCloudFrame(cloud, elapsed, scale, mobile);
      const node = nodes.get(cloud.id); const shadow = nodes.get(`${cloud.id}-shadow`);
      node?.setAttribute("transform", `translate(${frame.point.x} ${frame.point.y})`);
      node?.setAttribute("opacity", String(frame.opacity));
      shadow?.setAttribute("transform", `translate(${frame.point.x + 10} ${frame.point.y + 12})`);
      // The same edge fade makes the shadow disappear with its cloud.
      shadow?.setAttribute("opacity", String(frame.opacity / ATMOSPHERE_CLOUD_OPACITY * .055));
    }
    if (spec.fog) {
      const frame = atmosphereFogFrame(spec.fog, elapsed, preview);
      const node = nodes.get(spec.fog.id);
      const opacity = frame.opacity > 0 && (fogState.visible || !blocked()) ? frame.opacity : 0;
      fogState.visible = opacity > 0;
      node?.setAttribute("transform", `translate(${frame.point.x} ${frame.point.y})`);
      node?.setAttribute("opacity", String(opacity));
    }
  }
  if (!waterEnabled) return;
  for (const surf of spec.surf) {
    const frame = atmosphereSurfFrame(surf, elapsed);
    const crest = nodes.get(surf.id); const foam = nodes.get(`${surf.id}-foam`);
    if (frame.crestOpacity > 0 || crest?.getAttribute("opacity") !== "0") crest?.setAttribute("opacity", String(frame.crestOpacity));
    if (frame.crestOpacity > 0) crest?.setAttribute("transform", `translate(0 ${frame.crestOffset})`);
    if (frame.foamOpacity > 0 || foam?.getAttribute("opacity") !== "0") foam?.setAttribute("opacity", String(frame.foamOpacity));
    if (frame.foamOpacity > 0) foam?.setAttribute("transform", `translate(0 ${frame.foamOffset}) scale(${frame.foamScale} 1)`);
  }
}
