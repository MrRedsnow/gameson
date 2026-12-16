export const SEA_IMAGE = "/catan/sea-v4.jpg";

/** Compile both stages before checking the link, so the driver can work in parallel. */
export function createProgram(gl: WebGLRenderingContext, vertex: string, fragment: string): WebGLProgram {
  const program = gl.createProgram();
  if (!program) throw new Error("WebGL program unavailable");
  const shaders: WebGLShader[] = [];
  try {
    const attach = (type: number, source: string) => {
      const shader = gl.createShader(type);
      if (!shader) throw new Error("WebGL shader unavailable");
      shaders.push(shader);
      gl.shaderSource(shader, source);
      gl.compileShader(shader);
      gl.attachShader(program, shader);
    };
    attach(gl.VERTEX_SHADER, vertex);
    attach(gl.FRAGMENT_SHADER, fragment);
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
      const logs = [gl.getProgramInfoLog(program), ...shaders.map(shader => gl.getShaderInfoLog(shader))];
      throw new Error(`WebGL link failed: ${logs.filter(Boolean).join(" ")}`);
    }
    return program;
  } catch (error) {
    gl.deleteProgram(program);
    throw error;
  } finally {
    for (const shader of shaders) gl.deleteShader(shader);
  }
}

export const SEA_VERTEX = `
attribute vec2 a_position;
varying vec2 v_uv;
void main() {
  v_uv = (a_position + 1.0) * 0.5;
  gl_Position = vec4(a_position, 0.0, 1.0);
}`;
export const SEA_FRAGMENT = `
precision highp float;
varying vec2 v_uv;
uniform sampler2D u_texture;
uniform vec2 u_viewport;
uniform vec2 u_textureSize;
uniform vec3 u_sea;
uniform float u_time;
uniform float u_ambient;
void main() {
  vec2 screen = vec2(v_uv.x, 1.0 - v_uv.y) * u_viewport;
  vec2 origin = (u_viewport - vec2(u_sea.x)) * 0.5 + u_sea.yz;
  vec2 uv = (screen - origin) / u_sea.x;
  vec2 p = uv * u_textureSize;
  float phase = u_time * 6.28318530718 / 4.5;
  vec2 wave = 2.2 * vec2(
    2.25 * sin(phase + p.y / 72.0) + 0.75 * sin(2.0 * phase + p.x / 118.0 + p.y / 160.0),
    1.5 * cos(phase + p.x / 96.0 - p.y / 128.0) + 0.5 * sin(2.0 * phase + p.y / 110.0)
  );
  vec4 paintedSea = texture2D(u_texture, clamp(uv + wave / u_textureSize, 0.0, 1.0));
  // Wide, slowly crossing light patches add at most three percent brightness.
  // Forty-five seconds divides the ninety-second clock wrap without a seam.
  float reflectionPhase = u_time * 6.28318530718 / 45.0;
  float lightBand = 0.5 + 0.5 * sin(reflectionPhase + p.x / 430.0 + p.y / 550.0);
  float lightShape = 0.5 + 0.5 * cos(reflectionPhase - p.x / 610.0 + p.y / 480.0);
  float reflection = 1.0 + u_ambient * 0.03 * lightBand * lightShape;
  gl_FragColor = vec4(paintedSea.rgb * reflection, paintedSea.a);
}`;
