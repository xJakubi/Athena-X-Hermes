/**
 * The companion's body as one distance field: silver shell, black glass face, a light inside. Three characters
 * share a skeleton; `u_kind` picks the shell. Every pose is computed on the CPU (rig.ts), so this only draws.
 */
export const ROBOT_VERTEX = `#version 300 es
void main() {
  vec2 p = vec2((gl_VertexID << 1) & 2, gl_VertexID & 2);
  gl_Position = vec4(p * 2.0 - 1.0, 0.0, 1.0);
}`

const SHAPES = `
float smin(float a, float b, float k) { float h = max(k - abs(a - b), 0.0) / k; return min(a, b) - h * h * k * 0.25; }
float box(vec3 p, vec3 b, float r) { vec3 q = abs(p) - b + r; return length(max(q, 0.0)) + min(max(q.x, max(q.y, q.z)), 0.0) - r; }
float egg(vec3 p, vec3 r) { float a = length(p / r), b = length(p / (r * r)); return a * (a - 1.0) / max(b, 1e-4); }
float rod(vec3 p, vec3 a, vec3 b, float r) { vec3 q = p - a, w = b - a; return length(q - w * clamp(dot(q, w) / max(dot(w, w), 1e-5), 0.0, 1.0)) - r; }
float ring(vec3 p, float R, float r) { return length(vec2(length(p.xy) - R, p.z)) - r; }
float disc(vec3 p, float R, float h, float r) { vec2 q = abs(vec2(length(p.xz), p.y)) - vec2(R, h) + r; return length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - r; }
vec2 rot(vec2 p, float a) { float c = cos(a), s = sin(a); return vec2(c * p.x + s * p.y, c * p.y - s * p.x); }
vec2 near(vec2 a, vec2 b) { return a.x < b.x ? a : b; }
`

// Materials: 1 silver, 2 face glass, 3 rubber, 4 light, 5 white, 6 amber, 7 dark metal, 8 screen
const BODY = `
float feathers(vec3 q, float lift, float size) {
  float d = 1e3;
  for (int i = 0; i < 3; i++) {
    float f = float(i);
    vec3 w = q;
    w.xy = rot(w.xy, lift - f * (0.42 + 0.1 * lift));
    float len = size * (1.0 - f * 0.22);
    d = min(d, egg(w - vec3(len * 0.92, 0.0, -0.02 * f), vec3(len, size * 0.25, size * 0.13)));
  }
  return d;
}

// The glass sits in the shell with a gap around it, so the seam is a clean dark line at any size.
vec2 glazed(float shell, float glass) { return near(vec2(max(shell, 0.016 - glass), 1.0), vec2(glass, 2.0)); }

vec2 head(vec3 p) {
  vec3 q = p;
  float side = q.x < 0.0 ? 0.0 : 1.0;
  float lift = mix(u_ears.x, u_ears.y, side);
  q.x = abs(q.x);
  vec2 r;
  if (u_kind == 0) {
    r = glazed(length(p * vec3(1.0, 1.04, 1.0)) - 0.68, box(p - vec3(0.0, 0.02, 0.27), vec3(0.5, 0.33, 0.43), 0.3));
    vec3 e = q - vec3(0.66, 0.1, -0.05);
    e.xy = rot(e.xy, lift * 0.8 + 0.5);
    r = near(r, vec2(egg(e - vec3(0.1, 0.0, 0.0), vec3(0.2, 0.1, 0.15)), 1.0));
    r = near(r, vec2(disc(p - vec3(0.0, -0.69, 0.0), 0.2, 0.05, 0.04), 7.0));
    r = near(r, vec2(disc(p - vec3(0.0, -0.75, 0.0), 0.13, 0.03, 0.02), 4.0));
  } else if (u_kind == 1) {
    float vent = box(vec3(q.x - 0.4, p.y + 0.4, p.z - 0.44), vec3(0.1, 0.012, 0.04), 0.01);
    r = glazed(max(box(p, vec3(0.63, 0.47, 0.44), 0.17), -vent), box(p - vec3(0.0, 0.02, 0.2), vec3(0.5, 0.33, 0.275), 0.12));
    r = near(r, vec2(disc((q - vec3(0.65, 0.0, 0.0)).yxz, 0.17, 0.07, 0.04), 7.0));
    vec3 tip = vec3((u_ears.y - u_ears.x) * 0.16, 0.7 + 0.08 * (u_ears.x + u_ears.y), -0.05);
    r = near(r, vec2(rod(p, vec3(0.0, 0.45, -0.05), tip, 0.026), 1.0));
    r = near(r, vec2(length(p - tip) - 0.075, 4.0));
  } else {
    r = glazed(box(p, vec3(0.58, 0.49, 0.5), 0.44), box(p - vec3(0.0, -0.05, 0.225), vec3(0.475, 0.33, 0.325), 0.28));
    r = near(r, vec2(disc((q - vec3(0.565, 0.04, -0.03)).yxz, 0.13, 0.05, 0.03), 7.0));
    r = near(r, vec2(feathers(q - vec3(0.6, 0.07, -0.06), 0.55 + lift * 0.75, 0.27), 1.0));
  }
  if (u_hat > 0.01) {
    vec3 h = (p - vec3(0.0, u_kind == 1 ? 0.42 : 0.33, -0.02)) / u_hat;
    float dome = max(egg(h, vec3(0.5, 0.36, 0.5)), -h.y);
    dome = min(dome, disc(h - vec3(0.0, 0.01, 0.08), 0.57, 0.022, 0.02));
    dome = smin(dome, max(egg(h, vec3(0.09, 0.42, 0.53)), -h.y), 0.03);
    r = near(r, vec2(dome * u_hat, 6.0));
  }
  return r;
}

vec2 torso(vec3 p) {
  vec2 r;
  if (u_kind == 1) {
    r = vec2(box(p, vec3(0.34, 0.31, 0.27), 0.12), 1.0);
    r = near(r, vec2(box(p - vec3(0.0, 0.04, 0.2), vec3(0.15, 0.07, 0.085), 0.03), 4.0));
  } else {
    r = vec2(egg(p, vec3(0.35, 0.38, 0.31)), 1.0);
    r = near(r, vec2(length(p - vec3(0.0, 0.05, 0.255)) - 0.082, 4.0));
  }
  // A panel line around the waist.
  float seam = (p.y + 0.15) / 0.014;
  r.x += 0.009 * exp(-seam * seam);
  return near(r, vec2(rod(p, vec3(0.0, 0.25, 0.0), vec3(0.0, 0.42, 0.0), 0.12), 3.0));
}

float mitten(vec3 p, vec3 at, float side, float r) {
  return smin(length(p - at) - r, length(p - at - vec3(-side * 0.07, 0.085, 0.045)) - r * 0.42, 0.05);
}

vec2 prop(vec3 p) {
  p /= u_prop_size;
  vec2 r = vec2(1e3, 0.0);
  if (u_prop == 1) {
    r = vec2(box(p, vec3(0.36, 0.022, 0.23), 0.02), 1.0);
    vec3 s = p - vec3(0.0, 0.0, 0.23);
    s.yz = rot(s.yz, -0.35);
    r = near(r, vec2(box(s - vec3(0.0, 0.23, 0.0), vec3(0.36, 0.23, 0.018), 0.018), 7.0));
    r = near(r, vec2(length((s - vec3(0.0, 0.24, 0.012)) * vec3(1.0, 1.0, 3.0)) - 0.045, 4.0));
  } else if (u_prop == 2) {
    r = vec2(ring(p - vec3(0.0, 0.27, 0.0), 0.17, 0.03), 1.0);
    r = near(r, vec2(rod(p, vec3(0.0, -0.06, 0.0), vec3(0.0, 0.09, 0.0), 0.036), 6.0));
  } else if (u_prop == 3) {
    float d = rod(p, vec3(0.0, -0.08, 0.0), vec3(0.0, 0.25, 0.0), 0.04);
    float jaw = max(length(p.xy - vec2(0.0, 0.34)) - 0.12, abs(p.z) - 0.04);
    r = vec2(max(min(d, jaw), -box(p - vec3(0.0, 0.42, 0.0), vec3(0.05, 0.1, 0.2), 0.01)), 1.0);
  } else if (u_prop == 4) {
    vec3 b = vec3(abs(p.x), p.yz);
    b.xz = rot(b.xz, 0.4);
    r = vec2(box(b - vec3(0.19, 0.0, 0.0), vec3(0.19, 0.25, 0.022), 0.012), 5.0);
    r = near(r, vec2(box(b - vec3(0.19, 0.0, 0.035), vec3(0.205, 0.265, 0.014), 0.01), 8.0));
  } else if (u_prop == 5) {
    float cup = max(disc(p, 0.12, 0.13, 0.02), -disc(p - vec3(0.0, 0.05, 0.0), 0.093, 0.12, 0.01));
    r = vec2(min(cup, max(ring(p - vec3(0.12, 0.0, 0.0), 0.075, 0.021), -p.x + 0.1)), 5.0);
  } else if (u_prop == 6) {
    r = vec2(rod(p, vec3(0.0, -0.2, 0.0), vec3(0.0, 0.16, 0.0), 0.024), 6.0);
    r = near(r, vec2(egg(p - vec3(0.0, 0.25, 0.0), vec3(0.045, 0.1, 0.045)), 4.0));
  } else if (u_prop == 7) {
    r = vec2(box(p, vec3(0.3, 0.2, 0.025), 0.02), 5.0);
    float flap = abs(p.y - 0.17 + abs(p.x) * 0.72) - 0.012;
    r = near(r, vec2(max(max(flap, abs(p.x) - 0.27), abs(p.z) - 0.031), 7.0));
    r = near(r, vec2(length(p - vec3(0.0, -0.03, 0.02)) - 0.05, 4.0));
  }
  return vec2(r.x * u_prop_size, r.y);
}

vec2 scene(vec3 w) {
  vec3 p = u_root * (w - u_root_at);
  p.y = (p.y + 1.2) / u_squash - 1.2;
  p.xz *= sqrt(u_squash);
  vec2 r = head(u_head * (p - u_head_at));
  if (u_kind != 0) {
    r = near(r, torso(u_body * (p - u_body_at)));
    r = near(r, vec2(min(rod(p, u_arm[0], u_arm[1], 0.052), rod(p, u_arm[1], u_arm[2], 0.052)), 3.0));
    r = near(r, vec2(min(rod(p, u_arm[3], u_arm[4], 0.052), rod(p, u_arm[4], u_arm[5], 0.052)), 3.0));
    for (int i = 0; i < 2; i++) {
      vec3 f = p - u_leg[i * 2 + 1];
      r = near(r, vec2(rod(p, u_leg[i * 2], u_leg[i * 2 + 1], 0.062), 3.0));
      r = near(r, vec2(max(egg(f - vec3(0.0, -0.02, 0.05), vec3(0.15, 0.12, 0.21)), -f.y - 0.07), 1.0));
      if (u_kind == 2) {
        float side = float(i) * 2.0 - 1.0;
        vec3 w = vec3(f.x * side, f.yz) - vec3(0.1, 0.05, -0.05);
        w.xy = rot(w.xy, 0.75 + (i == 0 ? u_ears.x : u_ears.y) * 0.4);
        r = near(r, vec2(egg(w - vec3(0.1, 0.0, 0.0), vec3(0.115, 0.036, 0.022)), 1.0));
      }
    }
  }
  float palm = u_kind == 0 ? 0.135 : 0.115;
  r = near(r, vec2(min(mitten(p, u_arm[2], -1.0, palm), mitten(p, u_arm[5], 1.0, palm)), 1.0));
  if (u_prop > 0) r = near(r, prop(u_prop_rot * (p - u_prop_at)));
  return vec2(r.x * min(1.0, u_squash) * 0.9, r.y);
}
`

export const ROBOT_SCENE = SHAPES + BODY
