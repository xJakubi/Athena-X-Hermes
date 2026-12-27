import { ROBOT_SCENE } from './robot-body'

/** The face, the light and the shading. The face is one set of morphing parameters, so any mood can become any other. */
const FACE = `
float slab(vec2 p, vec2 b, float r) { vec2 q = abs(p) - b + r; return length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - r; }

float eyeShape(vec2 p, float open) {
  vec2 s = vec2(0.09, max(0.135 * open, 0.017)) * u_eye.z;
  // Shut, it is a soft curve rather than a line.
  p.y -= smoothstep(0.4, 0.0, open) * (p.x * p.x * 7.0 - 0.025);
  float d = slab(p, s, min(s.x, s.y));
  // The cheek rises: a smiling eye is the same eye with its lower half pushed up.
  float cheek = slab(p + vec2(0.0, mix(0.42, 0.085, u_mood.x)), s * vec2(1.35, 1.0) + 0.012, min(s.x, s.y));
  d = max(d, -cheek);
  // The brow comes down at the inner end when angry, at the outer end when sad.
  float brow = s.y * (1.05 - 0.55 * abs(u_mood.y)) + u_mood.y * p.x * 0.95;
  return max(d, (p.y - brow) * 0.8);
}

/** The glow around what is lit of the eye, not around the part the cheek covers. */
float eyeGlow(vec2 p, float open) {
  vec2 s = vec2(0.2, mix(0.075 + 0.17 * open, 0.13, u_mood.x)) * u_eye.z;
  vec2 q = (p - vec2(0.0, 0.085 * u_mood.x)) / s;
  return exp(-dot(q, q) * 1.5) * 0.36;
}

float heart(vec2 p) {
  p.x = abs(p.x);
  p.y += 0.035;
  p /= 0.15;
  if (p.y + p.x > 1.0) return (length(p - vec2(0.25, 0.75)) - 0.3535) * 0.15;
  vec2 a = p - vec2(0.0, 1.0), b = p - 0.5 * max(p.x + p.y, 0.0);
  return sqrt(min(dot(a, a), dot(b, b))) * sign(p.x - p.y) * 0.15;
}

float glyph(vec2 p, int id) {
  if (id == 1) return min(heart(p - vec2(-0.2, -0.05)), heart(p - vec2(0.2, -0.05)));
  if (id == 2) {
    vec2 q = p - vec2(0.0, 0.08);
    float hook = abs(length(q) - 0.095) - 0.026;
    hook = (q.x < 0.0 && q.y < 0.02) ? length(q - vec2(-0.095, 0.02)) - 0.026 : hook;
    float stem = slab(p - vec2(0.0, -0.055), vec2(0.026, 0.045), 0.02);
    return min(min(hook, stem), length(p - vec2(0.0, -0.165)) - 0.032);
  }
  if (id == 3) return min(slab(p - vec2(0.0, 0.06), vec2(0.034, 0.13), 0.03), length(p - vec2(0.0, -0.15)) - 0.038);
  if (id == 4) {
    float d = 1e3;
    for (int i = -1; i < 2; i++) {
      float hop = max(0.0, sin(u_time * 5.0 - float(i) * 0.9));
      d = min(d, length(p - vec2(float(i) * 0.16, hop * 0.07 - 0.02)) - 0.045);
    }
    return d;
  }
  if (id == 5) {
    vec2 q = vec2(abs(p.x) - 0.2, p.y);
    return min(slab(rot(q, 0.785), vec2(0.115, 0.024), 0.02), slab(rot(q, -0.785), vec2(0.115, 0.024), 0.02));
  }
  // Lines of code rolling up the glass.
  float row = floor(p.y / 0.085 - u_time * 2.2), y = (fract(p.y / 0.085 - u_time * 2.2) - 0.5) * 0.085;
  float len = 0.08 + 0.26 * fract(sin(row * 91.7) * 437.5), from = -0.3 + 0.07 * floor(3.0 * fract(sin(row * 17.3) * 91.1));
  return max(slab(vec2(p.x - from - len * 0.5, y), vec2(len * 0.5, 0.018), 0.018), abs(p.y) - 0.25);
}

/** Light on the glass at head-local x/y, blush in y. */
vec2 face(vec2 p) {
  // Each shell shows a different part of its glass.
  p.y += u_kind == 2 ? 0.075 : -0.01;
  vec2 look = u_eye.xy * vec2(0.13, 0.08);
  vec2 q = p - look;
  float d = min(eyeShape(vec2(-q.x - 0.2, q.y), u_open.x), eyeShape(vec2(q.x - 0.2, q.y), u_open.y));
  vec2 m = q - vec2(0.0, -0.155);
  float line = abs(m.y - u_mood.z * (m.x * m.x * 7.0 - 0.025)) - 0.013;
  float mouth = max(line, abs(m.x) - 0.075);
  mouth = mix(mouth, length(m / vec2(0.055, 0.02 + 0.06 * u_mood.w)) * 0.03 - 0.03, smoothstep(0.05, 0.3, u_mood.w));
  float shown = smoothstep(0.08, 0.35, abs(u_mood.z) + u_mood.w);
  float px = u_soft;
  float lit = max(smoothstep(px, -px, d), smoothstep(px, -px, mouth) * shown * 0.9);
  float halo = max(eyeGlow(vec2(-q.x - 0.2, q.y), u_open.x), eyeGlow(vec2(q.x - 0.2, q.y), u_open.y));
  if (u_glyph > 0) {
    float g = glyph(p - look * 0.5, u_glyph);
    lit = mix(lit, smoothstep(px, -px, g), u_glyph_mix);
    halo = mix(halo, exp(-max(g, 0.0) * 15.0) * 0.3, u_glyph_mix);
  }
  vec2 c = vec2(abs(q.x) - 0.33, q.y + 0.13);
  return vec2(lit + halo, exp(-dot(c, c) * 190.0) * u_blush);
}
`

const SHADING = `
vec3 normalAt(vec3 p) {
  const vec2 k = vec2(1.0, -1.0);
  const float h = 0.0022;
  return normalize(k.xyy * scene(p + k.xyy * h).x + k.yyx * scene(p + k.yyx * h).x +
                   k.yxy * scene(p + k.yxy * h).x + k.xxx * scene(p + k.xxx * h).x);
}

float strip(float x, float w, float e) { return smoothstep(w + e, w, abs(x)); }

vec3 studio(vec3 d, float rough) {
  float key = strip(d.x * 0.8 + d.y * 0.5 - 0.5, 0.13, 0.05 + rough) * smoothstep(-0.7, 0.2, d.y);
  float fill = strip(d.x * 0.92 - d.y * 0.25 + 0.74, 0.06, 0.04 + rough) * 0.7;
  float top = smoothstep(0.3 - rough, 1.0, d.y);
  return vec3(0.03) + vec3(1.02, 1.03, 1.07) * key + vec3(0.75, 0.8, 0.9) * fill + vec3(0.46) * top
       + u_light * smoothstep(-0.1, -0.9, d.y) * 0.34;
}

vec3 shade(vec3 p, vec3 n, vec3 v, float id) {
  float ao = clamp(0.35 + 0.65 * scene(p + n * 0.09).x / 0.08, 0.0, 1.0);
  float rim = pow(1.0 - clamp(dot(n, -v), 0.0, 1.0), 3.0);
  float key = clamp(dot(n, normalize(vec3(0.5, 0.8, 0.7))) * 0.6 + 0.4, 0.0, 1.0);
  vec3 r = reflect(v, n);
  vec3 glow = u_light * u_glow;

  if (id < 1.5) {
    vec3 c = vec3(0.4, 0.405, 0.425) * key + studio(r, 0.22) * 0.62;
    c = mix(c, c * vec3(1.3, 0.6, 0.54), u_heat * 0.5);
    return c * ao + glow * rim * 0.55;
  }
  if (id < 2.5) {
    vec3 q = u_head * (u_root * (p - u_root_at) - u_head_at);
    vec3 c = vec3(0.008, 0.009, 0.012) + studio(r, 0.03) * (0.1 + 0.5 * rim);
    if (q.z > 0.0) {
      vec2 f = face(q.xy);
      vec3 ink = mix(u_light * 1.1 + 0.34, vec3(1.0, 0.33, 0.24), u_heat);
      c += ink * f.x * 1.15 + vec3(1.0, 0.36, 0.5) * f.y * 0.75;
    }
    return c;
  }
  if (id < 3.5) return (vec3(0.17, 0.175, 0.195) * key + studio(r, 0.3) * 0.16 + vec3(0.2) * rim) * ao + glow * rim * 0.3;
  if (id < 4.5) {
    // A lamp behind milk glass: bright in the middle, coloured at the edge.
    float core = pow(clamp(dot(n, -v), 0.0, 1.0), 3.0);
    return mix(u_light, vec3(1.0, 0.33, 0.24), u_heat) * (0.4 + 0.75 * u_glow) + core * (0.2 + 0.55 * u_glow);
  }
  if (id < 5.5) return (vec3(0.78, 0.79, 0.82) * key + studio(r, 0.3) * 0.12) * ao;
  if (id < 6.5) return (vec3(1.0, 0.68, 0.16) * key + studio(r, 0.12) * 0.3) * ao;
  if (id < 7.5) return (vec3(0.12, 0.125, 0.14) * key + studio(r, 0.16) * 0.34) * ao;
  return (vec3(0.16, 0.24, 0.42) * key + studio(r, 0.2) * 0.15) * ao;
}
`

export const ROBOT_FRAGMENT = `#version 300 es
precision highp float;
uniform vec2 u_res;
uniform float u_time, u_squash, u_hat, u_prop_size, u_glow, u_heat, u_blush, u_glyph_mix, u_soft;
uniform int u_kind, u_prop, u_glyph;
uniform mat3 u_root, u_head, u_body, u_prop_rot;
uniform vec3 u_root_at, u_head_at, u_body_at, u_prop_at, u_light;
uniform vec3 u_arm[6];
uniform vec3 u_leg[4];
uniform vec2 u_ears, u_open;
uniform vec3 u_eye;   // look x, look y, size
uniform vec4 u_mood;  // smile, brow, mouth curve, mouth open
out vec4 color;
${ROBOT_SCENE}
${FACE}
${SHADING}
void main() {
  vec2 uv = (gl_FragCoord.xy * 2.0 - u_res) / u_res.y * 1.5;
  vec3 ro = vec3(0.0, 0.25, 7.0), rd = normalize(vec3(uv, 0.0) - ro);

  // The light he throws on the floor grounds him: a shadow would not show on black.
  vec2 pool = (uv - vec2(u_root_at.x, -1.3)) / vec2(0.72, 0.1);
  float high = clamp(1.0 - u_root_at.y * 0.9, 0.15, 1.0);
  float spill = exp(-dot(pool, pool)) * (0.1 + 0.22 * u_glow) * high;
  vec4 result = vec4(u_light * spill, spill * 0.7);

  float t = 5.2, closest = 1.0, id = 0.0, grazed = t;
  bool hit = false;
  for (int i = 0; i < 84; i++) {
    vec2 s = scene(ro + rd * t);
    if (s.x < closest) { closest = s.x; id = s.y; grazed = t; }
    if (s.x < 0.0018) { hit = true; break; }
    t += s.x;
    if (t > 9.0) break;
  }

  float pixel = 3.0 / u_res.y;
  float cover = hit ? 1.0 : smoothstep(pixel, 0.0, closest);
  if (cover > 0.0) {
    vec3 p = ro + rd * (hit ? t : grazed);
    vec3 c = shade(p, normalAt(p), rd, id);
    c = c / (1.0 + c * 0.22);
    c += (fract(sin(dot(gl_FragCoord.xy, vec2(12.9898, 78.233)) + u_time) * 43758.5453) - 0.5) * 0.03;
    result = mix(result, vec4(max(c, 0.0), 1.0), cover);
  }
  color = result;
}`
