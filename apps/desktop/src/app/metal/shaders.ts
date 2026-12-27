/** How much one call can hold. The shaders are compiled for exactly these numbers. */
export const MAX_SHAPES = 64
export const MAX_WAVES = 6
export const MAX_BALLS = 24
export const HILL_POINTS = 64

/** One quad around the shapes, in the host's own pixels; `u_pad` is how far the canvas reaches past the host. */
export const VERTEX = `#version 300 es
uniform vec4 u_quad; uniform vec2 u_size; uniform float u_pad; out vec2 v_p;
void main() { vec2 q = vec2(gl_VertexID & 1, gl_VertexID >> 1); v_p = mix(u_quad.xy, u_quad.zw, q); vec2 c = (v_p + u_pad) / u_size * 2. - 1.; gl_Position = vec4(c.x, -c.y, 0., 1.); }`

const NOISE = `
float hash(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
float vnoise(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * f * (f * (f * 6. - 15.) + 10.); return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y); }`

/**
 * Metal seen from the front. Every shape is a distance; shapes of one call melt together, and the slope of the melted
 * distance is what the light falls on. Kinds: 0 box, 1 segment, 2 arc, 4 tank, 5 hills.
 */
export const FLAT = `#version 300 es
precision highp float;
in vec2 v_p; out vec4 o;
uniform float u_px, u_time, u_liquid, u_grain, u_halo, u_alpha, u_scale, u_fade; uniform int u_n;
uniform vec4 u_edge, u_a[${MAX_SHAPES}], u_b[${MAX_SHAPES}], u_c[${MAX_SHAPES}], u_wave[${MAX_WAVES}], u_face; uniform vec3 u_ice; uniform float u_h[${HILL_POINTS}];
${NOISE}
float rbox(vec2 p, vec2 b, float r) { r = min(r, min(b.x, b.y)); vec2 q = abs(p) - b + r; return length(max(q, 0.)) + min(max(q.x, q.y), 0.) - r; }
float smax(float a, float b, float k) { float h = clamp(.5 + .5 * (a - b) / k, 0., 1.); return mix(b, a, h) + k * h * (1. - h); }
// The same outline with rounded shoulders inside, so a thick bevel has no creases.
float pillow(vec2 p, vec2 b, float r, float k) { float d = rbox(p, b, r); if (d > -.5) return d; vec2 q = abs(p) - b; float s = smax(q.x, q.y, k) - k * .25; return mix(d, min(s, -.5), smoothstep(-.5, -k * .5, d)); }
float wave(float x) { float s = 0.; for (int i = 0; i < ${MAX_WAVES}; i++) { vec4 w = u_wave[i]; if (w.z == 0.) continue; float d = abs(x - w.x) - w.y * 460.; s += w.z * exp(-w.y * 3.2) * (exp(-d * d / 900.) + .9 * exp(-w.y * 9.) * exp(-pow(x - w.x, 2.) / 1500.)); } return s; }
float hill(float u) { float f = clamp(u, 0., 1.) * float(${HILL_POINTS - 1}); int i = int(f); float t = fract(f); float a = u_h[max(i - 1, 0)], b = u_h[i], c = u_h[min(i + 1, ${HILL_POINTS - 1})], d = u_h[min(i + 2, ${HILL_POINTS - 1})];
  return b + .5 * t * (c - a + t * (2. * a - 5. * b + 4. * c - d + t * (3. * (b - c) + d - a))); }
float one(vec2 p, vec4 a, vec4 b, vec4 c) {
  int kind = int(c.x + .5);
  if (kind == 0) { vec2 q = p - a.xy; if (c.y != 0.) { float s = sin(-c.y), k = cos(c.y); q = vec2(q.x * k - q.y * s, q.x * s + q.y * k); } return b.y > b.x + 1. ? pillow(q, a.zw, b.x, b.y * 1.6) : rbox(q, a.zw, b.x); }
  if (kind == 1) { vec2 pa = p - a.xy, ba = a.zw - a.xy; float h = clamp(dot(pa, ba) / max(dot(ba, ba), 1e-3), 0., 1.); return length(pa - ba * h) - mix(b.x, c.y, h); }
  if (kind == 2) { vec2 q = p - a.xy; float mid = c.y + c.z * .5, half_ = c.z * .5; float s = sin(-mid), k = cos(mid); q = vec2(q.x * k - q.y * s, q.x * s + q.y * k); float an = clamp(atan(q.y, q.x), -half_, half_); return length(q - a.z * vec2(cos(an), sin(an))) - a.w; }
  if (kind == 4) { float top = a.y + a.w - c.y * a.w * 2. + sin(p.x * .045 + u_time * 2.1 + c.w * 7.) * c.z + sin(p.x * .021 - u_time * 1.3) * c.z * 1.4 - wave(p.x); return smax(pillow(p - a.xy, a.zw, b.x, b.y * 1.2), (top - p.y) * .9, 7.); }
  float u = (p.x - a.x) / (a.z * 2.) + .5, e = .008, y = a.y + a.w - hill(u) * a.w * 2., s = (hill(u + e) - hill(u - e)) * a.w * 2. / (2. * e * a.z * 2.);
  return max(rbox(p - a.xy, a.zw + vec2(0., 30.), b.x), (y - p.y - wave(p.x)) / sqrt(1. + s * s));
}
// distance, rim, light, and how much of it is metal all through instead of a dark window
vec4 scene(vec2 p) {
  float d = 1e4, rim = 2., lit = 0., full = 0.;
  for (int i = 0; i < u_n; i++) {
    vec4 b = u_b[i], c = u_c[i]; int kind = int(c.x + .5); vec2 w = p; if (kind == 0 && c.z > 0.) w.y += p.y < u_a[i].y ? wave(p.x) * c.z : -wave(p.x) * .3 * c.z;
    float e = one(w, u_a[i], b, c), k = max(b.w, .01);
    float own = kind != 0 || c.w > 1.5 ? 1. : 0.;
    if (kind == 0 && c.w > .5 && c.w < 1.5) { float h = clamp(.5 - .5 * (d + e) / k, 0., 1.); d = mix(d, -e, h) + k * h * (1. - h); continue; }
    if (d > 9e3) { d = e; rim = b.y; lit = b.z; full = own; continue; }
    float h = clamp(.5 + .5 * (d - e) / k, 0., 1.); d = mix(d, e, h) - k * h * (1. - h); rim = mix(rim, b.y, h); lit = mix(lit, b.z, h); full = mix(full, own, h);
  }
  return vec4(d, rim, lit, full);
}
// A dark studio: a strip light above, a thin one behind it, the accent from below.
vec3 studio(vec3 n) {
  float u = -n.y * .82 + n.x * .28; vec3 c = vec3(.035, .037, .043);
  c += vec3(.93, .95, 1.) * smoothstep(.34, .52, u) * (1. - smoothstep(.72, .93, u)); c += vec3(.5, .53, .6) * smoothstep(.95, 1., u);
  c += u_ice * .8 * smoothstep(.18, .75, -u) * (1. - smoothstep(.8, 1., -u)); c += vec3(.3, .33, .4) * smoothstep(.08, .13, u) * (1. - smoothstep(.15, .22, u));
  return c;
}
float swell(vec2 p) { float t = u_time * .22; vec2 q = p * .0085 * u_scale; q += vec2(vnoise(q * .9 + t), vnoise(q * .9 + 7.3 - t)) * 1.6; return vnoise(q + vec2(t * .7, -t)) + .45 * vnoise(q * 2.1 - t * 1.3); }
void main() {
  vec2 p = v_p; vec4 m = scene(p); float d = m.x;
  if (d > 60.) discard;
  vec2 e = vec2(.6, 0.), g = vec2(scene(p + e.xy).x - scene(p - e.xy).x, scene(p + e.yx).x - scene(p - e.yx).x); g /= max(length(g), 1e-4);
  float t = clamp(-d / max(m.y, .01), 0., 1.), z = sqrt(1. - (1. - t) * (1. - t)); vec3 n = vec3(g * (1. - t), z + .02);
  if (u_liquid > 0.) { vec2 s = vec2(4., 0.); float a = swell(p); n.xy += vec2(swell(p + s.xy) - a, swell(p + s.yx) - a) * -14. * u_liquid * smoothstep(0., .35, t); }
  n = normalize(n);
  float window = (1. - smoothstep(7., 9., m.y)) * (1. - m.w), solid = max(min(u_liquid * 3., 1.), m.w);
  float flatness = mix(smoothstep(.5, 1., t) * mix(1., .55, smoothstep(6., 16., m.y)), 0., solid);
  vec3 s = studio(n); float tiny = m.w * (1. - smoothstep(4., 13., m.y)); s += vec3(.5, .54, .62) * tiny * smoothstep(-.75, .5, -n.y + .25 * n.z) * z; vec3 c = mix(s, u_face.rgb, flatness); float inner = smoothstep(.25, .95, t) * window * (1. - solid);
  c = mix(c, mix(s * .72 + u_ice * m.z * .3, u_face.rgb, smoothstep(.25, .95, t)), window * (1. - solid));
  float spin = u_time * 2.4 + p.x * .02; vec3 l = normalize(vec3(cos(spin), sin(spin) * .8, .75)); float shine = 1. - window * smoothstep(.6, 1., t);
  c += u_ice * m.z * shine * (.55 * pow(max(dot(n, l), 0.), 16.) + .3 * pow(1. - z, 1.5)); c += vec3(.9, .95, 1.) * max(m.z - 1., 0.) * .4 * shine;
  float inside = smoothstep(u_px * .7, -u_px * .7, d), a = inside * mix(1., u_face.a, inner);
  // Gone before the canvas ends: cut off there, a glow shows the canvas as a box.
  vec2 room = min(p - u_edge.xy, u_edge.zw - p); float fade = u_fade > 0. ? smoothstep(0., u_fade, min(room.x, room.y)) : 1.;
  float halo = exp(-max(d, 0.) / 11.) * (1. - inside) * m.z * .24 * u_halo * fade;
  o = vec4(c * a + u_ice * halo, clamp(a + halo * .8, 0., 1.)) * u_alpha;
}`

/** Drops in three dimensions, in a dark studio of their own. */
export const DEEP = `#version 300 es
precision highp float; in vec2 v_p; out vec4 o;
uniform vec4 u_quad, u_ball[${MAX_BALLS}]; uniform int u_n; uniform float u_time, u_px, u_k, u_spike, u_rough, u_alpha, u_beat; uniform vec3 u_ice; uniform vec2 u_look;
${NOISE}
mat2 rot(float a) { float s = sin(a), c = cos(a); return mat2(c, -s, s, c); }
float map(vec3 p) {
  float d = 1e3; for (int i = 0; i < u_n; i++) { float e = length(p - u_ball[i].xyz) - u_ball[i].w, h = clamp(.5 + .5 * (d - e) / u_k, 0., 1.); d = mix(d, e, h) - u_k * h * (1. - h); }
  if (u_rough > 0.) d += (sin(p.x * 3.1 + u_time * 1.3) * sin(p.y * 2.7 - u_time) * sin(p.z * 3.3 + u_time * .8)) * .16 * u_rough;
  if (u_spike > 0.) { vec3 q = normalize(p + 1e-4); q.xz *= rot(u_time * .25); q.xy *= rot(u_time * .17); float s = 0.; vec3 a = abs(q) * 5.2; s = pow(abs(sin(a.x * 1.7) * sin(a.y * 1.7) * sin(a.z * 1.7)), 1.3); d -= s * u_spike * (.75 + .25 * sin(u_time * 5. + q.y * 6.)); }
  return d;
}
vec3 room(vec3 r) {
  float a = atan(r.x, r.z); vec3 c = vec3(.02, .022, .028) + vec3(.05, .055, .065) * smoothstep(-.2, .9, r.y);
  c += vec3(1., 1.02, 1.08) * 1.25 * smoothstep(.42, .5, r.y) * (1. - smoothstep(.72, .8, r.y)) * smoothstep(1.5, 1.2, abs(a + .5));
  c += vec3(.75, .8, .9) * smoothstep(.06, .1, r.y) * (1. - smoothstep(.13, .18, r.y)) * smoothstep(1.9, 1.5, abs(a - .9));
  c += vec3(1.) * .9 * smoothstep(.16, .1, abs(a - 1.75)) * smoothstep(-.35, .1, r.y) * (1. - smoothstep(.5, .75, r.y));
  c += u_ice * 1.15 * smoothstep(-.12, -.5, r.y) * (1. - smoothstep(-.72, -.98, -abs(r.y))) * (.55 + .45 * sin(a * 1.0 + .6));
  return c;
}
vec4 ray(vec2 at_) {
  vec2 half_ = (u_quad.zw - u_quad.xy) * .5, uv = (at_ - (u_quad.xy + half_)) / min(half_.x, half_.y); uv.y = -uv.y;
  vec3 ro = vec3(0., 0., 4.2), rd = normalize(vec3(uv, -2.75)); ro.yz *= rot(u_look.y); rd.yz *= rot(u_look.y); ro.xz *= rot(u_look.x); rd.xz *= rot(u_look.x);
  float t = 1.6, near = 1e3, d; bool hit = false; vec3 p;
  for (int i = 0; i < 80; i++) { p = ro + rd * t; d = map(p); near = min(near, d / t); if (d < .0012 * t) { hit = true; break; } t += d * (u_spike > 0. ? .55 : .82); if (t > 8.) break; }
  float px = u_px / min(half_.x, half_.y) * .42, cover = hit ? 1. : 0., halo = exp(-near * 16.) * .22 * (1. + u_beat);
  if (cover <= 0.) { return vec4(u_ice * halo, halo * .8) * u_alpha * smoothstep(1., .72, max(abs(at_.x - u_quad.x - half_.x) / half_.x, abs(at_.y - u_quad.y - half_.y) / half_.y)); }
  vec2 e = vec2(.0016, 0.); vec3 n = normalize(vec3(map(p + e.xyy) - map(p - e.xyy), map(p + e.yxy) - map(p - e.yxy), map(p + e.yyx) - map(p - e.yyx)));
  vec3 r = reflect(rd, n); float f = pow(1. - max(dot(n, -rd), 0.), 4.), ao = clamp(map(p + n * .22) / .22, .25, 1.), self_ = clamp(map(p + r * .5) / .4, .3, 1.);
  vec3 c = room(r) * mix(.86, 1.1, f) * self_ * mix(.6, 1., ao); c += u_ice * f * .38 + u_ice * u_beat * .16 * (1. - max(dot(n, -rd), 0.));
  c = c / (1. + c * .16); return vec4(c, 1.) * cover * u_alpha + vec4(u_ice * halo, halo * .8) * (1. - cover) * u_alpha;
}
void main() { vec2 e = vec2(.25, .25) * u_px; o = .25 * (ray(v_p + e) + ray(v_p - e) + ray(v_p + vec2(e.x, -e.y)) + ray(v_p + vec2(-e.x, e.y))); }`
