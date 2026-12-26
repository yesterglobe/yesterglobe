import type { Camera } from '../camera.ts';
import { Program } from '../gl.ts';
import { inward, len, sub, type Vec } from '../vector.ts';
import type { Home, Space } from './space.ts';

type Gl = WebGL2RenderingContext;

/** Every segment is drawn as a ribbon that has the same width at every distance. */
const VERTEX = `
  layout(location = 0) in vec3 a_from;
  layout(location = 1) in vec3 a_from_rest;
  layout(location = 2) in float a_from_time;
  layout(location = 3) in vec3 a_to;
  layout(location = 4) in vec3 a_to_rest;
  layout(location = 5) in float a_to_time;
  uniform mat3 u_camera;
  uniform vec3 u_eye;
  uniform vec3 u_eye_rest;
  uniform vec2 u_tan;
  uniform vec2 u_shift;
  uniform vec2 u_size;
  uniform float u_width;
  out vec3 v_at;
  uniform float u_now;
  out float v_since;
  out float v_side;
  void main() {
    // The big and the small part of each number apart: a float alone jumps by metres out there.
    vec3 a = transpose(u_camera) * ((a_from - u_eye) + (a_from_rest - u_eye_rest));
    vec3 b = transpose(u_camera) * ((a_to - u_eye) + (a_to_rest - u_eye_rest));
    float near = 1e-4;
    if (a.z < near && b.z < near) { gl_Position = vec4(2.0, 2.0, 2.0, 1.0); return; }
    vec2 cut = vec2(0.0, 1.0);
    if (a.z < near) cut.x = (near - a.z) / (b.z - a.z);
    if (b.z < near) cut.y = (near - a.z) / (b.z - a.z);
    vec3 p = mix(a, b, cut.x), q = mix(a, b, cut.y);
    vec2 s = (p.xy / p.z / u_tan + u_shift) * u_size, e = (q.xy / q.z / u_tan + u_shift) * u_size;
    vec2 way = e - s;
    float l = length(way);
    way = l > 1e-4 ? way / l : vec2(1.0, 0.0);
    bool end = (gl_VertexID & 1) == 1;
    v_side = (gl_VertexID >> 1) == 1 ? 1.0 : -1.0;
    vec2 at = (end ? e : s) + vec2(-way.y, way.x) * v_side * (u_width * 0.5 + 1.0) + way * (end ? 0.4 : -0.4);
    v_at = end ? q : p;
    // Divided by the depth, so that time runs correctly along a line that comes towards the eye.
    // Counted from now: the clock of the voyage has too many digits to be exact in between.
    v_since = mix(u_now - a_from_time, u_now - a_to_time, end ? cut.y : cut.x);
    gl_Position = vec4(at / u_size * v_at.z, 0.0, v_at.z);
  }`;

const FRAGMENT = `
  in vec3 v_at;
  in float v_since;
  in float v_side;
  out vec4 o_color;
  uniform vec3 u_color;
  uniform float u_width;
  uniform float u_back;      // seconds until the past has faded
  uniform float u_forth;     // the same for what is still to come
  uniform float u_fade;
  uniform vec4 u_balls[2];
  void main() {
    float far = length(v_at);
    vec3 ray = v_at / far;
    for (int i = 0; i < 2; i++) {
      float along = dot(u_balls[i].xyz, ray);
      float off = length(cross(u_balls[i].xyz, ray));
      float r = u_balls[i].w * 0.99995;
      if (along > 0.0 && off < r && along - sqrt((r - off) * (r + off)) < far * 0.9995) discard;
    }
    float light = v_since >= 0.0 ? 0.9 * exp(-v_since / u_back) : 0.34 * exp(v_since / u_forth);
    float edge = clamp((u_width * 0.5 + 0.5 - abs(v_side) * (u_width * 0.5 + 1.0)) + 0.5, 0.0, 1.0);
    float a = light * edge * u_fade;
    if (a < 0.004) discard;
    o_color = vec4(u_color * a, a * 0.8);
  }`;

const FLOATS = 7;

interface Line {
  buffer: WebGLBuffer;
  array: WebGLVertexArrayObject;
  times: Float64Array;
}

/** How long the past and the future of a path stay visible, in seconds of the voyage. */
export interface Memory {
  back: number;
  forth: number;
  /** Nothing before the one second and after the other is shown. */
  since?: number;
  until?: number;
}
/** The ground of the Earth, that turns away below whoever leaves it. */
type Seen = Home | 'ground';

/** The ways of the crafts through space, seen from the Earth or from the turning Moon. */
export class Trails {
  readonly #gl: Gl;
  readonly #program: Program;
  readonly #lines = new Map<string, Line>();
  readonly #space: Space;

  constructor(gl: Gl, space: Space) {
    this.#gl = gl;
    this.#space = space;
    this.#program = new Program(gl, VERTEX, FRAGMENT);
  }

  draw(
    id: string,
    { home, ...camera }: Omit<Camera, 'home'> & { home: Seen },
    now: number,
    { back, forth, since, until }: Memory,
    color: readonly number[],
    balls: { center: Vec; radius: number }[],
    look: { width: number; fade: number; size: [number, number] },
  ): void {
    const gl = this.#gl;
    const line = this.#line(id, home);
    if (!line) return;
    const begin = Math.max(now - back * 5, since ?? 0);
    const first = Math.max(0, below(line.times, begin) - 1);
    const end = Math.min(now + forth * 5, until ?? Number.POSITIVE_INFINITY);
    const last = Math.min(line.times.length - 1, below(line.times, end) + 1);
    if (last <= first) return;
    const eye = camera.eye.map((x) => Math.fround(x)) as Vec;
    const rest = camera.eye.map((x, i) => x - (eye[i] ?? 0));
    const [right, up, ahead] = camera.axes;
    const program = this.#program
      .use()
      .float('u_eye', ...eye)
      .float('u_eye_rest', ...rest)
      .float('u_tan', ...camera.tan)
      .float('u_shift', ...camera.shift)
      .float('u_size', look.size[0] / 2, look.size[1] / 2)
      .float('u_width', look.width)
      .float('u_color', ...color)
      .float('u_now', now)
      .float('u_back', back)
      .float('u_forth', forth)
      .float('u_fade', look.fade);
    gl.uniformMatrix3fv(program.at('u_camera'), false, [...right, ...up, ...ahead]);
    const seen = balls.flatMap(({ center, radius }) => {
      const d = center.map((x, i) => x - (camera.eye[i] ?? 0));
      const along = camera.axes.map((axis) => axis.reduce((sum, x, i) => sum + x * (d[i] ?? 0), 0));
      return [...along, radius];
    });
    gl.uniform4fv(program.at('u_balls'), seen);
    const near = this.#near(id, home, line, now, first, last);
    this.#stroke(line, first, near?.from ?? last);
    if (!near) return;
    this.#stroke(near.line, 0, near.line.times.length - 1);
    this.#stroke(line, near.to, last);
  }

  /**
   * The way right around a ship, finer the closer it is. From beside the ship one would see that
   * the pieces of the whole line pass it by a hundred metres.
   */
  #near(id: string, home: Seen, { times }: Line, now: number, first: number, last: number) {
    if (this.#space.legs(id).length === 0) return null;
    const here = below(times, now);
    const [from, to] = [Math.max(first, here - 3), Math.min(last, here + 2)];
    const [start = now, end = now] = [times[from], times[to]];
    if (to <= from || now <= start || now >= end) return null;
    const steps = Array.from({ length: 18 }, (_, i) => 0.55 ** i);
    const seconds = [
      ...steps.map((s) => now - (now - start) * s),
      now,
      ...steps.map((s) => now + (end - now) * s).reverse(),
    ];
    const points = seconds.flatMap((t) => this.#point(id, home, t) ?? []);
    if (points.length < 2) return null;
    this.add('near', home, points);
    const line = this.#lines.get(`near ${home}`);
    return line ? { line, from, to } : null;
  }

  #point(id: string, home: Seen, t: number, at = t): { p: Vec; t: number } | null {
    const spot = this.#space.craft(id, at);
    if (!spot) return null;
    const p = this.#space.move(spot.p, spot.home, home === 'moon' ? 'moon' : 'sky', t);
    return { p: home === 'ground' ? inward(this.#space.earthAxes(t), p) : p, t };
  }

  #stroke(line: Line, first: number, last: number): void {
    if (last <= first) return;
    const gl = this.#gl;
    gl.bindVertexArray(line.array);
    gl.bindBuffer(gl.ARRAY_BUFFER, line.buffer);
    const stride = FLOATS * 4;
    for (const [i, size, offset] of LAYOUT) {
      gl.enableVertexAttribArray(i);
      gl.vertexAttribPointer(i, size, gl.FLOAT, false, stride, first * stride + offset * 4);
      gl.vertexAttribDivisor(i, 1);
    }
    gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, last - first);
    gl.bindVertexArray(null);
  }

  /** A line that does not belong to a ship, such as footprints. */
  add(id: string, home: Seen, points: { p: Vec; t: number }[]): void {
    const gl = this.#gl;
    const known = this.#lines.get(`${id} ${home}`);
    const buffer = known?.buffer ?? gl.createBuffer();
    const numbers = points.flatMap(({ p, t }) => {
      const big = p.map((x) => Math.fround(x));
      return [...big, ...p.map((x, i) => x - (big[i] ?? 0)), t];
    });
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
    gl.bufferData(
      gl.ARRAY_BUFFER,
      new Float32Array(numbers),
      known ? gl.DYNAMIC_DRAW : gl.STATIC_DRAW,
    );
    const times = Float64Array.from(points, ({ t }) => t);
    this.#lines.set(`${id} ${home}`, {
      buffer,
      array: known?.array ?? gl.createVertexArray(),
      times,
    });
  }

  #line(id: string, home: Seen): Line | undefined {
    const known = this.#lines.get(`${id} ${home}`);
    if (known) return known;
    const points: { p: Vec; t: number }[] = [];
    for (const leg of this.#space.legs(id)) {
      // Joined to the other craft it has no way of its own.
      if (leg.beside) continue;
      for (let i = 1; i < leg.t.length; i++) {
        const [a = 0, b = 0] = [leg.t[i - 1], leg.t[i]];
        // So many pieces that no corner can be seen: finer close to the ground.
        const [va, vb] = [leg.v.slice(i * 3 - 3, i * 3), leg.v.slice(i * 3, i * 3 + 3)] as [
          Vec,
          Vec,
        ];
        const height = this.#space.distances(id, a)?.height ?? 0;
        const bow = (len(sub(vb, va)) * (b - a)) / 8;
        const parts = Math.max(
          2,
          Math.min(90, Math.ceil(Math.sqrt(bow / (0.0004 + height / 900)))),
        );
        for (let k = i === 1 ? 0 : 1; k <= parts; k++) {
          const t = a + ((b - a) * k) / parts;
          // The very end belongs to the next leg already.
          const point = this.#point(id, home, t, Math.min(t, b - (b - a) * 1e-9));
          if (point) points.push(point);
        }
      }
    }
    this.add(id, home, points);
    return this.#lines.get(`${id} ${home}`);
  }
}

const LAYOUT = [
  [0, 3, 0],
  [1, 3, 3],
  [2, 1, 6],
  [3, 3, 7],
  [4, 3, 10],
  [5, 1, 13],
] as const;

/** How many numbers of a rising list are smaller. */
function below(list: Float64Array, x: number): number {
  let [low, high] = [0, list.length];
  while (low < high) {
    const middle = (low + high) >> 1;
    if ((list[middle] ?? 0) < x) low = middle + 1;
    else high = middle;
  }
  return low;
}
