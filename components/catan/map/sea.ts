import { seaParallax } from "@/lib/catan-parallax";
import { seaPanPadding, seaRenderBudget } from "@/lib/catan-render-budget";
import { createProgram, SEA_FRAGMENT, SEA_IMAGE, SEA_VERTEX } from "../sea-shader";
import type { MapFrame, MapState, Painter, Sprite } from "./types";

const COPY = `
precision highp float;
varying vec2 v_uv;
uniform sampler2D u_texture;
uniform vec4 u_rect;
void main() {
  vec2 screen = vec2(v_uv.x, 1.0 - v_uv.y);
  gl_FragColor = texture2D(u_texture, u_rect.xy + screen * u_rect.zw);
}`;

type SeaLayout = ReturnType<typeof seaParallax>;
type Patch = { sea: SeaLayout; width: number; height: number; ambient: boolean; painted: number };

/** The board owns the clock and GL context. Only the wave pass uses a smaller render target. */
export class MapSea {
  private readonly handheld = window.matchMedia("(pointer: coarse), (max-width: 639px)");
  private readonly vao: WebGLVertexArrayObject;
  private readonly vertices: WebGLBuffer;
  private readonly copy: WebGLProgram;
  private readonly rect: WebGLUniformLocation | null;
  private source: Sprite | null = null;
  private revision = 0;
  private waves: ReturnType<MapSea["createWaves"]> | null = null;
  private patch: Patch | null = null;
  private time = 0;
  private previous: number | null = null;

  constructor(private gl: WebGL2RenderingContext, private p: Painter) {
    this.copy = createProgram(gl, SEA_VERTEX, COPY);
    this.rect = gl.getUniformLocation(this.copy, "u_rect");
    const vao = gl.createVertexArray(), vertices = gl.createBuffer();
    if (!vao || !vertices) {
      gl.deleteVertexArray(vao); gl.deleteBuffer(vertices); gl.deleteProgram(this.copy);
      throw new Error("Sea geometry unavailable");
    }
    this.vao = vao;
    this.vertices = vertices;
    gl.bindBuffer(gl.ARRAY_BUFFER, vertices);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    this.position(this.copy);
  }

  private position(program: WebGLProgram) {
    const gl = this.gl;
    const position = gl.getAttribLocation(program, "a_position");
    gl.bindVertexArray(this.vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.vertices);
    gl.enableVertexAttribArray(position);
    gl.vertexAttribPointer(position, 2, gl.FLOAT, false, 0, 0);
    gl.bindVertexArray(null);
  }

  async prepare(state: MapState) {
    const revision = ++this.revision;
    const image = await this.p.image(state.winter ? "/catan/sea-ice-v1.jpg" : SEA_IMAGE);
    if (revision !== this.revision) return;
    const source = this.p.texture(image);
    if (this.source) this.p.release(this.source);
    this.source = source;
    this.previous = null;
    this.patch = null;
  }

  private createWaves() {
    const gl = this.gl;
    const program = createProgram(gl, SEA_VERTEX, SEA_FRAGMENT);
    const target = gl.createFramebuffer(), texture = gl.createTexture(), linear = gl.createSampler();
    if (!target || !texture || !linear) {
      gl.deleteFramebuffer(target); gl.deleteTexture(texture); gl.deleteSampler(linear); gl.deleteProgram(program);
      throw new Error("Sea buffers unavailable");
    }
    this.position(program);
    // Keep the original sea shader's linear sampling independent of the board's mipmaps.
    gl.samplerParameteri(linear, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.samplerParameteri(linear, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.samplerParameteri(linear, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.samplerParameteri(linear, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    const uniform = (name: string) => gl.getUniformLocation(program, name);
    return {
      target, texture, program, linear, width: 0, height: 0,
      viewport: uniform("u_viewport"), textureSize: uniform("u_textureSize"),
      sea: uniform("u_sea"), time: uniform("u_time"), ambient: uniform("u_ambient"),
    };
  }

  private wavePatch(source: Sprite, sea: SeaLayout, frame: MapFrame, state: MapState) {
    const gl = this.gl;
    const waves = this.waves ??= this.createWaves();
    const { screenWidth: width, screenHeight: height, now } = frame;
    const { ambient } = state;
    const paused = frame.interacting || state.menuOpen;
    const budget = seaRenderBudget({ width, height }, window.devicePixelRatio, this.handheld.matches);
    // Keep the spare border warm. Touching the map never resizes the framebuffer.
    const pad = seaPanPadding(budget, this.handheld.matches);
    const pixelsX = budget.width + 2 * pad, pixelsY = budget.height + 2 * pad;
    const paddedWidth = width * pixelsX / budget.width, paddedHeight = height * pixelsY / budget.height;
    const resize = waves.width !== pixelsX || waves.height !== pixelsY;
    if (!paused && this.previous !== null) {
      // The shared renderer stops in background tabs. Do not fast-forward on resume.
      const elapsed = now - this.previous;
      if (elapsed > 0 && elapsed < 250) this.time = (this.time + elapsed / 1000) % 90;
    }
    this.previous = paused ? null : now;

    gl.bindSampler(0, waves.linear);
    const patch = this.patch;
    if (patch && !resize && patch.ambient === ambient && patch.width === paddedWidth && patch.height === paddedHeight &&
        (paused || now - patch.painted < budget.interval - .5)) {
      // Reproject the frozen water in texture space during drags and pinches.
      const ratio = patch.sea.size / sea.size;
      const x = patch.sea.x - sea.x * ratio, y = patch.sea.y - sea.y * ratio;
      if (2 * Math.abs(x) + width * ratio <= paddedWidth && 2 * Math.abs(y) + height * ratio <= paddedHeight) {
        return { texture: waves.texture, x, y, w: width * ratio, h: height * ratio, paddedWidth, paddedHeight };
      }
    }

    gl.bindFramebuffer(gl.FRAMEBUFFER, waves.target);
    if (resize) {
      gl.bindTexture(gl.TEXTURE_2D, waves.texture);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, pixelsX, pixelsY, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, waves.texture, 0);
      if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE) throw new Error("Sea framebuffer incomplete");
      waves.width = pixelsX; waves.height = pixelsY;
    }
    gl.viewport(0, 0, pixelsX, pixelsY);
    gl.bindTexture(gl.TEXTURE_2D, source.texture);
    gl.useProgram(waves.program);
    gl.uniform2f(waves.viewport, paddedWidth, paddedHeight);
    gl.uniform2f(waves.textureSize, source.width, source.height);
    gl.uniform3f(waves.sea, sea.size, sea.x, sea.y);
    gl.uniform1f(waves.time, this.time);
    gl.uniform1f(waves.ambient, ambient ? 1 : 0);
    gl.bindVertexArray(this.vao);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    this.patch = { sea, width: paddedWidth, height: paddedHeight, ambient, painted: now };
    return { texture: waves.texture, x: 0, y: 0, w: width, h: height, paddedWidth, paddedHeight };
  }

  draw(state: MapState, frame: MapFrame) {
    if (!this.source || !state.visible || document.hidden) { this.previous = null; return; }
    const gl = this.gl;
    const { screenWidth: width, screenHeight: height } = frame;
    const sea = !frame.reduced && (state.ambient || state.water)
      ? seaParallax(state.bounds, { width, height }, frame.camera)
      : { x: 0, y: 0, size: Math.max(width, height) };
    gl.disable(gl.BLEND);
    gl.disable(gl.SCISSOR_TEST);
    gl.disable(gl.STENCIL_TEST);
    gl.activeTexture(gl.TEXTURE0);
    const patch = state.water && !state.winter && !frame.reduced
      ? this.wavePatch(this.source, sea, frame, state) : null;
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, gl.drawingBufferWidth, gl.drawingBufferHeight);
    gl.useProgram(this.copy);
    gl.bindTexture(gl.TEXTURE_2D, patch?.texture ?? this.source.texture);
    if (patch) {
      // Framebuffer textures start at the bottom, unlike the source JPEG.
      const { x, y, w, h, paddedWidth, paddedHeight } = patch;
      gl.uniform4f(this.rect, .5 + (x - w / 2) / paddedWidth,
        .5 - (y - h / 2) / paddedHeight, w / paddedWidth, -h / paddedHeight);
    } else {
      this.previous = null;
      this.patch = null;
      gl.uniform4f(this.rect, .5 - (width / 2 + sea.x) / sea.size,
        .5 - (height / 2 + sea.y) / sea.size, width / sea.size, height / sea.size);
    }
    gl.bindVertexArray(this.vao);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.bindVertexArray(null);
    if (patch) gl.bindSampler(0, null);
  }

  dispose() {
    ++this.revision;
    const gl = this.gl;
    if (this.source) this.p.release(this.source);
    this.source = null;
    gl.deleteVertexArray(this.vao); gl.deleteBuffer(this.vertices); gl.deleteProgram(this.copy);
    if (this.waves) {
      const { target, texture, program, linear } = this.waves;
      gl.deleteFramebuffer(target); gl.deleteTexture(texture); gl.deleteSampler(linear); gl.deleteProgram(program);
      this.waves = null;
    }
  }
}
