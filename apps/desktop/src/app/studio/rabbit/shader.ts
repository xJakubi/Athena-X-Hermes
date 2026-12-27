export const VERTEX = `#version 300 es
void main() {
  vec2 p = vec2((gl_VertexID << 1) & 2, gl_VertexID & 2);
  gl_Position = vec4(p * 2. - 1., 0., 1.);
}`

/** u_mark: his ears in red, his eyes in green, their glow in blue. */
export const FRAGMENT = `#version 300 es
precision highp float;
uniform sampler2D u_mark;
uniform float u_eyes, u_lod, u_size, u_time, u_twitch, u_wind;
uniform vec2 u_gust;
uniform vec3 u_ink;
out vec4 color;

const vec3 ICE = vec3(.43, .66, 1.);
const float JOINT = .02;

float hash(float n) { return fract(sin(n * 127.1) * 43758.5453); }
float grain(vec2 p) { p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
vec3 mark(vec2 p) {
  vec2 near = step(abs(p), vec2(.995));
  return textureLod(u_mark, p * .5 + .5, u_lod).rgb * near.x * near.y;
}

// The wind comes out of one point: straight ahead, between his eyes. A diagonal one moves that point out to a corner.
vec2 origin() { return vec2(0., -.25) - u_gust * 1.3; }

// Where a point of the moving rabbit comes from in the still drawing. Only turns, folds and shifts: what is straight
// stays straight. calm: the same without the torn strips.
vec2 blow(vec2 p, out float torn, out vec2 calm) {
  float t = u_time, side = p.x < 0. ? -1. : 1.;
  p = p * (1. + u_wind * .008 * sin(t * 19.)) + u_wind * .006 * vec2(sin(t * 61.), sin(t * 53.));

  float above = max(0., p.y - JOINT), rattle = .045 * sin(t * 37. + side) + .03 * sin(t * 23. - side * 2.);
  p.x -= above * u_wind * (side * .17 * (1. - length(u_gust) * .5) + u_gust.x * .27 + rattle * .7);
  p.y += above * u_wind * (.09 - .14 * u_gust.y + rattle * .5);
  calm = p;

  float force = max(u_wind, u_twitch * .5), row = floor((p.y + 1.) * 12.), level = (row + .5) / 12. - 1., tick = floor(t * 12.);
  float sideways = step(.3, length(u_gust));
  torn = step(hash(row * 1.7 + tick * 3.1), force * .19 * smoothstep(-.12, .5, level)) * step(.001, force);
  p.x -= torn * mix(side, sign(u_gust.x), sideways) * (.35 + .65 * hash(row + tick * 7.3)) * .15 * force;
  // Head-on, a strip never pulls the other ear across the middle.
  if (sideways < .5 && p.x * side < 0.) p.x = 0.;
  return p;
}

vec4 shade(vec2 frag) {
  vec2 raw = (frag / u_size * 2. - 1.) * mix(.8216, .9638, u_wind) + vec2(0., .24) + u_gust * .13;
  float torn, t = u_time;
  vec2 calm, p = blow(raw, torn, calm);
  vec3 here = mark(p);
  float ear = here.r, eye = here.g;

  float lean = length(u_gust), beat = floor(t * 11.);
  vec2 ray = raw - origin(), pull = ray / mix(1., 1.9, lean);
  float far = length(pull), turn = atan(ray.y, ray.x) / 6.2832 + .5;

  float trail = 0., lamp = 0., dash = 0.;
  if (u_wind > 0.) {
    // Splinters: a few hard strips the wind takes off his ears.
    float lane = floor(turn * 74. * (1. + lean));
    float reach = (.08 + .26 * hash(lane * 2.3 + beat)) * u_wind * step(.82, hash(lane * 5.1 + beat * 1.3))
      * smoothstep(.2, .45, raw.y) * smoothstep(.12, .3, abs(raw.x));
    if (reach > .01) for (int i = 1; i <= 36; i++) {
      float k = float(i) / 36.;
      trail = max(trail, step(.5, mark(calm - pull * k * reach).r) * (1. - k * .8));
    }

    // The light of his eyes, blown back.
    float jitter = grain(frag + fract(t));
    for (int i = 0; i < 26; i++) {
      float k = (float(i) + jitter) / 26.;
      lamp += mark(calm - pull * k * .62 * u_wind).g * pow(1. - k, 2.2);
    }
    lamp = min(1., lamp * .15) * u_wind;

    // Speed lines: far ahead they are dots, beside him they are long.
    for (int i = 0; i < 2; i++) {
      float k = float(i), n = (30. + 17. * k) * (1. + lean), v = turn * n + k * .37, h = hash(floor(v) * 3.7 + k * 11.);
      float x = fract(.5 / max(far, .05) + t * (1.2 + h * 1.4) + h * 9.), thin = abs(fract(v) - .5) * 6.2832 / n * length(ray);
      dash = max(dash, step(.62, h) * (1. - smoothstep(.004, .006 + .009 * far, thin)) * smoothstep(0., .02, x)
        * (1. - smoothstep(.16, .2 + .16 * h, x)) * smoothstep(.5, .95, far) * mix(.45, 1., smoothstep(-.75, -.2, raw.y)));
    }
    dash *= u_wind;
  }

  float ghost = mark(p - vec2(.035 * sign(raw.x), 0.)).r * torn;
  vec3 body = u_ink * ear + ICE * (trail * .52 + ghost * .55 + dash * .62) * (1. - ear);
  float alpha = max(ear, max(trail * .52, max(ghost * .55, dash * .62)));

  // His eyes: calm blue at rest, headlights while Hermes works.
  float power = mix(.88, 1. + .1 * sin(t * 17.) * u_wind, u_eyes);
  body = body * (1. - eye) + mix(ICE * 1.05, vec3(1.), smoothstep(.35, 1., eye) * u_eyes * .85) * eye * power;
  alpha = max(alpha, eye);

  float bloom = u_eyes * (here.b * .5 + lamp * .85) * (1. - .8 * ear);
  body += (ICE * bloom + vec3(1.) * lamp * u_eyes * .3 * (1. - ear)) * (1. - eye);
  alpha = max(alpha, clamp(bloom * .85, 0., 1.));

  vec2 edge = abs(frag / u_size * 2. - 1.);
  return vec4(min(body, vec3(1.)), alpha) * smoothstep(1., .93, max(edge.x, edge.y));
}

void main() {
  vec4 sum = vec4(0.);
  for (int i = 0; i < 4; i++) sum += shade(gl_FragCoord.xy + vec2(i & 1, i >> 1) * .5 - .25);
  color = sum / 4.;
}`
