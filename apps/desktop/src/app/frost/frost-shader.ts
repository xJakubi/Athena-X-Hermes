/** Light and pictures behind frosted glass. Without a finished picture to draw, the glass turns see-through instead. */

export const VERTEX = `#version 300 es
uniform vec2 u_size; out vec2 v_p;
void main() { vec2 q = vec2(gl_VertexID & 1, gl_VertexID >> 1); v_p = q * u_size; gl_Position = vec4(q.x * 2. - 1., 1. - q.y * 2., 0., 1.); }`

export const FRAGMENT = `#version 300 es
precision highp float;
in vec2 v_p; out vec4 o;
uniform vec2 u_size; uniform vec3 u_ptr;
uniform float u_time, u_was, u_turn, u_clear, u_open, u_bare;
uniform sampler2D u_old, u_new;
const vec3 ICE = vec3(.43, .66, 1.);
float hash(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
float vnoise(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * f * (f * (f * 6. - 15.) + 10.); return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y); }
float ease(float x) { x = clamp(x, 0., 1.); return x * x * (3. - 2. * x); }
vec3 pic(vec2 uv, float k, float lod) { uv = clamp(1. - abs(1. - mod(uv, 2.)), .001, .999); return mix(textureLod(u_old, uv, lod).rgb, textureLod(u_new, uv, lod).rgb, k); }
void main() {
  vec2 p = v_p, uv = p / u_size; float k = ease(u_turn), f = vnoise(p * .018) * .6 + vnoise(p * .055 + 7.) * .4;
  float s = mix(u_was, step(.0001, u_turn), k) * (1. - u_bare);
  // The frost goes from the middle outwards, in patches.
  float clear = smoothstep(0., .55, u_clear * 1.75 - length(uv - .5) * 1.27 - f * .26), r = mix(.1, .034, u_open) * (.55 + .9 * f) * (1. - clear);
  // Every pixel looks through its own bit of frost, which is what makes it grain and not blur.
  vec3 img = vec3(0.); vec2 cell = floor(gl_FragCoord.xy);
  for (int i = 0; i < 12; i++) { float n = float(i); vec2 j = vec2(hash(cell + n * 3.17), hash(cell + n * 7.71 + 4.)) - .5; img += pic(uv + j * r * vec2(1., u_size.x / u_size.y), k, 3. * min(1., r * 14.)); } img /= 12.;
  vec2 a = u_size * vec2(.5 + .3 * sin(u_time * .33), .52 + .2 * sin(u_time * .47)), b = u_size * vec2(.5 - .33 * sin(u_time * .27 + .8), .4 + .2 * cos(u_time * .39)); a = mix(a, u_ptr.xy, u_ptr.z * .8);
  float w = u_size.y * u_size.y; vec3 glow = vec3(.022, .023, .028) + ICE * .62 * exp(-dot(p - a, p - a) / (w * .11)) + vec3(.62, .66, .75) * .5 * exp(-dot(p - b, p - b) / (w * .05));
  float grain = hash(cell + 31.) - .5; vec3 c = mix(glow, img, s) * (.86 + .22 * f) + vec3(.045, .049, .058) * smoothstep(.9, 0., uv.y) + grain * .05;
  float there = 1. - clear * u_bare; o = vec4(clamp(mix(c, img, clear * (1. - u_bare)), 0., 1.) * there, there);
}`
