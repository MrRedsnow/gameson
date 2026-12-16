"use client";

import { useEffect, useImperativeHandle, useLayoutEffect, useRef, type Ref } from "react";
import { seaPanPadding, seaRenderBudget } from "@/lib/catan-render-budget";
import { createProgram, SEA_FRAGMENT, SEA_IMAGE, SEA_VERTEX } from "./sea-shader";

type SeaCameraLayout = { size: number; x: number; y: number };
type SeaLayout = SeaCameraLayout & { width: number; height: number; active: boolean; interacting?: boolean; ambientEnabled?: boolean; waterEnabled?: boolean };
export type CatanSeaHandle = { setCameraLayout: (camera: SeaCameraLayout) => void };

/** One bounded texture draw; camera gestures freeze the decorative wave phase. */
export function CatanSeaBackground({ ref, ...props }: SeaLayout & { ref?: Ref<CatanSeaHandle> }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const stillRef = useRef<HTMLDivElement>(null);
  const layout = useRef(props);
  const syncRef = useRef<(() => void) | null>(null);
  const cameraPaintRef = useRef<(() => void) | null>(null);
  useImperativeHandle(ref, () => ({ setCameraLayout: (camera) => {
    if (layout.current.size === camera.size && layout.current.x === camera.x && layout.current.y === camera.y) return;
    layout.current = { ...layout.current, ...camera };
    cameraPaintRef.current?.();
  } }), []);
  // An unrelated game update must not reset an in-progress pan or redraw the water.
  const { width, height, size, x, y, active, interacting, ambientEnabled, waterEnabled } = props;
  useLayoutEffect(() => {
    layout.current = { width, height, size, x, y, active, interacting, ambientEnabled, waterEnabled };
    syncRef.current?.();
  }, [width, height, size, x, y, active, interacting, ambientEnabled, waterEnabled]);

  useEffect(() => {
    const canvas = canvasRef.current;
    const still = stillRef.current;
    if (!canvas) return;
    const motion = window.matchMedia("(prefers-reduced-motion: reduce)");
    const handheld = window.matchMedia("(pointer: coarse), (max-width: 639px)");
    let gl: WebGLRenderingContext | null = null;
    let program: WebGLProgram | null = null;
    let buffer: WebGLBuffer | null = null;
    let texture: WebGLTexture | null = null;
    let uniforms: Record<string, WebGLUniformLocation | null> = {};
    let image: HTMLImageElement | null = null;
    let ready = false; let failed = false; let disposed = false;
    let cached: (SeaCameraLayout & { padX: number; padY: number }) | null = null;
    let frame: number | null = null; let previousTime: number | null = null; let lastPaint: number | null = null; let time = 0;

    function pause() {
      if (frame !== null) cancelAnimationFrame(frame);
      frame = null; previousTime = null; lastPaint = null;
    }
    function stop() {
      pause();
      resetPan();
      canvas!.style.opacity = "0";
      canvas!.parentElement?.setAttribute("data-catan-sea-ready", "false");
      fallback();
    }
    function resetPan() {
      if (still) still.style.display = "";
      if (!cached) return;
      const style = canvas!.style;
      style.left = style.top = style.width = style.height = style.transform = "";
      cached = null;
    }
    function fallback() {
      const viewport = canvas!.parentElement;
      const { size, x, y } = layout.current;
      viewport?.style.setProperty("--catan-sea-size", `${size}px`);
      viewport?.style.setProperty("--catan-sea-x", `${x}px`);
      viewport?.style.setProperty("--catan-sea-y", `${y}px`);
    }
    function release() {
      ready = false;
      if (gl) {
        if (texture) gl.deleteTexture(texture);
        if (buffer) gl.deleteBuffer(buffer);
        if (program) gl.deleteProgram(program);
      }
      gl = null; texture = null; buffer = null; program = null; uniforms = {};
    }
    function upload() {
      if (disposed || !gl || !texture || !image?.naturalWidth) return;
      gl.bindTexture(gl.TEXTURE_2D, texture);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, image);
      gl.uniform2f(uniforms.u_textureSize, image.naturalWidth, image.naturalHeight);
      ready = true;
      sync();
    }
    function initialize() {
      try {
        gl = canvas!.getContext("webgl", { alpha: true, antialias: false, depth: false, stencil: false, powerPreference: "low-power" });
        if (!gl || gl.isContextLost()) throw new Error("Sea rendering unavailable");
        const precision = gl.getShaderPrecisionFormat(gl.FRAGMENT_SHADER, gl.HIGH_FLOAT)?.precision ? "highp" : "mediump";
        program = createProgram(gl, SEA_VERTEX, SEA_FRAGMENT.replace("precision highp", `precision ${precision}`));
        gl.useProgram(program);
        for (const name of ["u_texture", "u_viewport", "u_textureSize", "u_sea", "u_time", "u_ambient"]) uniforms[name] = gl.getUniformLocation(program, name);
        buffer = gl.createBuffer(); texture = gl.createTexture();
        if (!buffer || !texture) throw new Error("Sea buffers unavailable");
        gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
        gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
        const position = gl.getAttribLocation(program, "a_position");
        if (position < 0) throw new Error("Sea geometry unavailable");
        gl.enableVertexAttribArray(position); gl.vertexAttribPointer(position, 2, gl.FLOAT, false, 0, 0);
        gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, texture);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
        gl.uniform1i(uniforms.u_texture, 0);
        if (image?.complete && image.naturalWidth) upload();
        else if (!image) {
          image = new Image(); image.onload = upload;
          image.onerror = () => { failed = true; stop(); release(); };
          image.src = SEA_IMAGE;
        }
      } catch {
        failed = true; stop(); release();
      }
    }
    function draw() {
      if (!canRender() || !ready || !gl) return;
      const { width, height, size, x, y, interacting } = layout.current;
      const budget = seaRenderBudget(layout.current, window.devicePixelRatio || 1, handheld.matches);
      const pad = interacting ? seaPanPadding(budget, handheld.matches) : 0;
      const pixelWidth = budget.width + 2 * pad, pixelHeight = budget.height + 2 * pad;
      const padX = pad * width / budget.width, padY = pad * height / budget.height;
      if (pad) {
        cached = { size, x, y, padX, padY };
        const style = canvas!.style;
        style.width = `${width + 2 * padX}px`; style.height = `${height + 2 * padY}px`;
        style.left = `${-padX}px`; style.top = `${-padY}px`; style.transform = "";
      }
      if (canvas!.width !== pixelWidth || canvas!.height !== pixelHeight) { canvas!.width = pixelWidth; canvas!.height = pixelHeight; }
      gl.viewport(0, 0, pixelWidth, pixelHeight);
      gl.uniform2f(uniforms.u_viewport, width + 2 * padX, height + 2 * padY); gl.uniform3f(uniforms.u_sea, size, x, y);
      gl.uniform1f(uniforms.u_ambient, layout.current.ambientEnabled === false ? 0 : 1);
      gl.uniform1f(uniforms.u_time, time); gl.drawArrays(gl.TRIANGLES, 0, 3);
      if (canvas!.style.opacity !== "1") {
        canvas!.style.opacity = "1";
        canvas!.parentElement?.setAttribute("data-catan-sea-ready", "true");
      }
    }
    function tick(now: number) {
      frame = null;
      if (!canAnimate() || !ready || !gl) { sync(); return; }
      if (previousTime !== null) time = (time + (now - previousTime) / 1000) % 90;
      previousTime = now;
      const { interval } = seaRenderBudget(layout.current, window.devicePixelRatio || 1, handheld.matches);
      if (lastPaint === null || now - lastPaint >= interval - .5) { draw(); lastPaint = now; }
      frame = requestAnimationFrame(tick);
    }
    function canRender() { return !disposed && !failed && layout.current.active && layout.current.waterEnabled !== false && !document.hidden && !motion.matches; }
    function canAnimate() { return canRender() && !layout.current.interacting; }
    function sync() {
      if (!canRender()) { stop(); return; }
      resetPan();
      if (!gl) initialize();
      if (!ready) { fallback(); return; }
      if (layout.current.interacting) pause();
      draw();
      if (frame === null && canAnimate()) frame = requestAnimationFrame(tick);
    }
    function paintCamera() {
      const { size, x, y, interacting, active } = layout.current;
      if (!canRender() || !ready) {
        // Ice and the non-WebGL fallback use the same bitmap as their parent.
        // Moving it separately avoids repainting the entire background on pan.
        if (still && interacting && active && !motion.matches && !document.hidden) {
          still.style.display = "block";
          still.style.backgroundSize = `${size}px`;
          still.style.transform = `translate3d(${x}px,${y}px,0)`;
        } else fallback();
        return;
      }
      // The waves are frozen. Reuse the canvas until the camera crosses the
      // spare border, then paint a new patch without starting another loop.
      if (cached && cached.size === size) {
        const dx = x - cached.x, dy = y - cached.y;
        if (Math.abs(dx) <= cached.padX && Math.abs(dy) <= cached.padY) {
          canvas!.style.transform = `translate3d(${dx}px,${dy}px,0)`;
          return;
        }
      }
      draw();
    }
    const lost = (event: Event) => { event.preventDefault(); failed = true; stop(); release(); };
    const restored = () => { failed = false; sync(); };
    canvas.addEventListener("webglcontextlost", lost); canvas.addEventListener("webglcontextrestored", restored);
    document.addEventListener("visibilitychange", sync); motion.addEventListener("change", sync); handheld.addEventListener("change", sync);
    syncRef.current = sync; cameraPaintRef.current = paintCamera; sync();
    return () => {
      disposed = true; syncRef.current = null; cameraPaintRef.current = null; stop(); release();
      if (image) { image.onload = null; image.onerror = null; }
      canvas.removeEventListener("webglcontextlost", lost); canvas.removeEventListener("webglcontextrestored", restored);
      document.removeEventListener("visibilitychange", sync); motion.removeEventListener("change", sync); handheld.removeEventListener("change", sync);
    };
  }, []);

  return <>
    <div ref={stillRef} className="catan-sea-still" aria-hidden="true" />
    <canvas ref={canvasRef} className="catan-sea-surface" data-catan-water-enabled={props.waterEnabled !== false} aria-hidden="true" />
  </>;
}
