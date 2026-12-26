/** What all programs of an outbreak share. Lengths are metres, times are days. */
const SHARED = `
  uniform mat4 u_matrix;
  uniform vec2 u_viewport;
  uniform float u_ratio;
  uniform float u_fade;
  uniform float u_dark;
  uniform float u_roof;
  uniform float u_time;
  uniform float u_now;
  uniform float u_up;
  uniform float u_shown;
  uniform float u_reach;
  uniform vec4 u_bounds;
  const vec3 LAMP = vec3(1.0, 0.72, 0.38);
  vec4 place(vec2 at, float height) { return u_matrix * vec4(at, height, 1.0); }
  // The map of the quarter ends somewhere. It fades out there instead of being cut off.
  float rim(vec2 at) {
    vec2 near = min(at - u_bounds.xy, u_bounds.zw - at);
    return smoothstep(-6.0, 34.0, min(near.x, near.y));
  }`;

/** Whatever lies around the quarter steps back. */
export const VEIL_FRAGMENT = `
  ${SHARED}
  out vec4 o_color;
  void main() {
    float alpha = 0.93 * u_fade;
    o_color = vec4(vec3(0.030, 0.034, 0.042) * alpha, alpha);
  }`;

export const PLATE_VERTEX = `
  ${SHARED}
  out vec2 v_at;
  void main() {
    vec2 corner = vec2(gl_VertexID & 1, gl_VertexID >> 1);
    v_at = mix(u_bounds.xy, u_bounds.zw, corner);
    gl_Position = place(v_at, 0.0);
  }`;
const GROUND = `
  vec3 ground() { return mix(vec3(0.200, 0.205, 0.205), vec3(0.066, 0.064, 0.070), u_dark); }`;
export const PLATE_FRAGMENT = `
  ${SHARED}
  ${GROUND}
  in vec2 v_at;
  out vec4 o_color;
  void main() {
    float alpha = rim(v_at) * u_fade;
    o_color = vec4(ground() * alpha, alpha);
  }`;

/** A piece of a street. It is as wide as the street and a little wider, the houses cover the rest. */
export const WAY_VERTEX = `
  layout(location = 0) in vec4 a_ends;
  layout(location = 1) in vec4 a_way;     // width, metres at both ends, is it the well of the story
  ${SHARED}
  out vec2 v_at;
  out vec2 v_place;                       // along and across, in metres
  flat out vec4 v_way;
  flat out float v_length;
  void main() {
    vec2 line = a_ends.zw - a_ends.xy;
    float size = length(line);
    vec2 along = size > 0.0 ? line / size : vec2(1.0, 0.0);
    vec2 across = vec2(-along.y, along.x);
    float half_width = a_way.x * 0.5 + 1.2;
    vec2 corner = vec2(gl_VertexID & 1, gl_VertexID >> 1);
    v_place = vec2(mix(-half_width, size + half_width, corner.x), (corner.y * 2.0 - 1.0) * half_width);
    v_at = a_ends.xy + along * v_place.x + across * v_place.y;
    v_way = a_way;
    v_length = size;
    gl_Position = place(v_at, 0.0);
  }`;
export const WAY_FRAGMENT = `
  ${SHARED}
  ${GROUND}
  in vec2 v_at;
  in vec2 v_place;
  flat in vec4 v_way;
  flat in float v_length;
  out vec4 o_color;
  void main() {
    float half_width = v_way.x * 0.5 + 1.2;
    float beyond = max(0.0, max(-v_place.x, v_place.x - v_length));
    float side = length(vec2(beyond, v_place.y)) / half_width;
    if (side > 1.0) discard;
    float metres = mix(v_way.y, v_way.z, clamp(v_place.x / max(v_length, 0.01), 0.0, 1.0));
    // Gas light in the streets, brightest in the wide ones.
    float lamps = (1.0 - side * side * 0.55) * (0.10 + 0.012 * min(v_way.x, 18.0));
    vec3 color = ground() + LAMP * lamps * mix(0.10, 0.62, u_dark);
    // The water runs out of the wells until it meets the water of the next one.
    float behind = u_reach - metres;
    float there = smoothstep(0.0, 14.0, behind);
    float crest = exp(-behind * behind / 90.0);
    float wave = 0.5 + 0.5 * sin((metres - u_time * 9.0) * 0.26);
    float body = 0.52 + 0.30 * wave * wave + 0.18 * (1.0 - side);
    vec3 own = vec3(0.10, 0.74, 0.96);
    vec3 other = vec3(0.35, 0.37, 0.66);
    vec3 water = mix(other * 0.62, own, v_way.w) * body + mix(other, vec3(0.75, 0.97, 1.0), v_way.w) * crest * 0.7;
    color = mix(color, water, there * u_shown * 0.92);
    float alpha = rim(v_at) * u_fade;
    o_color = vec4(color * alpha, alpha);
  }`;

/** A bar across the street where another well is as near. */
export const MEET_VERTEX = `
  layout(location = 0) in vec4 a_at;
  layout(location = 1) in float a_width;
  ${SHARED}
  out vec2 v_p;
  void main() {
    vec2 corner = vec2(gl_VertexID & 1, gl_VertexID >> 1) * 2.0 - 1.0;
    vec2 across = vec2(-a_at.w, a_at.z);
    vec2 at = a_at.xy + a_at.zw * corner.x * 2.6 + across * corner.y * (a_width * 0.5 + 1.0);
    v_p = corner;
    gl_Position = place(at, 0.0);
  }`;
export const MEET_FRAGMENT = `
  ${SHARED}
  in vec2 v_p;
  out vec4 o_color;
  void main() {
    float line = exp(-v_p.x * v_p.x * 9.0);
    float alpha = line * u_shown * u_fade * smoothstep(150.0, 320.0, u_reach);
    o_color = vec4(vec3(1.0, 0.98, 0.90) * alpha, alpha);
  }`;

export const ROOF_VERTEX = `
  layout(location = 0) in vec2 a_at;
  ${SHARED}
  uniform float u_height;
  out vec2 v_at;
  void main() {
    v_at = a_at;
    gl_Position = place(a_at, u_height);
  }`;
export const ROOF_FRAGMENT = `
  ${SHARED}
  uniform float u_height;
  in vec2 v_at;
  out vec4 o_color;
  void main() {
    vec3 color = mix(vec3(0.300, 0.315, 0.335), vec3(0.108, 0.121, 0.148), u_dark);
    if (u_height < 1.0) color = mix(vec3(0.185, 0.245, 0.175), vec3(0.050, 0.082, 0.058), u_dark);
    float alpha = rim(v_at) * u_fade;
    o_color = vec4(color * alpha, alpha);
  }`;

export const WALL_VERTEX = `
  layout(location = 0) in vec4 a_ends;
  ${SHARED}
  out vec2 v_at;
  out float v_up;
  flat out float v_light;
  void main() {
    v_at = mix(a_ends.xy, a_ends.zw, float(gl_VertexID & 1));
    v_up = float(gl_VertexID >> 1);
    vec2 line = normalize(a_ends.zw - a_ends.xy);
    v_light = 0.5 + 0.5 * dot(vec2(-line.y, line.x), normalize(vec2(-0.55, 0.85)));
    gl_Position = place(v_at, v_up * u_roof);
  }`;
export const WALL_FRAGMENT = `
  ${SHARED}
  in vec2 v_at;
  in float v_up;
  flat in float v_light;
  out vec4 o_color;
  void main() {
    vec3 day = vec3(0.250, 0.250, 0.250) * (0.55 + 0.75 * v_light);
    vec3 night = vec3(0.050, 0.055, 0.070) * (0.7 + 0.5 * v_light);
    vec3 color = mix(day, night, u_dark) * mix(0.55, 1.0, v_up);
    // The light of the street reaches the lower floors.
    color += LAMP * pow(1.0 - v_up, 2.2) * mix(0.02, 0.16, u_dark) * (1.0 - u_shown * 0.6);
    color += vec3(0.05, 0.40, 0.55) * pow(1.0 - v_up, 2.0) * u_shown * 0.35;
    float alpha = rim(v_at) * u_fade;
    o_color = vec4(color * alpha, alpha);
  }`;

/** The edge of a roof, as thin as a line of a drawing. */
export const EDGE_VERTEX = `
  layout(location = 0) in vec4 a_ends;
  ${SHARED}
  out vec2 v_at;
  out float v_side;
  void main() {
    float end = float(gl_VertexID >> 1);
    v_side = float(gl_VertexID & 1) * 2.0 - 1.0;
    vec4 a = place(a_ends.xy, u_roof);
    vec4 b = place(a_ends.zw, u_roof);
    vec2 line = (b.xy / b.w - a.xy / a.w) * u_viewport;
    line = length(line) > 1e-4 ? normalize(line) : vec2(1.0, 0.0);
    vec4 p = mix(a, b, end);
    v_at = mix(a_ends.xy, a_ends.zw, end);
    p.xy += vec2(-line.y, line.x) * v_side * 1.3 * u_ratio / u_viewport * 2.0 * p.w;
    p.z -= 0.0004 * p.w;
    gl_Position = a.w > 0.0 && b.w > 0.0 ? p : vec4(2.0, 2.0, 2.0, 1.0);
  }`;
export const EDGE_FRAGMENT = `
  ${SHARED}
  in vec2 v_at;
  in float v_side;
  out vec4 o_color;
  void main() {
    float alpha = (1.0 - smoothstep(0.2, 1.0, abs(v_side))) * rim(v_at) * u_fade * mix(0.50, 0.36, u_dark);
    o_color = vec4(mix(vec3(0.62, 0.66, 0.70), vec3(0.42, 0.52, 0.66), u_dark) * alpha, alpha);
  }`;

/** Everybody has a place in the row of the house. */
const PERSON = `
  layout(location = 0) in vec4 a_house;    // the middle of the front, and into the house
  layout(location = 1) in vec3 a_person;   // place in the row, day, whether the day is known
  out float v_new;
  out float v_known;
  out float v_there;
  // How far along the row somebody is, how thick, wide and deep the light is.
  vec4 size() {
    return vec4(mix(2.0, 3.1, u_up), mix(1.45, 2.3, u_up), 5.4, mix(0.5, 3.2, u_up));
  }
  void live() {
    float age = u_now - a_person.y;
    v_there = smoothstep(0.0, 0.10, age);
    v_new = v_there * exp(-max(0.0, age - 0.1) * 1.5);
    v_known = a_person.z;
  }
  vec3 row(float along, float aside, float deep) {
    float angle = u_up * 1.5707963;
    vec2 inside = a_house.zw;
    vec2 beside = vec2(-inside.y, inside.x);
    // Lying down the row leads into the house, standing it leads up from the edge of the roof.
    vec2 at = a_house.xy + beside * aside + inside * (along * cos(angle) + (deep + 0.6) * sin(angle));
    return vec3(at, u_roof + 0.12 + along * sin(angle) + deep * cos(angle));
  }`;
export const PERSON_VERTEX = `
  ${SHARED}
  ${PERSON}
  out vec3 v_box;
  flat out vec3 v_face;
  const int CORNER[36] = int[36](0,1,2, 2,1,3, 4,6,5, 5,6,7, 0,2,4, 4,2,6, 1,5,3, 3,5,7, 0,4,1, 1,4,5, 2,3,6, 6,3,7);
  const vec3 FACE[6] = vec3[6](vec3(0,0,-1), vec3(0,0,1), vec3(-1,0,0), vec3(1,0,0), vec3(0,-1,0), vec3(0,1,0));
  void main() {
    live();
    int id = CORNER[gl_VertexID];
    vec3 corner = vec3(id & 1, (id >> 1) & 1, id >> 2);
    vec4 s = size();
    float grow = v_there;
    vec3 at = row(a_person.x * s.x + corner.y * s.y * grow, (corner.x - 0.5) * s.z * mix(0.6, 1.0, grow), corner.z * s.w);
    v_box = corner;
    v_face = FACE[gl_VertexID / 6];
    gl_Position = v_there > 0.0 ? place(at.xy, at.z) : vec4(2.0, 2.0, 2.0, 1.0);
  }`;
export const PERSON_FRAGMENT = `
  ${SHARED}
  in vec3 v_box;
  flat in vec3 v_face;
  in float v_new;
  in float v_known;
  in float v_there;
  out vec4 o_color;
  void main() {
    vec3 calm = mix(vec3(0.56, 0.44, 0.36), vec3(0.98, 0.60, 0.27), v_known);
    vec3 color = mix(calm, vec3(1.0, 0.97, 0.88), v_new);
    float side = abs(v_face.x) > 0.5 ? 0.62 : abs(v_face.y) > 0.5 ? 0.86 : 1.0;
    vec2 p = abs(v_box.xy - 0.5) * 2.0;
    float glow = abs(v_face.z) > 0.5 ? 1.0 - 0.22 * dot(p, p) * 0.5 : 1.0;
    color *= side * glow * mix(0.86, 1.0, u_dark);
    o_color = vec4(color, 1.0) * u_fade * v_there;
  }`;

export const HALO_VERTEX = `
  ${SHARED}
  ${PERSON}
  out vec2 v_p;
  void main() {
    live();
    vec4 s = size();
    vec2 corner = vec2(gl_VertexID & 1, gl_VertexID >> 1) * 2.0 - 1.0;
    v_p = corner;
    vec3 at = row((a_person.x + 0.5) * s.x, 0.0, s.w * 0.5);
    vec4 p = place(at.xy, at.z);
    vec4 q = place(at.xy + vec2(1.0, 0.0), at.z);
    // As large as so many metres look from here.
    float metre = length((q.xy / q.w - p.xy / p.w) * u_viewport * 0.5);
    float size_px = metre * mix(8.0, 26.0, v_new);
    p.xy += corner * size_px / u_viewport * 2.0 * p.w;
    p.z -= 0.0006 * p.w;
    gl_Position = v_there > 0.0 ? p : vec4(2.0, 2.0, 2.0, 1.0);
  }`;
export const HALO_FRAGMENT = `
  ${SHARED}
  in vec2 v_p;
  in float v_new;
  in float v_known;
  in float v_there;
  out vec4 o_color;
  void main() {
    float r = dot(v_p, v_p);
    if (r > 1.0) discard;
    float soft = exp(-r * 4.0) * (1.0 - r);
    vec3 color = mix(vec3(1.0, 0.48, 0.16), vec3(1.0, 0.84, 0.58), v_new);
    float power = mix(0.10 * mix(0.35, 1.0, v_known), 0.50, v_new) * mix(0.55, 1.0, u_dark);
    o_color = vec4(color * soft * power * v_there * u_fade, 0.0);
  }`;

/** The line that was measured back then, above the roofs. */
export const DOT_VERTEX = `
  layout(location = 0) in vec3 a_dot;
  ${SHARED}
  out vec2 v_p;
  out float v_there;
  void main() {
    vec2 corner = vec2(gl_VertexID & 1, gl_VertexID >> 1) * 2.0 - 1.0;
    v_p = corner;
    v_there = smoothstep(a_dot.z, a_dot.z + 0.05, (u_reach - 260.0) / 90.0);
    vec4 p = place(a_dot.xy, u_roof + 1.0);
    p.xy += corner * 2.4 * u_ratio / u_viewport * 2.0 * p.w;
    gl_Position = p;
  }`;
export const DOT_FRAGMENT = `
  ${SHARED}
  in vec2 v_p;
  in float v_there;
  out vec4 o_color;
  void main() {
    float r = length(v_p);
    float alpha = (1.0 - smoothstep(0.62, 1.0, r)) * v_there * u_shown * u_fade * 0.95;
    o_color = vec4(vec3(1.0, 0.97, 0.88) * alpha, alpha);
  }`;

/** A well: rings on the ground and a beam above it, so that it is seen between the houses. */
export const BEAM_VERTEX = `
  ${SHARED}
  uniform vec2 u_at;
  uniform vec2 u_kind;                    // of the story, closed
  uniform float u_part;                   // 0 is the ground, 1 the beam
  out vec2 v_p;
  void main() {
    vec2 corner = vec2(gl_VertexID & 1, gl_VertexID >> 1);
    if (u_part < 0.5) {
      v_p = corner * 2.0 - 1.0;
      gl_Position = place(u_at + v_p * mix(6.0, 15.0, u_kind.x), 0.05);
    } else {
      v_p = vec2(corner.x * 2.0 - 1.0, corner.y);
      float height = corner.y * mix(20.0, 46.0, u_kind.x);
      vec4 p = place(u_at, height);
      vec4 q = place(u_at + vec2(1.0, 0.0), height);
      float metre = length((q.xy / q.w - p.xy / p.w) * u_viewport * 0.5);
      p.x += v_p.x * max(3.0 * u_ratio, metre * mix(1.2, 2.2, u_kind.x)) / u_viewport.x * 2.0 * p.w;
      gl_Position = p;
    }
  }`;
export const BEAM_FRAGMENT = `
  ${SHARED}
  uniform vec2 u_kind;
  uniform float u_part;
  in vec2 v_p;
  out vec4 o_color;
  void main() {
    vec3 water = mix(vec3(0.42, 0.50, 0.95), vec3(0.20, 0.82, 1.0), u_kind.x);
    vec3 color = mix(water, vec3(1.0, 0.30, 0.20), u_kind.y);
    float power;
    if (u_part < 0.5) {
      float r = length(v_p);
      if (r > 1.0) discard;
      float beat = fract(u_time * 0.35);
      float w = fwidth(r) * 1.5;
      float ring = (1.0 - smoothstep(0.0, w + 0.05, abs(r - beat))) * (1.0 - beat) * (1.0 - u_kind.y);
      float rim = 1.0 - smoothstep(0.0, w + 0.03, abs(r - 0.28));
      power = exp(-r * r * 9.0) * 0.9 + ring * 0.55 + rim * 0.75;
    } else {
      power = exp(-v_p.x * v_p.x * 5.0) * pow(1.0 - v_p.y, 1.3) * mix(0.75, 1.15, u_kind.x);
    }
    o_color = vec4(color * power * u_fade * mix(0.55, 1.0, u_kind.x), 0.0);
  }`;
