/** What all programs of a buried town share. Lengths are metres, times are hours. */
const SHARED = `
  uniform mat4 u_matrix;
  uniform vec2 u_viewport;
  uniform float u_ratio;
  uniform float u_fade;
  uniform float u_dark;                    // 0 is noon, 1 a night without a moon
  uniform float u_time;                    // seconds, only for what drifts
  uniform float u_now;
  uniform float u_depth;                   // how deep the town is buried
  uniform vec3 u_top;                      // how much of what lies on top is white, grey, ash
  uniform vec4 u_bounds;
  uniform vec2 u_look;                     // away from whoever is looking
  uniform vec2 u_uphill;
  uniform vec2 u_cloud;                    // how far the hot cloud has come, how dense it is
  uniform sampler2D u_soft;
  const vec3 WHITE = vec3(0.74, 0.72, 0.68);
  const vec3 GREY = vec3(0.47, 0.47, 0.45);
  const vec3 ASH = vec3(0.54, 0.50, 0.45);
  vec4 place(vec3 at) { return u_matrix * vec4(at, 1.0); }
  float rim(vec2 at) {
    vec2 near = min(at - u_bounds.xy, u_bounds.zw - at);
    return smoothstep(0.0, 260.0, min(near.x, near.y));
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
  // The light of the sky, the less of it the more hangs above the town.
  vec3 sky(vec3 normal) {
    float sun = 0.60 + 0.40 * dot(normal, normalize(vec3(0.42, 0.50, 0.76)));
    return mix(vec3(0.98, 0.95, 0.88), vec3(0.420, 0.428, 0.465), u_dark) * sun;
  }
  vec3 cover(vec2 at) {
    float grain = noise(at * 0.7) * 0.5 + noise(at * 2.9) * 0.5;
    return (WHITE * u_top.x + GREY * u_top.y + ASH * u_top.z) * (0.84 + 0.30 * grain);
  }
  // How much of a hot cloud is above this place. Its front has the shape of fists.
  float cloud(vec2 at) {
    if (u_cloud.y <= 0.0) return 0.0;
    float along = dot(at, u_uphill);
    float across = dot(at, vec2(-u_uphill.y, u_uphill.x));
    float edge = (noise(vec2(across * 0.012, 3.0)) - 0.5) * 220.0 + (noise(vec2(across * 0.05, 9.0)) - 0.5) * 60.0;
    return smoothstep(-20.0, 90.0, along - u_cloud.x + edge) * u_cloud.y;
  }
  vec3 smother(vec3 color, vec2 at, float z) {
    vec3 grey = mix(vec3(0.50, 0.46, 0.42), vec3(0.190, 0.168, 0.158), u_dark);
    return mix(color, grey * (0.8 + 0.3 * noise(at * 0.02 + u_time * 0.05)), cloud(at) * mix(0.93, 0.70, clamp(z / 30.0, 0.0, 1.0)));
  }`;

/** Whatever lies around the town steps back. */
export const VEIL_FRAGMENT = `
  ${SHARED}
  out vec4 o_color;
  void main() {
    float alpha = 0.96 * u_fade;
    o_color = vec4(mix(vec3(0.120, 0.118, 0.112), vec3(0.030, 0.030, 0.034), u_dark) * alpha, alpha);
  }`;

/** Streets, squares, what is not dug out yet, and the ash that rises over all of it. */
export const GROUND_VERTEX = `
  layout(location = 0) in vec2 a_at;
  ${SHARED}
  uniform vec2 u_sheet;                    // the whole map as one sheet, and how high it lies
  out vec2 v_at;
  void main() {
    vec2 corner = vec2(gl_VertexID & 1, gl_VertexID >> 1);
    v_at = u_sheet.x > 0.5 ? mix(u_bounds.xy, u_bounds.zw, corner) : a_at;
    gl_Position = place(vec3(v_at, u_sheet.y));
  }`;
export const GROUND_FRAGMENT = `
  ${SHARED}
  uniform float u_kind;                    // 0 street, 1 square, 2 not dug out, 3 what fell
  in vec2 v_at;
  out vec4 o_color;
  void main() {
    float grain = noise(v_at * 0.35) * 0.6 + noise(v_at * 1.3) * 0.4;
    vec3 color = vec3(0.47, 0.43, 0.37);
    if (u_kind > 2.5) color = cover(v_at) / (0.84 + 0.30 * grain);
    else if (u_kind > 1.5) color = vec3(0.36, 0.35, 0.31);
    else if (u_kind > 0.5) color = vec3(0.72, 0.68, 0.60);
    color *= (0.84 + 0.30 * grain) * sky(vec3(0, 0, 1));
    float alpha = 1.0;
    if (u_kind > 1.5 && u_kind < 2.5) {
      // Lines as on a map: nobody knows what stood here.
      float line = abs(fract((v_at.x + v_at.y) / 14.0) - 0.5) * 14.0;
      color = mix(color * 1.3, color * 0.86, smoothstep(0.5, 1.1, line));
      alpha = 0.92;
    }
    alpha *= rim(v_at) * u_fade;
    o_color = vec4(smother(color, v_at, 0.0) * alpha, alpha);
  }`;

/** Houses, temples and walls. A roof that gave way lies inside of its walls. */
export const SOLID_VERTEX = `
  layout(location = 0) in vec3 a_at;
  layout(location = 1) in vec3 a_normal;
  layout(location = 2) in vec3 a_life;     // material, when the roof gave way, luck
  ${SHARED}
  out vec3 v_light;
  out vec3 v_at;
  flat out vec3 v_kind;                    // roof, seats, luck
  flat out float v_fell;
  flat out vec3 v_normal;
  void main() {
    float roof = 1.0 - step(0.5, abs(a_life.x - 1.0));
    float fell = a_life.y < 0.0 ? 0.0 : smoothstep(0.0, 0.12, u_now - a_life.y - a_life.z * 0.3);
    vec3 at = a_at;
    // It breaks into the rooms, and pumice comes in after it.
    at.z = mix(at.z, at.z * mix(1.0, 0.22 + 0.16 * a_life.z, roof), fell);
    vec3 normal = normalize(mix(a_normal, vec3(a_normal.xy * 0.4, 1.0), roof * fell));
    v_light = sky(normal);
    if (abs(a_normal.z) < 0.5) v_light *= mix(0.55, 1.0, clamp((at.z - u_depth) / 5.0, 0.0, 1.0));
    v_at = at;
    v_kind = vec3(roof, step(2.5, a_life.x), a_life.z);
    v_fell = fell;
    v_normal = a_normal;
    gl_Position = place(at);
  }`;
export const SOLID_FRAGMENT = `
  ${SHARED}
  in vec3 v_light;
  in vec3 v_at;
  flat in vec3 v_kind;
  flat in float v_fell;
  flat in vec3 v_normal;
  out vec4 o_color;
  void main() {
    float luck = fract(v_kind.z * 7.3);
    vec3 tiles = mix(vec3(0.66, 0.36, 0.24), vec3(0.54, 0.33, 0.24), luck);
    vec3 plaster = mix(vec3(0.80, 0.74, 0.62), vec3(0.72, 0.58, 0.46), fract(v_kind.z * 13.7));
    float along = dot(v_at.xy, vec2(-v_normal.y, v_normal.x));
    float near = 1.0 - smoothstep(0.12, 0.50, fwidth(v_at.z) + fwidth(along) * 0.6);
    // The lower part of many walls was painted red.
    float side = step(abs(v_normal.z), 0.5) * (1.0 - v_kind.x) * (1.0 - v_kind.y);
    plaster = mix(plaster, vec3(0.50, 0.20, 0.15), side * (1.0 - smoothstep(1.4, 1.5, v_at.z)) * step(0.55, luck) * 0.8);
    float door = side * near * step(0.62, hash(vec2(floor(along / 3.1), floor(v_kind.z * 97.0))))
      * (1.0 - smoothstep(0.48, 0.56, abs(fract(along / 3.1) - 0.5) * 2.0)) * (1.0 - smoothstep(2.4, 2.6, v_at.z));
    plaster = mix(plaster, vec3(0.13, 0.10, 0.08), door * 0.85);
    vec2 down = v_normal.xy / max(length(v_normal.xy), 1e-3);
    float rows = 0.5 + 0.5 * cos(dot(v_at.xy, vec2(-down.y, down.x)) * 9.0);
    tiles *= mix(1.0, 0.80 + 0.28 * rows, near);
    vec3 color = mix(plaster, tiles, v_kind.x);
    color = mix(color, vec3(0.70, 0.67, 0.60), v_kind.y);
    // What falls stays on the roofs as well, until they give way.
    float flatly = smoothstep(0.35, 0.75, v_normal.z);
    float lies = flatly * smoothstep(0.0, 0.30, u_depth * (0.55 + 0.9 * noise(v_at.xy * 0.5)));
    color = mix(color, cover(v_at.xy), max(lies * 0.94, v_fell * v_kind.x * 0.92));
    // The rim of the ash on a wall.
    color = mix(color, color * 0.62, (1.0 - flatly) * step(0.01, u_depth) * (1.0 - smoothstep(0.0, 0.8, v_at.z - u_depth)));
    color *= v_light;
    float alpha = rim(v_at.xy) * u_fade;
    o_color = vec4(smother(color, v_at.xy, v_at.z) * alpha, alpha);
  }`;

const SCREEN = `
  float metre(vec3 at, vec4 p) {
    vec4 q = place(at + vec3(vec2(-u_look.y, u_look.x), 0.0));
    return length((q.xy / q.w - p.xy / p.w) * u_viewport * 0.5);
  }
  const vec4 GONE = vec4(2.0, 2.0, 2.0, 1.0);
  float luck(float k) { return fract(sin(float(gl_InstanceID) * 12.9898 + k * 78.233) * 43758.5453); }`;

/** Pumice on its way down, around the place at which somebody is looking. */
export const STONE_VERTEX = `
  ${SHARED}
  ${SCREEN}
  uniform vec3 u_here;                     // the middle of the picture, and how far around it
  uniform float u_rain;
  out vec2 v_p;
  flat out float v_near;
  void main() {
    v_p = vec2(gl_VertexID & 1, gl_VertexID >> 1) * 2.0 - 1.0;
    vec2 at = u_here.xy + (fract(vec2(luck(1.0), luck(2.0)) - u_here.xy / u_here.z) - 0.5) * u_here.z;
    float high = u_here.z * 0.34;
    float fall = fract(luck(3.0) - u_time * (0.42 + 0.22 * luck(4.0)));
    vec3 there = vec3(at, u_depth + fall * high);
    vec4 p = place(there);
    vec4 q = place(there + vec3(0.0, 0.0, high * 0.016));
    float size = max(0.9 * u_ratio, metre(there, p) * 0.12);
    vec2 streak = (q.xy / q.w - p.xy / p.w) * step(0.0, v_p.y);
    p.xy += v_p * vec2(size, size) / u_viewport * 2.0 * p.w + streak * p.w;
    v_near = smoothstep(0.0, 0.06, fall) * smoothstep(1.0, 0.8, fall);
    gl_Position = luck(5.0) < u_rain && p.w > 0.0 ? p : GONE;
  }`;
export const STONE_FRAGMENT = `
  ${SHARED}
  in vec2 v_p;
  flat in float v_near;
  out vec4 o_color;
  void main() {
    float alpha = (1.0 - smoothstep(0.4, 1.0, abs(v_p.x))) * v_near * 0.75 * u_fade;
    vec3 color = (WHITE * u_top.x + GREY * 1.5 * (u_top.y + u_top.z)) * mix(1.0, 0.85, u_dark);
    o_color = vec4(color * alpha, alpha);
  }`;

/** The hot cloud: many soft balls that roll along behind its front. */
export const CLOUD_VERTEX = `
  ${SHARED}
  ${SCREEN}
  out vec2 v_p;
  flat out vec4 v_puff;                    // how dense, turned by, luck, how high
  void main() {
    v_p = vec2(gl_VertexID & 1, gl_VertexID >> 1) * 2.0 - 1.0;
    vec2 at = mix(u_bounds.xy, u_bounds.zw, vec2(luck(1.0), luck(2.0)));
    float roll = fract(luck(3.0) + u_time * (0.02 + 0.03 * luck(4.0)));
    at -= u_uphill * (roll - 0.5) * 90.0;
    float there = cloud(at);
    // The front stands high, behind it the cloud is lower.
    float behind = clamp((dot(at, u_uphill) - u_cloud.x) / 500.0, 0.0, 1.0);
    float high = mix(75.0, 34.0, behind) * (0.25 + luck(5.0));
    vec4 p = place(vec3(at, high));
    float size = metre(vec3(at, high), p) * mix(46.0, 84.0, luck(6.0));
    p.xy += v_p * size / u_viewport * 2.0 * p.w;
    v_puff = vec4(there * sin(roll * 3.1416), luck(7.0) * 6.28 + roll * 1.6, luck(8.0), high);
    gl_Position = there > 0.02 && p.w > 0.0 ? p : GONE;
  }`;
export const CLOUD_FRAGMENT = `
  ${SHARED}
  in vec2 v_p;
  flat in vec4 v_puff;
  out vec4 o_color;
  void main() {
    float r = dot(v_p, v_p);
    if (r > 1.0) discard;
    float s = sin(v_puff.y);
    float c = cos(v_puff.y);
    vec2 soft = texture(u_soft, mat2(c, s, -s, c) * v_p * 0.27 + v_puff.z * vec2(7.0, 3.0)).rg;
    float body = smoothstep(0.26, 0.74, soft.r + (1.0 - r) * 0.45 - 0.12) * (1.0 - r);
    float lit = 0.62 + 0.55 * (v_p.y * 0.5 + 0.5) * soft.g + 0.16 * clamp(v_puff.w / 80.0, 0.0, 1.0);
    vec3 color = mix(vec3(0.70, 0.63, 0.56), vec3(0.330, 0.285, 0.262), u_dark) * lit;
    float alpha = body * v_puff.x * 0.60 * u_fade;
    o_color = vec4(color * alpha, alpha);
  }`;

/** One light for each person who was found. */
export const FIND_VERTEX = `
  layout(location = 0) in vec4 a_find;     // where, from which hour on, luck
  ${SHARED}
  uniform float u_all;                     // shows them at any time
  out vec2 v_p;
  flat out float v_there;
  void main() {
    v_p = vec2(gl_VertexID & 1, gl_VertexID >> 1) * 2.0 - 1.0;
    v_there = max(u_all, smoothstep(0.0, 0.4, u_now - a_find.z - a_find.w * 0.2)) * (1.0 - 0.85 * cloud(a_find.xy));
    vec4 p = place(vec3(a_find.xy, u_depth + 1.2));
    vec4 q = place(vec3(a_find.xy + vec2(-u_look.y, u_look.x), u_depth + 1.2));
    float metre = length((q.xy / q.w - p.xy / p.w) * u_viewport * 0.5);
    p.xy += v_p * max(metre * 1.5, 5.0 * u_ratio) / u_viewport * 2.0 * p.w;
    gl_Position = v_there > 0.01 ? p : vec4(2.0, 2.0, 2.0, 1.0);
  }`;
export const FIND_FRAGMENT = `
  ${SHARED}
  in vec2 v_p;
  flat in float v_there;
  out vec4 o_color;
  void main() {
    float r = dot(v_p, v_p);
    if (r > 1.0) discard;
    float core = exp(-r * 16.0);
    float halo = exp(-r * 3.0) * (1.0 - r);
    vec3 color = vec3(1.0, 0.95, 0.86) * core + vec3(1.0, 0.78, 0.48) * halo * 0.55;
    float alpha = (core * 0.95 + halo * 0.5) * v_there * u_fade;
    o_color = vec4(color * v_there * u_fade, alpha);
  }`;

/** Places with a text. */
export const PLACE_VERTEX = `
  layout(location = 0) in vec4 a_place;
  ${SHARED}
  out vec2 v_p;
  void main() {
    v_p = vec2(gl_VertexID & 1, gl_VertexID >> 1) * 2.0 - 1.0;
    vec4 p = place(vec3(a_place.xy, max(u_depth, 0.0) + 10.0));
    p.xy += v_p * 10.0 * u_ratio / u_viewport * 2.0 * p.w;
    gl_Position = p;
  }`;
export const PLACE_FRAGMENT = `
  ${SHARED}
  in vec2 v_p;
  out vec4 o_color;
  void main() {
    float r = length(v_p);
    if (r > 1.0) discard;
    float w = fwidth(r) * 1.2;
    float ring = 1.0 - smoothstep(0.0, w, abs(r - 0.48) - 0.06);
    float dark = (1.0 - smoothstep(0.52, 0.80, r)) * 0.45;
    o_color = vec4(vec3(0.86, 0.92, 0.96) * ring * 0.95 * u_fade, max(ring * 0.95, dark) * u_fade);
  }`;
