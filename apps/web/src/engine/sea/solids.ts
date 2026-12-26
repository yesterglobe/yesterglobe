import type { Camera } from '../camera.ts';
import { Program } from '../gl.ts';
import { CORNER } from '../mesh.ts';
import type { Axes, Vec } from '../vector.ts';
import { LENS, type Light, SKY } from './light.ts';
import { LENGTH } from './lines.ts';

type Gl = WebGL2RenderingContext;

const VERTEX = `
  layout(location = 0) in vec3 a_place;
  layout(location = 1) in vec3 a_normal;
  layout(location = 2) in vec3 a_color;
  layout(location = 3) in vec2 a_more;   // stuff, light of the lamps
  uniform mat3 u_axes;
  uniform vec3 u_at;
  uniform vec3 u_scale;
  uniform float u_sheer;
  ${LENS}
  out vec3 v_world;
  out vec3 v_local;
  out vec3 v_normal;
  out vec3 v_flat;
  out vec3 v_color;
  flat out int v_stuff;
  out float v_lamps;
  // The decks rise towards bow and stern. The same curve is in lines.ts.
  float sheer(float x) {
    float s = x / ${LENGTH.toFixed(3)};
    return s < 0.45 ? 3.9624 * pow((0.45 - s) / 0.45, 2.0) : s > 0.55 ? 1.524 * pow((s - 0.55) / 0.45, 2.0) : 0.0;
  }
  void main() {
    vec3 p = a_place * u_scale;
    v_local = p;
    p.z += sheer(-p.x) * u_sheer * clamp(p.z / 9.0, 0.0, 1.0);
    v_world = u_axes * p + u_at;
    v_normal = u_axes * normalize(a_normal / u_scale);
    v_flat = a_normal;
    v_color = a_color;
    v_stuff = int(a_more.x + 0.5);
    v_lamps = a_more.y;
    gl_Position = lens(v_world);
  }`;

const FRAGMENT = `
  in vec3 v_world;
  in vec3 v_local;
  in vec3 v_normal;
  in vec3 v_flat;
  in vec3 v_color;
  flat in int v_stuff;
  in float v_lamps;
  out vec4 o_color;
  uniform vec3 u_look;       // the eye, never mirrored
  uniform float u_lamps;
  uniform float u_mirrored;
  uniform float u_shade;     // 1 for another ship
  uniform vec4 u_beside;     // where the light of the ship comes from, and how much
  ${SKY}

  // Round windows in a row: how much of this pixel shines.
  float row(vec2 p, float z, float gap, float r, float lit, float seed, float px) {
    float k = floor(p.x / gap);
    float one = hash(vec2(k, seed));
    float d = length(vec2(p.x - (k + 0.5 + (hash(vec2(k, seed + 7.0)) - 0.5) * 0.3) * gap, p.y - z));
    float dot_ = (1.0 - smoothstep(r - px * 0.7, r + px * 0.7, d)) * min(1.0, 1.5 * r / px) * step(one, lit) * (0.6 + 0.8 * hash(vec2(k, seed + 5.0)));
    // Far away the single windows melt into a line of light.
    float line = (1.0 - smoothstep(r, r + px, abs(p.y - z))) * min(1.0, r / px) * lit * 1.9 * r / gap;
    return mix(dot_, line, smoothstep(0.28, 0.6, px / gap));
  }
  // Windows with corners.
  float pane(vec2 p, float z, float gap, vec2 size, float lit, float seed, float px) {
    float k = floor(p.x / gap);
    // Behind some of them a curtain is drawn.
    float bright = 0.45 + 0.75 * hash(vec2(k, seed + 3.0));
    vec2 d = abs(vec2(p.x - (k + 0.5) * gap, p.y - z)) - size * 0.5;
    float in_ = (1.0 - smoothstep(-px * 0.5, px * 0.5, max(d.x, d.y))) * step(hash(vec2(k, seed)), lit) * bright;
    float line = (1.0 - smoothstep(-px * 0.5, px * 0.5, d.y)) * lit * 0.82 * size.x / gap;
    return mix(in_, line, smoothstep(0.35, 0.8, px / gap));
  }

  void main() {
    if (u_mirrored > 0.5 && v_world.z < 0.0) discard;
    vec3 way = u_look - v_world;
    float far = length(way);
    way /= far;
    vec3 n = normalize(v_normal);
    if (dot(n, way) < 0.0) n = -n;
    vec3 color = v_color;
    float shine = 0.0;
    vec3 glow = vec3(1.0, 0.56, 0.2) * 1.9;
    // Along the wall and up, whichever way it faces.
    vec2 wall = vec2(abs(v_flat.x) > 0.8 ? v_local.y + 40.0 : -v_local.x, v_local.z);
    float px = max(fwidth(wall.x), fwidth(wall.y)) + 1e-4;

    if (v_stuff == 1) {
      float z = wall.y;
      float edge = max(0.02, px * 0.6);
      vec3 red = vec3(0.17, 0.028, 0.018);
      vec3 white = vec3(0.6, 0.59, 0.55);
      vec3 gold = vec3(0.5, 0.33, 0.1);
      float plate = 0.92 + 0.16 * grain(vec2(wall.x * 0.35, z * 0.8));
      if (u_shade > 0.5) {
        // Another ship: black with a white line.
        color = mix(mix(red, v_color, smoothstep(-0.2, 0.1, z)), white, smoothstep(9.0 - edge, 9.0 + edge, z)) * plate;
        shine += row(wall, 6.6, 2.9, 0.25, 0.5, 1.0, px) + row(wall, 4.1, 2.9, 0.25, 0.4, 2.0, px);
      } else {
        color = mix(red, v_color, smoothstep(-edge, edge, z + 0.15));
        color = mix(color, gold, smoothstep(9.98 - edge, 9.98 + edge, z));
        color = mix(color, white, smoothstep(10.2 - edge, 10.2 + edge, z));
        color *= plate;
        float ends = smoothstep(8.0, 20.0, wall.x) * (1.0 - smoothstep(246.0, 256.0, wall.x));
        float middle = smoothstep(52.0, 54.0, wall.x) * (1.0 - smoothstep(213.0, 215.0, wall.x));
        shine += ends * row(wall, 2.05, 3.7, 0.2, 0.42, 3.0, px);
        shine += ends * row(wall, 4.95, 2.7, 0.22, 0.7, 4.0, px);
        shine += ends * row(wall, 7.75, 2.35, 0.23, 0.82, 5.0, px);
        shine += (middle * 0.86 + (1.0 - middle) * step(wall.x, 37.0) * 0.5) * row(wall, 10.98, 2.2, 0.23, 0.9, 6.0, px);
        shine += middle * pane(wall, 13.55, 2.6, vec2(1.25, 1.15), 0.86, 7.0, px);
        // The big windows of the dining saloon.
        shine += pane(wall, 7.75, 1.9, vec2(1.1, 0.95), 1.0, 8.0, px) * smoothstep(118.0, 119.0, wall.x) * (1.0 - smoothstep(151.0, 152.0, wall.x)) * 0.9;
      }
    } else if (v_stuff == 2 && abs(v_flat.z) < 0.5) {
      float z = wall.y;
      // Every deck has one row of windows at the height of the eyes.
      float level = z < 12.0 ? 10.7 : z < 14.7 ? 13.45 : z < 17.7 ? 16.35 : 19.35;
      shine += pane(wall, level, abs(v_flat.x) > 0.8 ? 2.1 : 1.72, vec2(1.0, 1.05), 0.88, level, px);
    } else if (v_stuff == 3) {
      shine += 0.13 + pane(wall, 16.2, 2.9, vec2(1.7, 1.6), 1.0, 9.0, px) * 0.85;
    } else if (v_stuff == 4) {
      color *= 0.8 + 0.4 * grain(vec2(v_local.x * 0.4, v_local.y * 6.0));
    } else if (v_stuff == 5) {
      // Smooth where it melted, rough where it broke.
      float rough = grain(v_local.xy * 0.2 + v_local.z * 0.31) + 0.5 * grain(v_local.yz * 0.9 + v_local.x * 0.4);
      color *= 0.62 + 0.42 * rough;
      color = mix(vec3(0.24, 0.42, 0.5), color, smoothstep(0.1, 2.2, v_world.z));
    } else if (v_stuff == 6) {
      shine = 2.6;
    } else if (v_stuff == 7) {
      color *= 0.5 + grain(vec2(v_local.y * 0.7, v_local.z * 1.6));
    }

    float up = 0.5 + 0.5 * n.z;
    vec3 light = mix(horizon(), zenith() * 1.3, up) * (v_stuff == 5 ? mix(0.5, 1.5, twilight()) : 1.0);
    // Starlight: a little more than there was, or nobody would see the ship at all.
    light += vec3(0.009, 0.0125, 0.019) * (v_stuff == 5 ? 0.5 : 1.0) * (1.0 - twilight()) * (0.45 + 0.55 * up);
    float high = smoothstep(-0.8, 3.0, u_height);
    light += vec3(1.0, mix(0.55, 0.92, day()), mix(0.28, 0.8, day())) * max(0.0, dot(n, u_sun)) * high * mix(0.7, 1.35, day());
    vec3 to = u_flash.xyz - v_world;
    float off = length(to);
    light += vec3(0.8, 0.88, 1.0) * u_flash.w * (0.3 + 0.7 * max(0.0, dot(n, to / off))) * 0.62 / (1.0 + off * off / 90000.0);
    // The lamps on the boat deck reach the funnels only at their feet.
    float reach = exp(-max(0.0, v_local.z - 20.5) / 6.5);
    light += vec3(1.0, 0.6, 0.27) * v_lamps * u_lamps * 0.4 * reach;
    if (u_beside.w > 0.0) {
      vec3 ship = u_beside.xyz - v_world;
      float apart = length(ship);
      light += (v_stuff == 5 ? vec3(0.42, 0.4, 0.38) : vec3(1.0, 0.6, 0.27)) * u_beside.w * 0.2 * (0.25 + 0.75 * max(0.0, dot(n, ship / apart)))
        / (1.0 + apart * apart / 1400.0);
    }
    // Ice throws back all colours alike.
    if (v_stuff == 5) light = mix(light, vec3(dot(light, vec3(0.3, 0.5, 0.2))) * vec3(0.97, 1.0, 1.05), 0.55 * twilight());
    vec3 c = color * light + glow * shine * u_lamps * mix(1.0, 0.25, day());
    c = mix(c, sky(vec3(-way.xy, 0.0)), 1.0 - exp(-far / 26000.0));
    o_color = vec4(c, 1.0);
  }`;

export interface Item {
  shape: string;
  at: Vec;
  axes: Axes;
  scale?: Vec;
  /** Whether its decks rise towards the ends like those of the Titanic. */
  sheer?: boolean;
  /** Another ship, with lamps of her own. */
  other?: boolean;
  lamps?: number;
  /** Where the light of the ship beside it comes from, and how much of it. */
  beside?: [number, number, number, number];
}

const NOTHING = [0, 0, 0, 0] as const;

/** Draws everything that is made of plates and planks. */
export class Solids {
  readonly #gl: Gl;
  readonly #program: Program;
  readonly #shapes = new Map<string, { vao: WebGLVertexArrayObject; count: number }>();

  constructor(gl: Gl) {
    this.#gl = gl;
    this.#program = new Program(gl, VERTEX, FRAGMENT);
  }

  has(id: string): boolean {
    return this.#shapes.has(id);
  }
  add(id: string, data: number[]): void {
    const gl = this.#gl;
    const vao = gl.createVertexArray();
    gl.bindVertexArray(vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(data), gl.STATIC_DRAW);
    for (const [i, [size, from]] of [
      [3, 0],
      [3, 3],
      [3, 6],
      [2, 9],
    ].entries() as IterableIterator<[number, [number, number]]>) {
      gl.enableVertexAttribArray(i);
      gl.vertexAttribPointer(i, size, gl.FLOAT, false, CORNER * 4, from * 4);
    }
    gl.bindVertexArray(null);
    this.#shapes.set(id, { vao, count: data.length / CORNER });
  }

  draw(items: Item[], camera: Camera, light: Light, mirrored: boolean): void {
    const gl = this.#gl;
    const program = look(gl, this.#program.use(), camera, light, mirrored)
      .float('u_look', ...camera.eye)
      .float('u_mirrored', mirrored ? 1 : 0);
    gl.disable(gl.BLEND);
    gl.enable(gl.DEPTH_TEST);
    gl.depthFunc(gl.LEQUAL);
    gl.depthMask(true);
    for (const { shape, at, axes, scale, sheer, other, lamps, beside } of items) {
      const mesh = this.#shapes.get(shape);
      if (!mesh) continue;
      program
        .float('u_at', ...at)
        .float('u_scale', ...(scale ?? ([1, 1, 1] as const)))
        .float('u_sheer', sheer ? 1 : 0)
        .float('u_shade', other ? 1 : 0)
        .float('u_lamps', lamps ?? light.lamps)
        .float('u_beside', ...(beside ?? NOTHING));
      gl.uniformMatrix3fv(program.at('u_axes'), false, axes.flat());
      gl.bindVertexArray(mesh.vao);
      gl.drawArrays(gl.TRIANGLES, 0, mesh.count);
    }
    gl.bindVertexArray(null);
  }
}

/** Camera and light, which every program here needs. */
export function look(
  gl: Gl,
  program: Program,
  camera: Camera,
  light: Light,
  mirrored: boolean,
): Program {
  const [right, up, ahead] = camera.axes;
  program
    .float('u_eye', ...camera.eye)
    .float('u_tan', ...camera.tan)
    .float('u_shift', ...camera.shift)
    .float('u_mirror', mirrored ? -1 : 1)
    .float('u_height', light.height)
    .float('u_sun', ...light.sun)
    .float('u_flash', ...light.flash.at, light.flash.much);
  gl.uniformMatrix3fv(program.at('u_camera'), false, [...right, ...up, ...ahead]);
  return program;
}
