import * as THREE from "three";
import {
  BAINTPALL_MARKERS,
  BAINTPALL_WALL_PAINT_LIMIT,
  type BaintpallMap,
  type BaintpallShot,
  type BaintpallWallSplash,
} from "@/lib/baintpall";

const MAX_SHOT_TRAILS = Math.max(...Object.values(BAINTPALL_MARKERS).map(({ rays }) => rays.length));
const TRACE_STOPS = [[0, 0.12], [0.35, 0.28], [0.72, 0.62], [1, 0.98]] as const;
const TRIANGLE_CORNERS = [[0, 0], [1, 0], [1, 1], [0, 0], [1, 1], [0, 1]] as const;

function makeSplashTexture() {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 128;
  const ctx = canvas.getContext("2d");
  if (!ctx) return new THREE.CanvasTexture(canvas);

  const center = canvas.width / 2;
  const radii = [22, 24, 19, 29, 21, 25, 20, 28, 27, 20, 24, 20, 33, 23, 21, 28, 19, 25];
  const points = radii.map((radius, index) => {
    const angle = index / radii.length * Math.PI * 2;
    return { x: center + Math.cos(angle) * radius, y: center + Math.sin(angle) * radius };
  });
  ctx.fillStyle = "#fff";
  ctx.strokeStyle = "#fff";
  ctx.lineCap = "round";
  ctx.globalAlpha = 0.94;
  ctx.beginPath();
  const last = points[points.length - 1];
  ctx.moveTo((last.x + points[0].x) / 2, (last.y + points[0].y) / 2);
  for (const [index, point] of points.entries()) {
    const next = points[(index + 1) % points.length];
    ctx.quadraticCurveTo(point.x, point.y, (point.x + next.x) / 2, (point.y + next.y) / 2);
  }
  ctx.fill();

  for (const [angle, reach, width] of [[0.25, 35, 4], [1.45, 41, 3], [2.48, 35, 5], [3.67, 40, 4], [4.57, 32, 5], [5.2, 36, 3]]) {
    const dx = Math.cos(angle);
    const dy = Math.sin(angle);
    ctx.lineWidth = width;
    ctx.beginPath();
    ctx.moveTo(center + dx * 15, center + dy * 15);
    ctx.quadraticCurveTo(center + dx * 27 - dy * 3, center + dy * 27 + dx * 3, center + dx * reach, center + dy * reach);
    ctx.stroke();
  }

  ctx.globalAlpha = 0.82;
  for (const [x, y, radius] of [[-36, -28, 4], [-45, -14, 2], [-27, 36, 4], [-7, 48, 2], [25, 33, 3], [42, 16, 4], [47, 4, 2], [26, -38, 3], [1, -43, 2], [-31, 18, 2]]) {
    ctx.beginPath();
    ctx.ellipse(center + x, center + y, radius * 1.25, radius, Math.atan2(y, x), 0, Math.PI * 2);
    ctx.fill();
  }
  return new THREE.CanvasTexture(canvas);
}

export function createBaintpallWallPaint(map: BaintpallMap) {
  const capacity = BAINTPALL_WALL_PAINT_LIMIT * TRIANGLE_CORNERS.length;
  const positions = new THREE.BufferAttribute(new Float32Array(capacity * 3), 3).setUsage(THREE.DynamicDrawUsage);
  const colors = new THREE.BufferAttribute(new Float32Array(capacity * 3), 3).setUsage(THREE.DynamicDrawUsage);
  const uv = new THREE.BufferAttribute(new Float32Array(capacity * 2), 2).setUsage(THREE.DynamicDrawUsage);
  const geometry = new THREE.BufferGeometry()
    .setAttribute("position", positions).setAttribute("color", colors).setAttribute("uv", uv);
  const texture = makeSplashTexture();
  const mesh = new THREE.Mesh(geometry, new THREE.MeshBasicMaterial({
    map: texture,
    vertexColors: true,
    transparent: true,
    alphaTest: 0.05,
    side: THREE.DoubleSide,
    forceSinglePass: true,
    depthWrite: false,
    polygonOffset: true,
    polygonOffsetFactor: -1,
    polygonOffsetUnits: -1,
  }));
  mesh.frustumCulled = false;
  mesh.visible = false;
  const color = new THREE.Color();

  function update(splashes: readonly BaintpallWallSplash[]) {
    let vertex = 0;
    for (const { id, point, normal, coverIndex, color: splashColor } of splashes.slice(-BAINTPALL_WALL_PAINT_LIMIT)) {
      const cover = coverIndex === null ? null : map.cover[coverIndex];
      if (coverIndex !== null && !cover) continue;
      const facesX = normal.endsWith("x");
      const axis = facesX ? "z" : "x";
      const span = facesX ? (cover?.depth ?? map.depth) : (cover?.width ?? map.width);
      const center = cover?.[axis] ?? 0;
      const size = 0.74 + (id * 0.6180339887 % 1) * 0.28;
      const left = Math.max(center - span / 2, point[axis] - size / 2);
      const right = Math.min(center + span / 2, point[axis] + size / 2);
      const bottom = Math.max(0, point.y - size / 2);
      const top = Math.min(cover?.height ?? map.wallHeight, point.y + size / 2);
      if (left >= right || bottom >= top) continue;

      color.set(splashColor).multiplyScalar(0.76);
      const offset = normal.startsWith("+") ? 0.008 : -0.008;
      const angle = id * 2.39996323;
      const cos = Math.cos(angle);
      const sin = Math.sin(angle);
      // Clip the quad to its face while keeping the splat centred at the impact.
      for (const [side, height] of TRIANGLE_CORNERS) {
        const along = side ? right : left;
        const y = height ? top : bottom;
        if (facesX) positions.setXYZ(vertex, point.x + offset, y, along);
        else positions.setXYZ(vertex, along, y, point.z + offset);
        const u = (along - point[axis]) / size;
        const v = (y - point.y) / size;
        uv.setXY(vertex, 0.5 + u * cos - v * sin, 0.5 + u * sin + v * cos);
        colors.setXYZ(vertex, color.r, color.g, color.b);
        vertex++;
      }
    }
    positions.needsUpdate = true;
    colors.needsUpdate = true;
    uv.needsUpdate = true;
    geometry.setDrawRange(0, vertex);
    mesh.visible = vertex > 0;
    return vertex / TRIANGLE_CORNERS.length;
  }

  return { mesh, texture, update };
}

export function createBaintpallShotEffects() {
  const segments = (TRACE_STOPS.length - 1) * 2;
  const positions = new THREE.BufferAttribute(new Float32Array(MAX_SHOT_TRAILS * segments * 3), 3)
    .setUsage(THREE.DynamicDrawUsage);
  const colors = new THREE.BufferAttribute(new Float32Array(MAX_SHOT_TRAILS * segments * 4), 4)
    .setUsage(THREE.DynamicDrawUsage);
  const line = new THREE.LineSegments(
    new THREE.BufferGeometry().setAttribute("position", positions).setAttribute("color", colors),
    new THREE.LineBasicMaterial({ vertexColors: true, transparent: true, depthWrite: false }),
  );
  const lead = new THREE.InstancedMesh(
    new THREE.SphereGeometry(1, 8, 6),
    new THREE.MeshBasicMaterial(),
    MAX_SHOT_TRAILS,
  );
  const paint = new THREE.InstancedMesh(
    new THREE.SphereGeometry(0.13, 8, 6),
    new THREE.MeshBasicMaterial(),
    MAX_SHOT_TRAILS,
  );
  for (const mesh of [line, lead, paint]) {
    mesh.visible = false;
    mesh.frustumCulled = false;
  }
  const group = new THREE.Group();
  group.add(line, lead, paint);

  const origin = new THREE.Vector3();
  const destination = new THREE.Vector3();
  const direction = new THREE.Vector3();
  const up = new THREE.Vector3(0, 1, 0);
  const transform = new THREE.Object3D();
  const color = new THREE.Color();
  let renderedShot: BaintpallShot | null = null;
  let shotAt = -Infinity;

  function update(shot: BaintpallShot | null, now: number) {
    if (shot && shot !== renderedShot) {
      renderedShot = shot;
      shotAt = now;
      origin.set(shot.from.x, shot.from.y, shot.from.z);
      color.set(shot.color ?? 0xf36c44).multiplyScalar(0.75);
      lead.material.color.copy(color);
      paint.material.color.copy(color);
      const trails = [shot, ...(shot.trails ?? [])].slice(0, MAX_SHOT_TRAILS);
      let vertex = 0;
      for (const [index, { to, hit }] of trails.entries()) {
        destination.set(to.x, to.y, to.z);
        direction.subVectors(destination, origin);
        for (let segment = 0; segment < TRACE_STOPS.length - 1; segment++) {
          for (const [along, alpha] of [TRACE_STOPS[segment], TRACE_STOPS[segment + 1]]) {
            positions.setXYZ(vertex, origin.x + direction.x * along, origin.y + direction.y * along, origin.z + direction.z * along);
            colors.setXYZW(vertex, color.r, color.g, color.b, alpha);
            vertex++;
          }
        }

        const length = direction.length();
        const leadLength = Math.min(0.42, length);
        direction.normalize();
        transform.quaternion.setFromUnitVectors(up, direction);
        transform.position.copy(destination).addScaledVector(direction, -leadLength * 0.55);
        transform.scale.set(0.043, leadLength / 2, 0.043);
        transform.updateMatrix();
        lead.setMatrixAt(index, transform.matrix);

        transform.position.copy(destination);
        transform.scale.setScalar(hit ? 1.65 : 0.68);
        transform.updateMatrix();
        paint.setMatrixAt(index, transform.matrix);
      }
      positions.needsUpdate = true;
      colors.needsUpdate = true;
      line.geometry.setDrawRange(0, vertex);
      lead.count = paint.count = trails.length;
      lead.instanceMatrix.needsUpdate = true;
      paint.instanceMatrix.needsUpdate = true;
    }
    line.visible = lead.visible = now - shotAt < 95;
    paint.visible = now - shotAt < 225;
  }

  function disposeInstances() {
    lead.dispose();
    paint.dispose();
  }

  return { group, update, disposeInstances };
}
