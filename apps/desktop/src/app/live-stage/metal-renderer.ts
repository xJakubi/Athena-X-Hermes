import { CORNER } from '../metal/shapes'

import { bodiesOf, MAX_DROPS, type Metal } from './metal'

/**
 * Draws the message box and its drops as one piece of metal: a flat distance field with a bevelled rim, so shapes that
 * touch melt into each other and tear apart with a real neck. The box's inside stays flat and dark for its text.
 */

const VERTEX = `#version 300 es
void main() {
  vec2 p = vec2((gl_VertexID << 1) & 2, gl_VertexID & 2);
  gl_Position = vec4(p * 2.0 - 1.0, 0.0, 1.0);
}`

const FRAGMENT = `#version 300 es
precision highp float;
uniform vec2 u_size;
uniform float u_ratio, u_time, u_ember;
uniform vec4 u_box;   // center, half size
uniform vec3 u_line;  // progress, flash, strength
uniform int u_count;
uniform vec4 u_shape[${MAX_DROPS}]; // center, half size
uniform vec4 u_look[${MAX_DROPS}];  // corner radius, rim, light, blend
out vec4 color;

float box(vec2 p, vec2 b, float r) {
  r = min(r, min(b.x, b.y));
  vec2 q = abs(p) - b + r;
  return length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - r;
}

// distance, rim width, light
vec3 scene(vec2 p) {
  float d = box(p - u_box.xy, u_box.zw, ${CORNER.toFixed(1)}), rim = 2.3, lit = 0.0;
  for (int i = 0; i < u_count; i++) {
    vec4 s = u_shape[i], l = u_look[i];
    float e = box(p - s.xy, s.zw, l.x), k = max(l.w, 0.01);
    float h = clamp(0.5 + 0.5 * (d - e) / k, 0.0, 1.0);
    d = mix(d, e, h) - k * h * (1.0 - h);
    rim = mix(rim, l.y, h);
    lit = mix(lit, l.z, h);
  }
  return vec3(d, rim, lit);
}

// A dark studio: a strip light above, a thin one behind it, an ice-blue one from below.
vec3 studio(vec3 n) {
  float u = -n.y * 0.82 + n.x * 0.28;
  vec3 c = vec3(0.035, 0.037, 0.043);
  c += vec3(0.93, 0.95, 1.0) * smoothstep(0.34, 0.52, u) * (1.0 - smoothstep(0.72, 0.93, u));
  c += vec3(0.5, 0.53, 0.6) * smoothstep(0.95, 1.0, u);
  c += vec3(0.2, 0.4, 0.82) * smoothstep(0.18, 0.75, -u) * (1.0 - smoothstep(0.8, 1.0, -u));
  c += vec3(0.3, 0.33, 0.4) * smoothstep(0.08, 0.13, u) * (1.0 - smoothstep(0.15, 0.22, u));
  return c;
}

void main() {
  vec2 p = vec2(gl_FragCoord.x, u_size.y * u_ratio - gl_FragCoord.y) / u_ratio;
  vec3 m = scene(p);
  float d = m.x, px = 1.0 / u_ratio;
  if (d > 60.0) { color = vec4(0.0); return; }

  vec2 e = vec2(0.6, 0.0);
  vec2 g = vec2(scene(p + e.xy).x - scene(p - e.xy).x, scene(p + e.yx).x - scene(p - e.yx).x);
  g /= max(length(g), 1e-4);

  float t = clamp(-d / m.y, 0.0, 1.0), z = sqrt(1.0 - (1.0 - t) * (1.0 - t));
  vec3 n = normalize(vec3(g * (1.0 - t), z + 0.02));
  vec3 ice = mix(vec3(0.43, 0.66, 1.0), vec3(0.95, 0.5, 0.28), u_ember);
  vec3 face = vec3(0.063, 0.063, 0.071);
  float window = 1.0 - smoothstep(7.0, 9.0, m.y);
  vec3 c = mix(studio(n), face, smoothstep(0.5, 1.0, t) * mix(1.0, 0.55, smoothstep(6.0, 16.0, m.y)));
  c = mix(c, mix(studio(n) * 0.72 + ice * m.z * 0.3, face, smoothstep(0.25, 0.95, t)), window);

  float spin = u_time * 2.4 + p.x * 0.02;
  vec3 l = normalize(vec3(cos(spin), sin(spin) * 0.8, 0.75));
  float shine = 1.0 - window * smoothstep(0.6, 1.0, t);
  c += ice * m.z * shine * (0.55 * pow(max(dot(n, l), 0.0), 16.0) + 0.3 * pow(1.0 - z, 1.5));
  c += vec3(0.9, 0.95, 1.0) * max(m.z - 1.0, 0.0) * 0.4 * shine;

  // The line under the box: how many of the subagents are back.
  vec2 q = p - u_box.xy;
  float u = clamp(q.x / u_box.z * 0.5 + 0.5, 0.0, 1.0);
  float on = (1.0 - smoothstep(1.0, 1.0 + px, abs(q.y - u_box.w + 1.0))) *
             smoothstep(u_box.z - 2.0, u_box.z - 6.0, abs(q.x));
  vec3 tint = u < 0.84 ? mix(ice, vec3(0.81, 0.83, 0.86), u / 0.84)
                       : mix(vec3(0.81, 0.83, 0.86), vec3(0.29, 0.29, 0.32), (u - 0.84) / 0.16);
  tint = mix(tint, vec3(1.0), u_line.y * 0.8);
  float power = mix(u_line.z, 1.0, smoothstep(u_line.x + 0.01, u_line.x - 0.01, u) * step(0.001, u_line.x));

  float inside = smoothstep(px * 0.7, -px * 0.7, d);
  c = mix(c, tint, on * power);
  float halo = exp(-max(d, 0.0) / 11.0) * (1.0 - inside) * (m.z * 0.24 + u_line.y * 0.2) +
               exp(-abs(q.y - u_box.w) / 5.0) * step(abs(q.x), u_box.z - 3.0) * step(0.0, d) * power * 0.2;
  color = vec4(c * inside + ice * halo, clamp(inside + halo * 0.8, 0.0, 1.0));
}`

export interface MetalRenderer {
  dispose: () => void
  draw: (metal: Metal, strength: number) => void
  resize: (width: number, height: number, ratio: number) => void
}

/** Null without WebGL2; the stage then shows its text on a plain ground. */
export function createMetalRenderer(canvas: HTMLCanvasElement): MetalRenderer | null {
  const gl = canvas.getContext('webgl2', { alpha: true, antialias: false, premultipliedAlpha: true })

  if (!gl) {
    return null
  }

  const program = gl.createProgram()

  for (const [type, source] of [
    [gl.VERTEX_SHADER, VERTEX],
    [gl.FRAGMENT_SHADER, FRAGMENT]
  ] as const) {
    const shader = gl.createShader(type)

    if (!shader) {
      return null
    }

    gl.shaderSource(shader, source)
    gl.compileShader(shader)
    gl.attachShader(program, shader)
    gl.deleteShader(shader)
  }

  gl.linkProgram(program)

  if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
    console.warn('[live-stage] metal shader', gl.getProgramInfoLog(program))
    gl.deleteProgram(program)

    return null
  }

  const at = (name: string) => gl.getUniformLocation(program, name)

  const uniform = {
    box: at('u_box'),
    count: at('u_count'),
    ember: at('u_ember'),
    line: at('u_line'),
    look: at('u_look'),
    ratio: at('u_ratio'),
    shape: at('u_shape'),
    size: at('u_size'),
    time: at('u_time')
  }

  const shapes = new Float32Array(MAX_DROPS * 4)
  const looks = new Float32Array(MAX_DROPS * 4)
  let size = { height: 1, ratio: 1, width: 1 }

  return {
    dispose: () => {
      gl.deleteProgram(program)
      gl.getExtension('WEBGL_lose_context')?.loseContext()
    },
    draw: (metal, strength) => {
      const bodies = bodiesOf(metal)

      bodies.forEach((body, index) => {
        shapes.set([body.x, body.y, body.hw, body.hh], index * 4)
        looks.set([body.radius, body.rim, body.lit, body.blend], index * 4)
      })

      gl.viewport(0, 0, canvas.width, canvas.height)
      gl.useProgram(program)
      gl.uniform2f(uniform.size, size.width, size.height)
      gl.uniform1f(uniform.ratio, size.ratio)
      gl.uniform1f(uniform.time, metal.clock % 1000)
      gl.uniform1f(uniform.ember, metal.ember)
      gl.uniform4f(uniform.box, metal.box.x, metal.box.y, metal.box.hw, metal.box.hh)
      gl.uniform3f(uniform.line, metal.line, metal.flash, strength)
      gl.uniform1i(uniform.count, bodies.length)
      gl.uniform4fv(uniform.shape, shapes)
      gl.uniform4fv(uniform.look, looks)
      gl.drawArrays(gl.TRIANGLES, 0, 3)
    },
    resize: (width, height, ratio) => {
      size = { height: Math.round(height * ratio) / ratio, ratio, width }
      canvas.width = Math.max(1, Math.round(width * ratio))
      canvas.height = Math.max(1, Math.round(height * ratio))
    }
  }
}
