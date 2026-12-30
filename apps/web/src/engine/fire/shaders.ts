/** What all programs of a fire share. Lengths are metres, times are hours. */
const SHARED = `
  uniform mat4 u_matrix;
  uniform vec2 u_viewport;
  uniform float u_ratio;
  uniform float u_fade;
  uniform float u_dark;
  uniform float u_time;                    // seconds, only for what flickers
  uniform float u_now;
  uniform float u_days;                    // how much of the map by days is shown
  uniform float u_first;                   // midnight before the fire began
  uniform vec4 u_bounds;
  uniform vec2 u_wind;                     // where smoke has drifted to when it is gone
  uniform vec2 u_look;                     // away from whoever is looking
  uniform sampler2D u_heat;                // near light, light from far away, what burns here
  uniform vec4 u_heatBox;
  const vec3 EMBER = vec3(1.0, 0.30, 0.06);
  const vec3 FLAME = vec3(1.0, 0.56, 0.18);
  const vec3 HOT = vec3(1.0, 0.88, 0.58);
  vec4 place(vec3 at) { return u_matrix * vec4(at, 1.0); }
  vec3 heat(vec2 at) { return texture(u_heat, (at - u_heatBox.xy) / u_heatBox.zw).rgb; }
  // The map of the city ends somewhere. It fades out there instead of being cut off.
  float rim(vec2 at) {
    vec2 near = min(at - u_bounds.xy, u_bounds.zw - at);
    return smoothstep(-40.0, 150.0, min(near.x, near.y));
  }
  float hash(vec2 p) {
    vec3 q = fract(vec3(p.xyx) * 0.1031);
    q += dot(q, q.yzx + 33.33);
    return fract((q.x + q.y) * q.z);
  }
  float noise(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y);
  }
  // Rises within half an hour, stays high, and is over after five.
  float burning(float age) {
    if (age <= 0.0 || age >= 5.0) return 0.0;
    float left = clamp((5.0 - age) / 2.8, 0.0, 1.0);
    return min(1.0, age / 0.4) * left * left;
  }
  // What glows on for days under the ashes.
  float embers(float age) { return age < 1.0 ? 0.0 : exp(-(age - 1.0) / 30.0); }
  // One colour for each day, a little darker towards its evening.
  vec3 byDay(float hour) {
    float day = max(0.0, (hour - u_first) / 24.0);
    vec3 c = vec3(1.00, 0.90, 0.58);
    c = mix(c, vec3(1.00, 0.66, 0.24), step(1.0, day));
    c = mix(c, vec3(0.90, 0.34, 0.16), step(2.0, day));
    c = mix(c, vec3(0.58, 0.13, 0.24), step(3.0, day));
    c = mix(c, vec3(0.33, 0.12, 0.36), step(4.0, day));
    return c * (1.08 - 0.20 * fract(day));
  }
  // The light of the sky, or of the moon.
  vec3 sky(vec3 normal) {
    float sun = 0.62 + 0.38 * dot(normal, normalize(vec3(-0.50, 0.42, 0.75)));
    return mix(vec3(0.74, 0.72, 0.69), vec3(0.255, 0.290, 0.385), u_dark) * sun;
  }`;

/** Whatever lies around the city steps back. */
export const VEIL_FRAGMENT = `
  ${SHARED}
  out vec4 o_color;
  void main() {
    float alpha = 0.95 * u_fade;
    o_color = vec4(mix(vec3(0.060, 0.062, 0.066), vec3(0.020, 0.022, 0.030), u_dark) * alpha, alpha);
  }`;

/** The ground: streets, and yards between the houses. */
export const GROUND_VERTEX = `
  layout(location = 0) in vec3 a_at;
  ${SHARED}
  uniform float u_plate;                   // the whole map as one sheet, or what a buffer holds
  out vec2 v_at;
  flat out float v_yard;
  void main() {
    vec2 corner = vec2(gl_VertexID & 1, gl_VertexID >> 1);
    v_at = u_plate > 0.5 ? mix(u_bounds.xy, u_bounds.zw, corner) : a_at.xy;
    v_yard = u_plate > 0.5 ? 0.0 : 1.0;
    gl_Position = place(vec3(v_at, 0.0));
  }`;
export const GROUND_FRAGMENT = `
  ${SHARED}
  uniform sampler2D u_field;               // the hour at which it burned, and whether it did
  uniform vec4 u_fieldBox;
  in vec2 v_at;
  flat in float v_yard;
  out vec4 o_color;
  void main() {
    vec2 field = texture(u_field, (v_at - u_fieldBox.xy) / u_fieldBox.zw).rg;
    float grain = noise(v_at * 0.35) * 0.6 + noise(v_at * 1.3) * 0.4;
    vec3 earth = mix(vec3(0.46, 0.42, 0.36), vec3(0.33, 0.30, 0.25), v_yard) * (0.88 + 0.24 * grain);
    float age = u_now - field.r;
    float burnt = smoothstep(0.35, 0.65, field.g) * smoothstep(0.5, 3.5, age);
    earth = mix(earth, vec3(0.20, 0.19, 0.185) * (0.7 + 0.6 * grain), burnt * 0.9);
    vec3 light = heat(v_at);
    float flicker = 0.90 + 0.10 * sin(u_time * 7.0 + noise(v_at * 0.02) * 40.0);
    vec3 color = earth * sky(vec3(0, 0, 1));
    color += earth * (FLAME * light.r * 2.4 * flicker + mix(EMBER, FLAME, 0.45) * light.g * 0.75) * mix(0.55, 1.0, u_dark);
    float glow = smoothstep(0.56, 0.86, noise(v_at * 0.16) * 0.55 + noise(v_at * 0.7 + 9.0) * 0.45);
    float pulse = 0.7 + 0.3 * sin(u_time * 1.3 + hash(floor(v_at * 0.5)) * 6.28);
    color += EMBER * glow * pulse * burnt * embers(age) * mix(0.45, 0.95, u_dark);
    color = mix(color, mix(earth * 0.35, byDay(field.r) * 0.42, smoothstep(0.35, 0.65, field.g)), u_days);
    float alpha = rim(v_at) * u_fade;
    o_color = vec4(color * alpha, alpha);
  }`;
export const GARDEN_FRAGMENT = `
  ${SHARED}
  in vec2 v_at;
  flat in float v_yard;
  out vec4 o_color;
  void main() {
    vec3 green = vec3(0.22, 0.31, 0.17) * (0.75 + 0.5 * noise(v_at * 0.25));
    vec3 light = heat(v_at);
    vec3 color = green * (sky(vec3(0, 0, 1)) + FLAME * (light.r * 2.0 + light.g * 0.6));
    float alpha = rim(v_at) * u_fade * v_yard;
    o_color = vec4(color * alpha, alpha);
  }`;

/** The river carries the light of whatever burns behind it towards the viewer. */
export const WATER_FRAGMENT = `
  ${SHARED}
  in vec2 v_at;
  flat in float v_yard;
  out vec4 o_color;
  void main() {
    vec2 aside = vec2(-u_look.y, u_look.x);
    float across = dot(v_at, aside);
    float along = dot(v_at, u_look);
    float ripple = noise(vec2(across * 0.16, along * 0.045 - u_time * 0.35)) - 0.5;
    float fine = noise(vec2(across * 0.55, along * 0.13 + u_time * 0.6));
    vec3 light = heat(v_at);
    float shine = light.r * 0.35;
    float far = 14.0;
    for (int i = 0; i < 9; i++) {
      vec3 there = heat(v_at + u_look * far + aside * ripple * far * 0.22);
      shine += (there.b * 0.34 + there.r * 0.20) * exp(-far / 260.0);
      far *= 1.48;
    }
    float broken = 0.35 + 0.95 * smoothstep(0.25, 0.85, fine * 0.55 + (ripple + 0.5) * 0.45);
    vec3 color = mix(vec3(0.215, 0.250, 0.270), vec3(0.034, 0.050, 0.080), u_dark) * (0.86 + 0.28 * fine);
    color += mix(EMBER, HOT, clamp(shine * 0.55, 0.0, 1.0)) * (1.0 - exp(-shine * 1.15)) * broken * mix(0.55, 0.95, u_dark);
    color += mix(EMBER, FLAME, 0.4) * light.g * 0.12;
    color = mix(color, vec3(0.07, 0.10, 0.13), u_days * 0.8);
    float alpha = rim(v_at) * u_fade * v_yard;
    o_color = vec4(color * alpha, alpha);
  }`;

/** How the fire lights a wall: from the side on which it burns. */
const LIT = `
  vec3 lit(vec2 at, float height, vec3 normal) {
    const float D = 36.0;
    vec3 here = heat(at);
    vec2 towards = vec2(
      heat(at + vec2(D, 0)).g - heat(at - vec2(D, 0)).g,
      heat(at + vec2(0, D)).g - heat(at - vec2(0, D)).g);
    float size = length(towards);
    float side = size > 1e-4 ? dot(normal.xy, towards / size) : 0.0;
    float facing = clamp(0.42 + 0.72 * side + 0.22 * normal.z, 0.0, 1.3);
    float low = exp(-height / 26.0);
    return FLAME * here.r * 1.7 * (0.35 + 0.65 * facing) * low
      + mix(EMBER, FLAME, 0.55) * here.g * 1.15 * facing;
  }`;

/** A house with its gable to the street. Once it has burned down a heap of rubble is left. */
export const HOUSE_VERTEX = `
  layout(location = 0) in vec4 a_corner;   // along the front, away from it, height, which face
  layout(location = 1) in vec4 a_house;    // its middle and where its front looks
  layout(location = 2) in vec3 a_size;     // width, depth, height
  layout(location = 3) in vec2 a_life;     // when it caught fire, luck
  ${SHARED}
  ${LIT}
  out vec3 v_light;
  out vec3 v_wall;                         // metres along the wall and up, how far up
  out vec2 v_at;
  flat out vec3 v_state;                   // how it burns, how far it fell, what glows on
  flat out vec2 v_kind;                    // roof or wall, luck
  flat out float v_hour;
  void main() {
    float age = a_life.x < 0.0 ? -1.0 : u_now - a_life.x;
    float luck = a_life.y;
    float fall = smoothstep(1.3 + luck, 2.8 + luck * 1.8, age) * (1.0 - u_days);
    float eaves = a_size.z * mix(1.0, 0.08 + 0.20 * luck, fall);
    float ridge = eaves + a_size.x * 0.55 * (1.0 - fall * 0.85);
    float z = a_corner.z < 0.5 ? 0.0 : a_corner.z < 1.5 ? eaves : ridge;
    vec2 front = a_house.zw;
    vec2 along = vec2(-front.y, front.x);
    vec2 at = a_house.xy + along * a_corner.x * a_size.x * 0.5 + front * a_corner.y * a_size.y * 0.5;
    int face = int(a_corner.w + 0.5);
    vec3 normal = face == 0 ? vec3(front, 0.0) : face == 1 ? vec3(-front, 0.0)
      : face == 2 ? vec3(along, 0.0) : face == 3 ? vec3(-along, 0.0)
      : normalize(vec3(along * (face == 4 ? 1.0 : -1.0) * 0.74, 0.67));
    v_light = sky(normal) + lit(at, z, normal) * mix(0.6, 1.0, u_dark);
    // Streets are narrow, so little light gets down to their ground.
    v_light *= face < 4 ? mix(0.55, 1.0, clamp(z / 8.0, 0.0, 1.0)) : 1.0;
    v_wall = vec3(face < 2 ? a_corner.x * a_size.x * 0.5 : a_corner.y * a_size.y * 0.5, z, eaves);
    v_state = vec3(burning(age), fall, embers(age));
    v_kind = vec2(face > 3 ? 1.0 : 0.0, luck);
    v_hour = a_life.x;
    v_at = at;
    gl_Position = place(vec3(at, z));
  }`;
export const HOUSE_FRAGMENT = `
  ${SHARED}
  in vec3 v_light;
  in vec3 v_wall;
  in vec2 v_at;
  flat in vec3 v_state;
  flat in vec2 v_kind;
  flat in float v_hour;
  out vec4 o_color;
  void main() {
    float luck = v_kind.y;
    bool roof = v_kind.x > 0.5;
    vec3 tiles = mix(vec3(0.44, 0.23, 0.15), vec3(0.30, 0.21, 0.16), fract(luck * 7.3));
    vec3 plaster = mix(vec3(0.62, 0.55, 0.44), vec3(0.44, 0.37, 0.29), fract(luck * 13.7));
    float near = 1.0 - smoothstep(0.10, 0.45, fwidth(v_wall.y) + fwidth(v_wall.x));
    // Dark beams with plaster between them.
    float beams = min(abs(fract(v_wall.x / 1.35 + 0.5) - 0.5) * 1.35, abs(fract(v_wall.y / 2.6) - 0.5) * 2.6);
    plaster = mix(plaster * 0.80, mix(vec3(0.20, 0.15, 0.11), plaster, smoothstep(0.10, 0.18, beams)), near);
    float rows = 0.5 + 0.5 * cos(v_wall.y * 9.0);
    tiles *= mix(1.0, 0.82 + 0.26 * rows, near);
    vec3 color = (roof ? tiles : plaster) * v_light;
    // Fire comes out of the windows first, then through the roof.
    float burn = v_state.x;
    float wild = noise(v_at * 0.8 + vec2(0.0, v_wall.y * 0.6 - u_time * 2.2) + luck * 30.0);
    float open = roof ? smoothstep(0.30, 0.75, wild) : smoothstep(0.35, 0.80, wild) * (0.4 + 0.6 * smoothstep(0.0, 1.0, v_wall.y / max(v_wall.z, 1.0)));
    color = mix(color, color * 0.35, burn * 0.7);
    color += mix(EMBER, HOT, open * open) * open * burn * 1.25;
    // Then it is black, and glows from below.
    vec3 coal = vec3(0.105, 0.098, 0.096) * (0.7 + 0.6 * hash(floor(v_at * 1.4))) * v_light;
    float spots = smoothstep(0.62, 0.86, noise(v_at * 0.9 + luck * 50.0));
    coal += EMBER * spots * v_state.z * (0.75 + 0.25 * sin(u_time * 1.7 + luck * 40.0)) * mix(0.55, 1.0, u_dark);
    color = mix(color, coal, v_state.y);
    vec3 calm = (v_hour < 0.0 ? vec3(0.23, 0.24, 0.26) : byDay(v_hour)) * (roof ? 0.92 : 0.60);
    color = mix(color, calm, u_days);
    float alpha = rim(v_at) * u_fade;
    o_color = vec4(color * alpha, alpha);
  }`;

/** Walls, churches and the bridge. Stone stays when the roof has melted and fallen in. */
export const SOLID_VERTEX = `
  layout(location = 0) in vec3 a_at;
  layout(location = 1) in vec3 a_normal;
  layout(location = 2) in vec3 a_life;     // material, when it caught fire, luck
  ${SHARED}
  ${LIT}
  out vec3 v_light;
  out vec3 v_at;
  flat out vec3 v_state;
  flat out vec3 v_kind;
  flat out vec3 v_normal;
  void main() {
    float age = a_life.y < 0.0 ? -1.0 : u_now - a_life.y;
    float roof = 1.0 - step(0.5, abs(a_life.x - 1.0));
    float fall = smoothstep(2.0, 4.5, age) * (1.0 - u_days);
    vec3 at = a_at;
    at.z *= mix(1.0, roof > 0.5 ? 0.16 : 0.66 + 0.24 * a_life.z, fall);
    v_light = sky(a_normal) + lit(at.xy, at.z, a_normal) * mix(0.6, 1.0, u_dark);
    v_at = at;
    v_state = vec3(burning(age * 0.8), fall, embers(age));
    v_kind = vec3(roof, a_life.y, a_life.z);
    v_normal = a_normal;
    gl_Position = place(at);
  }`;
export const SOLID_FRAGMENT = `
  ${SHARED}
  in vec3 v_light;
  in vec3 v_at;
  flat in vec3 v_state;
  flat in vec3 v_kind;
  flat in vec3 v_normal;
  out vec4 o_color;
  void main() {
    vec3 color = mix(vec3(0.66, 0.63, 0.56), vec3(0.44, 0.47, 0.51), v_kind.x);
    float along = dot(v_at.xy, vec2(-v_normal.y, v_normal.x));
    // Tall windows, dark in peace and bright when it burns behind them.
    float window = (1.0 - v_kind.x) * step(abs(v_normal.z), 0.5)
      * smoothstep(0.75, 0.55, abs(fract(along / 4.6) - 0.5) * 4.6)
      * smoothstep(2.2, 2.6, v_at.z) * smoothstep(7.4, 6.6, v_at.z);
    window *= step(0.0, v_kind.y) * (1.0 - smoothstep(0.3, 1.2, fwidth(along)));
    color = mix(color, vec3(0.16, 0.17, 0.20), window * 0.8) * v_light;
    float wild = noise(v_at.xy * 0.5 + vec2(0.0, v_at.z * 0.4 - u_time * 1.8));
    float open = max(window, v_kind.x) * smoothstep(0.2, 0.7, wild) + 0.25 * smoothstep(0.6, 0.9, wild);
    color = mix(color, color * 0.45, v_state.x * 0.6);
    color += mix(EMBER, HOT, open) * open * v_state.x * 1.2;
    vec3 coal = mix(vec3(0.27, 0.245, 0.23), vec3(0.09, 0.085, 0.085), v_kind.x) * v_light;
    coal += EMBER * smoothstep(0.62, 0.9, noise(v_at.xy * 0.6)) * v_state.z * v_kind.x * 0.8;
    color = mix(color, coal, v_state.y);
    vec3 calm = v_kind.y < 0.0 ? vec3(0.34, 0.36, 0.39) : byDay(v_kind.y) * 1.05;
    color = mix(color, calm * (0.75 + 0.35 * v_normal.z), u_days);
    float alpha = rim(v_at.xy) * u_fade;
    o_color = vec4(color * alpha, alpha);
  }`;

/** One fire for each house, and several for a cathedral. */
const SOURCE = `
  layout(location = 0) in vec4 a_fire;     // where and how high it burns, how large it is
  layout(location = 1) in vec2 a_life;     // since when, luck
  float share(float luck, float k) { return fract(luck * 57.31 + k * 0.618); }
  // The size of a metre on the screen, in pixels.
  float metre(vec3 at, vec4 p) {
    vec4 q = place(at + vec3(vec2(-u_look.y, u_look.x), 0.0));
    return length((q.xy / q.w - p.xy / p.w) * u_viewport * 0.5);
  }
  const vec4 GONE = vec4(2.0, 2.0, 2.0, 1.0);`;

export const FLAME_VERTEX = `
  ${SHARED}
  ${SOURCE}
  out vec2 v_p;
  flat out vec2 v_flame;
  void main() {
    float burn = burning(u_now - a_life.x);
    vec2 corner = vec2(gl_VertexID & 1, gl_VertexID >> 1);
    v_p = vec2(corner.x * 2.0 - 1.0, corner.y);
    v_flame = vec2(burn, a_life.y * 61.0);
    vec4 p = place(a_fire.xyz);
    float size = metre(a_fire.xyz, p);
    float high = a_fire.w * (9.0 + 9.0 * a_life.y) * burn;
    // Seen from above flames are short, seen from the side they lean with the wind.
    vec4 top = place(a_fire.xyz + vec3(u_wind * 0.007 * a_fire.w, high));
    p = mix(p, top, corner.y);
    float wide = max(size * a_fire.w * 6.4, 1.5 * u_ratio);
    p.xy += vec2(v_p.x * wide, (corner.y - 0.35) * wide * 0.8) / u_viewport * 2.0 * p.w;
    gl_Position = burn > 0.01 ? p : GONE;
  }`;
export const FLAME_FRAGMENT = `
  ${SHARED}
  in vec2 v_p;
  flat in vec2 v_flame;
  out vec4 o_color;
  void main() {
    float t = u_time * 1.5 + v_flame.y;
    float n = noise(vec2(v_p.x * 1.7 + v_flame.y, v_p.y * 2.4 - t * 1.6)) * 0.65
      + noise(vec2(v_p.x * 4.0 - v_flame.y, v_p.y * 5.5 - t * 2.9)) * 0.35;
    float body = 1.0 - abs(v_p.x) * (0.85 + v_p.y * 1.1) - v_p.y * 0.72;
    float f = smoothstep(0.02, 0.62, body + (n - 0.5) * 0.95) * smoothstep(0.0, 0.10, v_p.y);
    vec3 color = mix(EMBER, FLAME, smoothstep(0.1, 0.6, f));
    color = mix(color, HOT, smoothstep(0.55, 1.0, f) * (1.0 - v_p.y * 0.7));
    float alpha = f * v_flame.x * u_fade * (1.0 - u_days);
    o_color = vec4(color * alpha, alpha * 0.85);
  }`;

export const GLOW_VERTEX = `
  ${SHARED}
  ${SOURCE}
  out vec2 v_p;
  flat out float v_burn;
  void main() {
    v_burn = burning(u_now - a_life.x);
    v_p = vec2(gl_VertexID & 1, gl_VertexID >> 1) * 2.0 - 1.0;
    vec4 p = place(a_fire.xyz);
    p.xy += v_p * metre(a_fire.xyz, p) * 30.0 * a_fire.w / u_viewport * 2.0 * p.w;
    gl_Position = v_burn > 0.01 ? p : GONE;
  }`;
export const GLOW_FRAGMENT = `
  ${SHARED}
  uniform float u_power;
  in vec2 v_p;
  flat in float v_burn;
  out vec4 o_color;
  void main() {
    float r = dot(v_p, v_p);
    if (r > 1.0) discard;
    float soft = exp(-r * 3.6) * (1.0 - r);
    o_color = vec4(mix(EMBER, FLAME, 0.4) * soft * v_burn * u_power * u_fade * (1.0 - u_days), 0.0);
  }`;

/** Smoke that leaves a burning house, grows, and goes where the wind goes. */
export const SMOKE_VERTEX = `
  ${SHARED}
  ${SOURCE}
  uniform float u_share;
  out vec2 v_p;
  flat out vec4 v_puff;                    // how dense, how old, luck, turned by
  out vec3 v_light;
  void main() {
    float luck = a_life.y;
    float burn = max(burning(u_now - a_life.x), 0.35 * embers(u_now - a_life.x) * step(4.0, u_now - a_life.x));
    float life = fract(share(luck, 5.0) + u_time / (15.0 + 9.0 * luck));
    v_p = vec2(gl_VertexID & 1, gl_VertexID >> 1) * 2.0 - 1.0;
    float drift = pow(life, 1.15);
    vec2 swing = vec2(sin(luck * 91.0 + life * 5.0), cos(luck * 57.0 + life * 4.0)) * 26.0 * life;
    vec3 at = vec3(a_fire.xy + u_wind * drift * (0.75 + 0.5 * share(luck, 2.0)) + swing,
      a_fire.z + 8.0 + pow(life, 0.72) * (110.0 + 90.0 * share(luck, 3.0)));
    vec4 p = place(at);
    float size = metre(at, p) * mix(15.0, 105.0, pow(life, 0.75)) * (0.75 + 0.25 * a_fire.w);
    p.xy += v_p * size / u_viewport * 2.0 * p.w;
    v_puff = vec4(burn * smoothstep(0.0, 0.12, life) * pow(1.0 - life, 1.25), life, luck, luck * 6.28 + life * (luck - 0.5) * 2.0);
    vec3 below = heat(at.xy);
    v_light = FLAME * (below.r * 0.9 + below.g * 0.5) * exp(-(at.z - 8.0) / 75.0);
    gl_Position = burn > 0.01 && share(luck, 1.0) < u_share ? p : GONE;
  }`;
export const SMOKE_FRAGMENT = `
  ${SHARED}
  uniform sampler2D u_cloud;
  in vec2 v_p;
  in vec3 v_light;
  flat in vec4 v_puff;
  out vec4 o_color;
  void main() {
    float r = dot(v_p, v_p);
    if (r > 1.0) discard;
    float s = sin(v_puff.w);
    float c = cos(v_puff.w);
    vec2 uv = mat2(c, s, -s, c) * v_p * 0.23 + vec2(v_puff.z * 7.0, v_puff.z * 3.0);
    vec2 cloud = texture(u_cloud, uv).rg;
    float body = smoothstep(0.30, 0.80, cloud.r + (1.0 - r) * 0.42 - 0.12) * (1.0 - r);
    float alpha = body * v_puff.x * mix(0.44, 0.42, u_dark) * u_fade * (1.0 - u_days);
    vec3 grey = mix(vec3(0.36, 0.33, 0.31), vec3(0.052, 0.050, 0.056), u_dark) * (0.65 + 0.7 * cloud.g);
    vec3 color = grey + v_light * (0.35 + 0.75 * cloud.g) * mix(0.5, 1.0, u_dark);
    o_color = vec4(color * alpha, alpha);
  }`;

export const SPARK_VERTEX = `
  ${SHARED}
  ${SOURCE}
  uniform float u_share;
  uniform float u_turn;
  out vec2 v_p;
  flat out float v_glow;
  void main() {
    float luck = a_life.y;
    float burn = burning(u_now - a_life.x);
    float life = fract(share(luck, u_turn) + u_time / (2.4 + 2.0 * share(luck, u_turn + 3.0)));
    v_p = vec2(gl_VertexID & 1, gl_VertexID >> 1) * 2.0 - 1.0;
    vec2 swing = vec2(sin(luck * 211.0 + life * 9.0 + u_turn), cos(luck * 173.0 + life * 7.0)) * 7.0;
    vec3 at = vec3(a_fire.xy + swing + u_wind * 0.16 * life * life, a_fire.z + life * (26.0 + 34.0 * share(luck, u_turn + 1.0)));
    vec4 p = place(at);
    p.xy += v_p * max(1.1 * u_ratio, metre(at, p) * 0.55) / u_viewport * 2.0 * p.w;
    v_glow = burn * (1.0 - life) * smoothstep(0.0, 0.08, life);
    gl_Position = burn > 0.05 && share(luck, u_turn + 5.0) < u_share ? p : GONE;
  }`;
export const SPARK_FRAGMENT = `
  ${SHARED}
  in vec2 v_p;
  flat in float v_glow;
  out vec4 o_color;
  void main() {
    float r = dot(v_p, v_p);
    if (r > 1.0) discard;
    o_color = vec4(mix(FLAME, HOT, v_glow) * exp(-r * 2.5) * v_glow * u_fade * (1.0 - u_days), 0.0);
  }`;

/** Where a source names an hour. Those with a story to tell are larger. */
export const PLACE_VERTEX = `
  layout(location = 0) in vec4 a_place;    // where, its hour, whether the ground burned then
  ${SHARED}
  out vec2 v_p;
  flat out vec2 v_state;
  void main() {
    v_p = vec2(gl_VertexID & 1, gl_VertexID >> 1) * 2.0 - 1.0;
    float age = u_now - a_place.z;
    float told = step(1.5, a_place.w);
    v_state = vec2(smoothstep(-0.2, 0.0, age), a_place.w - told * 2.0);
    vec4 p = place(vec3(a_place.xy, 13.0));
    p.xy += v_p * mix(6.5, 11.0, told) * u_ratio / u_viewport * 2.0 * p.w;
    gl_Position = p;
  }`;
export const PLACE_FRAGMENT = `
  ${SHARED}
  in vec2 v_p;
  flat in vec2 v_state;
  out vec4 o_color;
  void main() {
    float r = length(v_p);
    if (r > 1.0) discard;
    float w = fwidth(r) * 1.2;
    float ring = 1.0 - smoothstep(0.0, w, abs(r - 0.48) - 0.06);
    float core = 1.0 - smoothstep(0.20, 0.20 + w, r);
    float dark = (1.0 - smoothstep(0.52, 0.80, r)) * 0.45;
    vec3 color = mix(vec3(0.80, 0.88, 0.95), vec3(1.0, 0.83, 0.55), v_state.y);
    float bright = max(ring, core * v_state.x) * mix(0.75, 1.0, v_state.x);
    float alpha = max(bright, dark) * u_fade;
    o_color = vec4(color * bright * u_fade, alpha);
  }`;
