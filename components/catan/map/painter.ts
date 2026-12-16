import { createProgram } from "../sea-shader";
import type { MapFrame, Painter, Sprite } from "./types";

const VERTEX = `#version 300 es
layout(location=0) in vec2 point;
layout(location=1) in vec2 coord;
layout(location=2) in vec4 color;
layout(location=3) in vec3 shape;
uniform vec4 camera;
out vec2 uv;
out vec4 paint;
flat out vec3 kind;
void main(){
  gl_Position = vec4(point * camera.xy + camera.zw, 0., 1.);
  uv = coord;
  paint = color;
  kind = shape;
}`;

// A small set of texture units lets a whole layer (including lines, text and
// sprites) share a draw, without packing the large illustrated atlases again.
const UNITS = 8;
const FRAGMENT = `#version 300 es
precision highp float;
uniform sampler2D atlas[${UNITS}];
in vec2 uv;
in vec4 paint;
flat in vec3 kind;
out vec4 result;
void main(){
  if(kind.x < 0.){
    // A round-ended line is a circle swept along the local x axis.
    float d = length(vec2(max(abs(uv.x) - kind.y, 0.), uv.y)) - 1.;
    if(kind.z > 0.) d = abs(d) - kind.z;
    result = paint * clamp(.5 - d / max(fwidth(d), .00001), 0., 1.);
    return;
  }
  vec4 pixel;
  switch(int(kind.x)){
    ${Array.from({ length: UNITS }, (_, i) => `case ${i}: pixel = texture(atlas[${i}], uv); break;`).join("\n")}
    default: pixel = vec4(0.);
  }
  if(kind.z > 0.){
    float luma = dot(pixel.rgb, vec3(.213,.715,.072));
    pixel.rgb = mix(vec3(luma), pixel.rgb, kind.z) * kind.y;
  }
  result = pixel * paint;
}`;

const STRIDE = 11;
const RECT = [0, 0, 1, 0, 0, 1, 0, 1, 1, 0, 1, 1];
const H = Math.sqrt(3) / 4;
const HEX = [0,-.5, H,-.25, H,.25, 0,-.5, H,.25, 0,.5, 0,-.5, 0,.5, -H,.25, 0,-.5, -H,.25, -H,-.25];
type Crop = { x: number; y: number; width: number; height: number };
type Mask = "write" | boolean | null;
type Batch = { first: number; count: number; textures: WebGLTexture[]; mask: Mask; screen: boolean };

const colors = new Map<string, number>();
function colorValue(color: string) {
  let value = colors.get(color);
  if (value === undefined) {
    const hex = color.length === 4 ? color.slice(1).replace(/./g, "$&$&") : color.slice(1);
    value = parseInt(hex.length === 6 ? hex + "ff" : hex, 16);
    colors.set(color, value);
  }
  return value;
}

/** Record map-space triangles once. A drag replays the same GPU buffer with
 * a different camera, even for parts of the island previously off screen. */
export class MapPainter implements Painter {
  private program;
  private camera;
  private vao;
  private buffer;
  private data = new Float32Array(8192 * STRIDE);
  private capacity = 0;
  private length = 0;
  private batches: Batch[] = [];
  private mask: Mask = null;
  private screen = false;
  private pixel = 1;
  private images = new Map<string, Promise<HTMLImageElement>>();
  private textures = new Set<WebGLTexture>();

  constructor(private gl: WebGL2RenderingContext, private signal: AbortSignal) {
    this.program = createProgram(gl, VERTEX, FRAGMENT);
    this.camera = gl.getUniformLocation(this.program, "camera");
    this.vao = gl.createVertexArray();
    this.buffer = gl.createBuffer();
    if (!this.vao || !this.buffer) throw new Error("Missing 2D vertex buffer");
    gl.useProgram(this.program);
    gl.uniform1iv(gl.getUniformLocation(this.program, "atlas[0]"), Int32Array.from({ length: UNITS }, (_, i) => i));
    gl.bindVertexArray(this.vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.buffer);
    let offset = 0;
    for (const [location, size] of [2, 2, 4, 3].entries()) {
      gl.enableVertexAttribArray(location);
      gl.vertexAttribPointer(location, size, gl.FLOAT, false, STRIDE * 4, offset * 4);
      offset += size;
    }
    gl.bindVertexArray(null);
  }

  image(src: string) {
    const cached = this.images.get(src);
    if (cached) return cached;
    const pending = new Promise<HTMLImageElement>((resolve, reject) => {
      const image = new Image();
      const cleanup = () => {
        image.onload = image.onerror = null;
        this.signal.removeEventListener("abort", cancel);
      };
      const cancel = () => { cleanup(); image.removeAttribute("src"); reject(new DOMException("Aborted", "AbortError")); };
      if (this.signal.aborted) { cancel(); return; }
      this.signal.addEventListener("abort", cancel);
      image.onload = () => { cleanup(); resolve(image); };
      image.onerror = () => { cleanup(); reject(new Error("Missing map art " + src)); };
      image.src = src;
    });
    this.images.set(src, pending);
    // Deduplicate only in-flight requests so decoded images can be reclaimed.
    const forget = () => this.images.delete(src);
    void pending.then(forget, forget);
    return pending;
  }

  texture(source: HTMLCanvasElement | HTMLImageElement): Sprite {
    const gl = this.gl;
    if (this.signal.aborted) throw new DOMException("Aborted", "AbortError");
    const texture = gl.createTexture();
    if (!texture) throw new Error("Missing map texture");
    this.textures.add(texture);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, texture);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, source);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.generateMipmap(gl.TEXTURE_2D);
    return { texture, width: source.width, height: source.height };
  }

  release({ texture }: Sprite) {
    if (this.textures.delete(texture)) this.gl.deleteTexture(texture);
  }

  begin(frame: MapFrame) {
    this.length = 0;
    this.batches.length = 0;
    this.screen = false;
    this.mask = null;
    this.pixel = frame.screenWidth / (this.gl.drawingBufferWidth * frame.scale);
  }

  overlay(frame: MapFrame) {
    this.screen = true;
    this.pixel = frame.screenWidth / this.gl.drawingBufferWidth;
  }

  land(inside: boolean | null) { this.mask = inside; }

  private reserve(count: number, texture?: WebGLTexture) {
    if (!texture && this.mask === "write") this.mask = null;
    let batch = this.batches[this.batches.length - 1];
    let unit = texture && batch ? batch.textures.indexOf(texture) : -1;
    if (!batch || batch.mask !== this.mask || batch.screen !== this.screen || (texture && unit === -1 && batch.textures.length === UNITS)) {
      batch = { first: this.length / STRIDE, count: 0, textures: [], mask: this.mask, screen: this.screen };
      this.batches.push(batch);
      unit = -1;
    }
    if (texture && unit === -1) unit = batch.textures.push(texture) - 1;
    batch.count += count;
    if (this.length + count * STRIDE > this.data.length) {
      const larger = new Float32Array(this.data.length * 2);
      larger.set(this.data);
      this.data = larger;
    }
    return unit;
  }

  private vertex(x: number, y: number, u: number, v: number, color: number, opacity: number, unit: number, segment: number, stroke: number) {
    const data = this.data;
    let i = this.length;
    const alpha = (color & 255) * opacity / 255;
    data[i++] = x; data[i++] = y; data[i++] = u; data[i++] = v;
    data[i++] = (color >>> 24) * alpha / 255;
    data[i++] = ((color >>> 16) & 255) * alpha / 255;
    data[i++] = ((color >>> 8) & 255) * alpha / 255;
    data[i++] = alpha;
    data[i++] = unit; data[i++] = segment; data[i++] = stroke;
    this.length = i;
  }

  fillHex(x: number, y: number, color: string, opacity: number) {
    this.reserve(12);
    const value = colorValue(color);
    for (let i = 0; i < HEX.length; i += 2) {
      this.vertex(x + HEX[i] * 108, y + HEX[i + 1] * 108, 0, 0, value, opacity, -1, 0, 0);
    }
  }

  terrain(sprite: Sprite, x: number, y: number, width: number, crop: Crop, blocked: boolean) {
    this.mask = "write";
    const unit = this.reserve(12, sprite.texture);
    const height = Math.abs(width);
    for (let i = 0; i < HEX.length; i += 2) {
      const u = HEX[i], v = HEX[i + 1];
      this.vertex(x + u * width, y + v * height, (crop.x + (u + .5) * crop.width) / sprite.width,
        (crop.y + (v + .5) * crop.height) / sprite.height, 0xffffffff, 1, unit, blocked ? .92 : 1, blocked ? .82 : .9);
    }
  }

  sprite(sprite: Sprite, x: number, y: number, w: number, h: number, angle = 0, opacity = 1, crop?: Crop, tint = "#fff") {
    if (opacity <= 0) return;
    if (this.mask === "write") this.mask = null;
    const unit = this.reserve(6, sprite.texture);
    const cos = Math.cos(angle), sin = Math.sin(angle), color = colorValue(tint);
    for (let i = 0; i < RECT.length; i += 2) {
      const u = RECT[i], v = RECT[i + 1];
      const dx = (u - .5) * w, dy = (v - .5) * h;
      this.vertex(x + dx * cos - dy * sin, y + dx * sin + dy * cos,
        crop ? (crop.x + .5 + u * (crop.width - 1)) / sprite.width : u,
        crop ? (crop.y + .5 + v * (crop.height - 1)) / sprite.height : v, color, opacity, unit, 0, 0);
    }
  }

  line(x1: number, y1: number, x2: number, y2: number, width: number, color: string, opacity = 1, endColor?: string, joinStart?: number, joinEnd?: number) {
    const dx = x2 - x1, dy = y2 - y1, length = Math.sqrt(dx * dx + dy * dy);
    this.round((x1 + x2) / 2, (y1 + y2) / 2, width / 2, width / 2, length / 2,
      length ? dx / length : 1, length ? dy / length : 0, color, opacity, 0, endColor, joinStart, joinEnd);
  }

  circle(x: number, y: number, radius: number, color: string, opacity = 1, stroke = 0, radiusY = radius) {
    this.round(x, y, radius, radiusY, 0, 1, 0, color, opacity, stroke);
  }

  private round(x: number, y: number, rx: number, ry: number, segment: number, cos: number, sin: number, color: string, opacity: number, stroke: number, endColor?: string, joinStart?: number, joinEnd?: number) {
    if (rx <= 0 || ry <= 0 || opacity <= 0) return;
    this.reserve(6);
    const pad = this.pixel + stroke / 2, value = colorValue(color), end = endColor ? colorValue(endColor) : value;
    for (let i = 0; i < RECT.length; i += 2) {
      const dy = (RECT[i + 1] * 2 - 1) * (ry + pad);
      const slope = RECT[i] ? joinEnd : joinStart;
      const dx = slope === undefined ? (RECT[i] * 2 - 1) * (rx + segment + pad) : (RECT[i] * 2 - 1) * segment + slope * dy;
      this.vertex(x + dx * cos - dy * sin, y + dx * sin + dy * cos,
        dx / rx, dy / ry, dx > 0 ? end : value, opacity, -1, segment / rx, stroke / (2 * rx));
    }
  }

  upload() {
    const gl = this.gl;
    gl.bindBuffer(gl.ARRAY_BUFFER, this.buffer);
    if (this.data.byteLength > this.capacity) {
      this.capacity = this.data.byteLength;
      gl.bufferData(gl.ARRAY_BUFFER, this.capacity, gl.DYNAMIC_DRAW);
    }
    gl.bufferSubData(gl.ARRAY_BUFFER, 0, this.data, 0, this.length);
  }

  draw(frame: MapFrame) {
    const gl = this.gl;
    const { screenWidth, screenHeight, scale, camera, centerX, centerY } = frame;
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.viewport(0, 0, gl.drawingBufferWidth, gl.drawingBufferHeight);
    gl.useProgram(this.program);
    gl.bindVertexArray(this.vao);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    gl.stencilMask(1);
    gl.clear(gl.STENCIL_BUFFER_BIT);
    gl.uniform4f(this.camera, 2 * scale / screenWidth, -2 * scale / screenHeight,
      2 * (centerX - camera.x * scale) / screenWidth - 1, 1 - 2 * (centerY - camera.y * scale) / screenHeight);
    for (const { first, count, mask, textures, screen } of this.batches) {
      if (screen) {
        if (frame.interacting) break;
        gl.uniform4f(this.camera, 2 / screenWidth, -2 / screenHeight, -1, 1);
      }
      if (mask === null) gl.disable(gl.STENCIL_TEST);
      else {
        gl.enable(gl.STENCIL_TEST);
        gl.stencilFunc(mask === "write" ? gl.ALWAYS : gl.EQUAL, mask ? 1 : 0, 1);
        gl.stencilOp(gl.KEEP, gl.KEEP, mask === "write" ? gl.REPLACE : gl.KEEP);
      }
      for (let i = 0; i < textures.length; i++) {
        gl.activeTexture(gl.TEXTURE0 + i);
        gl.bindTexture(gl.TEXTURE_2D, textures[i]);
      }
      gl.drawArrays(gl.TRIANGLES, first, count);
    }
    gl.activeTexture(gl.TEXTURE0);
    gl.disable(gl.STENCIL_TEST);
    gl.disable(gl.BLEND);
    gl.bindVertexArray(null);
  }

  dispose() {
    const gl = this.gl;
    for (const texture of this.textures) gl.deleteTexture(texture);
    this.textures.clear();
    this.images.clear();
    gl.deleteBuffer(this.buffer);
    gl.deleteVertexArray(this.vao);
    gl.deleteProgram(this.program);
  }
}
