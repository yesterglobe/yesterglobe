import type { CustomRenderMethodInput } from 'maplibre-gl';
import type { ActiveRow, TerritoryModel } from '../data/territories.ts';
import type { MeshBatch } from '../data/topology.worker.ts';
import { flat, Program, type Rgb, rgb, SCREEN_VERTEX, texture } from '../gl.ts';
import type { Frame, Layer } from '../layer.ts';

type Gl = WebGL2RenderingContext;
const STATE_WIDTH = 256;

const VERTEX = `
  layout(location = 0) in vec2 a_position;
  layout(location = 1) in float a_part;
  uniform sampler2D u_state;
  uniform sampler2D u_order;
  flat out vec4 v_color;
  flat out float v_depth;
  out float v_across;
  void main() {
    int id = int(a_part);
    ivec2 cell = ivec2(id % ${STATE_WIDTH}, id / ${STATE_WIDTH});
    vec4 state = texelFetch(u_state, cell, 0);
    v_color = vec4(state.rgb * state.a, state.a);
    v_depth = texelFetch(u_order, cell, 0).r;
    v_across = a_position.x + a_position.y;
    gl_Position = projectTile(a_position);
  }`;
const FRAGMENT = `
  flat in vec4 v_color;
  flat in float v_depth;
  out vec4 o_color;
  // Thin triangles can fold over on the curved globe. With one depth per part no pixel
  // is painted twice by the same part, which would show while it fades.
  void main() { o_color = v_color; gl_FragDepth = v_depth; }`;

/**
 * An island in the open sea is smaller than a pixel for most of the way down to it. Until it can
 * be seen by itself a dot stands for it, or half of the globe would belong to nobody.
 */
const DOTS = `
  layout(location = 0) in vec4 a_island;
  uniform sampler2D u_state;
  uniform sampler2D u_order;
  uniform float u_world;
  uniform float u_least;
  flat out vec4 v_color;
  flat out float v_depth;
  void main() {
    int id = int(a_island.z);
    ivec2 cell = ivec2(id % ${STATE_WIDTH}, id / ${STATE_WIDTH});
    vec4 state = texelFetch(u_state, cell, 0);
    v_color = vec4(state.rgb * state.a, state.a);
    v_depth = texelFetch(u_order, cell, 0).r;
    bool seen = state.a > 0.0 && a_island.w * u_world < u_least;
    gl_PointSize = u_least;
    gl_Position = seen ? projectTile(a_island.xy) : vec4(2.0, 2.0, 2.0, 1.0);
  }`;
const DOT = `
  flat in vec4 v_color;
  flat in float v_depth;
  out vec4 o_color;
  void main() {
    if (length(gl_PointCoord - 0.5) > 0.5) discard;
    o_color = v_color;
    gl_FragDepth = v_depth;
  }`;

/**
 * The land of peoples lies as stripes over the states. They hang on the ground, not on the
 * screen, so they stay in place when the map moves. From one zoom level to the next each of them
 * splits in two. The second picture keeps them apart from the colours, in which borders are found.
 */
const STRIPES = `
  flat in vec4 v_color;
  flat in float v_depth;
  in float v_across;
  uniform float u_zoom;
  layout(location = 0) out vec4 o_color;
  layout(location = 1) out vec4 o_stripe;
  float stripe(float at) {
    float soft = fwidth(at);
    float d = abs(fract(at) - 0.5);
    return smoothstep(0.25 - soft, 0.25 + soft, d);
  }
  void main() {
    float level = floor(u_zoom);
    float at = v_across * exp2(level) * 40.0;
    float next = smoothstep(0.3, 0.7, u_zoom - level);
    o_color = v_color;
    o_stripe = vec4(mix(stripe(at), stripe(at * 2.0), next));
    gl_FragDepth = v_depth;
  }`;

/**
 * Finds borders in the finished picture instead of drawing them as lines: a pixel is
 * near a border if pixels around it have another colour. That gives the pigment edge
 * of a hand-coloured atlas, works for every zoom and stays correct while two states
 * blend into each other.
 */
const COMPOSITE = `
  in vec2 v_uv;
  out vec4 o_color;
  uniform sampler2D u_picture;
  uniform vec2 u_pixel;
  uniform vec3 u_ink;
  uniform float u_fill;
  uniform float u_there;
  float other(vec4 a, vec4 b) {
    return clamp(length(a.rgb - b.rgb) * 5.0 + abs(a.a - b.a) * 1.4, 0.0, 1.0);
  }
  void main() {
    vec4 c = texture(u_picture, v_uv);
    if (c.a < 0.01) discard;
    float line = 0.0, near = 0.0, wide = 0.0;
    for (int i = 0; i < 8; i++) {
      float a = float(i) * 0.7853982;
      vec2 d = vec2(cos(a), sin(a));
      vec2 e = vec2(cos(a + 0.39), sin(a + 0.39));
      line += other(c, texture(u_picture, v_uv + d * u_pixel * 0.9));
      near += other(c, texture(u_picture, v_uv + e * u_pixel * 3.2));
      wide += other(c, texture(u_picture, v_uv + d * u_pixel * 7.5));
    }
    line = smoothstep(0.6, 3.6, line);
    near = min(near / 4.0, 1.0);
    wide = min(wide / 4.5, 1.0);
    vec3 pigment = c.rgb / c.a;
    float strength = u_fill + 0.20 * wide + 0.24 * near;
    vec3 color = mix(pigment, mix(pigment, u_ink, 0.45), line * 0.8);
    float alpha = c.a * mix(strength, 0.92, line * 0.8) * u_there;
    o_color = vec4(color * alpha, alpha);
  }`;

/** The same way of finding borders, but between the borders there are stripes. */
const LANDS = `
  in vec2 v_uv;
  out vec4 o_color;
  uniform sampler2D u_picture;
  uniform sampler2D u_stripes;
  uniform vec2 u_pixel;
  void main() {
    vec4 c = texture(u_picture, v_uv);
    if (c.a < 0.01) discard;
    float line = 0.0;
    for (int i = 0; i < 8; i++) {
      float a = float(i) * 0.7853982;
      vec4 b = texture(u_picture, v_uv + vec2(cos(a), sin(a)) * u_pixel * 0.9);
      line += clamp(length(c.rgb - b.rgb) * 5.0 + abs(c.a - b.a) * 1.4, 0.0, 1.0);
    }
    line = smoothstep(0.6, 3.6, line);
    float alpha = c.a * max(texture(u_stripes, v_uv).r * 0.6, line * 0.75);
    o_color = vec4(c.rgb / c.a * alpha, alpha);
  }`;

interface PartMesh {
  indices: Uint32Array;
}

/** The political map. Also owns the shared vertex memory that fronts draw from. */
export class TerritoryLayer implements Layer {
  readonly id = 'territories';
  readonly below = 'ocean-low';
  visible = true;
  ink: Rgb = [1, 1, 1];
  fill = 0.4;
  /** Less than 1 where somebody looks from so close by that its borders are only rough lines. */
  there = 1;
  active: ActiveRow[] = [];
  onChange: () => void = () => {};
  /** Lets a front repaint occupied land before borders are found. */
  overpaint: ((gl: Gl, args: CustomRenderMethodInput) => void) | null = null;

  #model: TerritoryModel;
  #colors: Rgb[];
  #epoch = -1;
  #meshes = new Map<number, PartMesh>();
  #pending: MeshBatch[] = [];
  #gl: Gl | null = null;
  #program: Program | null = null;
  #composite: Program | null = null;
  #stripes: Program | null = null;
  #dots: Program | null = null;
  #islands: { vao: WebGLVertexArrayObject; count: number } | null = null;
  #lands: Program | null = null;
  #vao: WebGLVertexArrayObject | null = null;
  #vertices: WebGLBuffer | null = null;
  #indices: WebGLBuffer | null = null;
  #capacity = 0;
  #used = 0;
  /** The land of peoples follows that of states in the list of indices. */
  #counts: [states: number, lands: number] = [0, 0];
  #order: number[] = [];
  #peopled = new Set<number>();
  #stale = true;

  #state: Uint8Array;
  #stateTexture: WebGLTexture | null = null;
  #orderTexture: WebGLTexture | null = null;
  #depths: Float32Array;
  #depth: WebGLRenderbuffer | null = null;
  /** Colour and opacity now, and where they are heading. */
  #from: Float32Array;
  #to: Float32Array;
  #live = new Set<number>();

  #states: Picture | null = null;
  #striped: Picture | null = null;

  constructor(model: TerritoryModel) {
    this.#model = model;
    this.#colors = model.entities.map((e) => rgb(e.color));
    const rows = Math.ceil(model.partCount / STATE_WIDTH);
    this.#state = new Uint8Array(STATE_WIDTH * rows * 4);
    this.#depths = new Float32Array(STATE_WIDTH * rows);
    this.#from = new Float32Array(model.partCount * 4);
    this.#to = new Float32Array(model.partCount * 4);
    model.onMesh = (batch) => {
      this.#pending.push(batch);
      this.#stale = true;
    };
  }

  attach(_map: unknown, gl: Gl): void {
    this.#gl = gl;
    this.#program = new Program(gl, VERTEX, FRAGMENT);
    this.#composite = new Program(gl, SCREEN_VERTEX, COMPOSITE);
    this.#stripes = new Program(gl, VERTEX, STRIPES);
    this.#lands = new Program(gl, SCREEN_VERTEX, LANDS);
    this.#dots = new Program(gl, DOTS, DOT);
    const islands = this.#model.islands();
    const vao = gl.createVertexArray();
    gl.bindVertexArray(vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, islands, gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 4, gl.FLOAT, false, 0, 0);
    gl.bindVertexArray(null);
    this.#islands = { vao, count: islands.length / 4 };
    this.#indices = gl.createBuffer();
    this.#stateTexture = texture(gl, gl.TEXTURE_2D, gl.NEAREST);
    gl.texImage2D(
      gl.TEXTURE_2D,
      0,
      gl.RGBA8,
      STATE_WIDTH,
      this.#state.length / STATE_WIDTH / 4,
      0,
      gl.RGBA,
      gl.UNSIGNED_BYTE,
      this.#state,
    );
    this.#orderTexture = texture(gl, gl.TEXTURE_2D, gl.NEAREST);
    this.#depth = gl.createRenderbuffer();
    this.#states = new Picture(gl, this.#depth, 1);
    this.#striped = new Picture(gl, this.#depth, 2);
    this.#reserve(600_000);
  }

  update({ now, speed, dt, still }: Frame): boolean {
    const epoch = this.#model.epoch(now);
    if (epoch !== this.#epoch) {
      this.#epoch = epoch;
      this.active = this.#model.active(now);
      this.#retarget();
      this.onChange();
    }
    // Look about three seconds ahead, so that shapes are ready before they appear.
    const ahead = Math.min(365.25 * 400, Math.max(30, speed * 3));
    this.#model.prepare(now - 1, now + ahead);

    // Fast playback needs quick changes, a slow one deserves soft ones.
    const step = still ? 1 : Math.min(1, dt / (speed > 3000 ? 0.18 : 0.5));
    let moving = false;
    for (const id of this.#live) {
      let rest = 0;
      for (let k = id * 4; k < id * 4 + 4; k++) {
        const d = (this.#to[k] ?? 0) - (this.#from[k] ?? 0);
        const next =
          Math.abs(d) < 0.004
            ? (this.#to[k] ?? 0)
            : (this.#from[k] ?? 0) + Math.sign(d) * Math.min(Math.abs(d), step * 1.05);
        this.#from[k] = next;
        this.#state[k] = Math.round(next * 255);
        rest += Math.abs((this.#to[k] ?? 0) - next);
      }
      if (rest > 0) moving = true;
      else if (this.#to[id * 4 + 3] === 0) {
        this.#live.delete(id);
        this.#stale = true;
      }
    }
    return moving || this.#pending.length > 0;
  }

  /** Vertex memory and index list of a set of parts, once all of them are loaded. */
  indicesOf(parts: Uint32Array): Uint32Array | null {
    const lists = [...parts].map((p) => this.#meshes.get(p)?.indices);
    if (lists.length === 0 || lists.some((l) => !l)) return null;
    return join(lists as Uint32Array[]);
  }
  get vertexBuffer(): WebGLBuffer | null {
    return this.#vertices;
  }

  #retarget(): void {
    const seen = new Set<number>();
    const order: number[] = [];
    for (const { entity, entityIndex, parts } of this.active) {
      const color = this.#colors[entityIndex] ?? [0.5, 0.5, 0.5];
      for (const id of parts) {
        // A part that appears fades in with its own colour, one that changes hands blends.
        if ((this.#from[id * 4 + 3] ?? 0) === 0) this.#from.set(color, id * 4);
        this.#to.set([...color, 1], id * 4);
        this.#live.add(id);
        if (entity.people) this.#peopled.add(id);
        if (seen.has(id)) order.splice(order.indexOf(id), 1);
        seen.add(id);
        order.push(id);
      }
    }
    const leaving: number[] = [];
    for (const id of this.#live) {
      if (seen.has(id)) continue;
      this.#to[id * 4 + 3] = 0;
      leaving.push(id);
    }
    // What leaves lies below what comes, so a successor covers its predecessor.
    const all = [...leaving, ...order];
    this.#order = [
      ...all.filter((id) => !this.#peopled.has(id)),
      ...all.filter((id) => this.#peopled.has(id)),
    ];
    this.#stale = true;
  }

  #upload(gl: Gl): void {
    for (const { parts } of this.#pending.splice(0)) {
      for (const { id, positions, indices } of parts) {
        const count = positions.length / 2;
        if (this.#used + count > this.#capacity) this.#reserve(this.#capacity * 2);
        const packed = new Float32Array(count * 3);
        for (let i = 0; i < count; i++) {
          packed[i * 3] = positions[i * 2] ?? 0;
          packed[i * 3 + 1] = positions[i * 2 + 1] ?? 0;
          packed[i * 3 + 2] = id;
        }
        gl.bindBuffer(gl.ARRAY_BUFFER, this.#vertices);
        gl.bufferSubData(gl.ARRAY_BUFFER, this.#used * 12, packed);
        const base = this.#used;
        this.#meshes.set(id, { indices: indices.map((i) => i + base) });
        this.#used += count;
      }
    }
    if (this.#stale) {
      const indicesOf = (peopled: boolean) =>
        this.#order.flatMap((id) =>
          this.#live.has(id) && this.#peopled.has(id) === peopled
            ? (this.#meshes.get(id)?.indices ?? [])
            : [],
        );
      const states = join(indicesOf(false));
      const lands = join(indicesOf(true));
      const list = join([states, lands]);
      gl.bindVertexArray(this.#vao);
      gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, this.#indices);
      gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, list, gl.DYNAMIC_DRAW);
      gl.bindVertexArray(null);
      this.#counts = [states.length, lands.length];
      this.#order.forEach((id, i) => {
        this.#depths[id] = 1 - (i + 1) / (this.#order.length + 2);
      });
      gl.bindTexture(gl.TEXTURE_2D, this.#orderTexture);
      gl.texImage2D(
        gl.TEXTURE_2D,
        0,
        gl.R32F,
        STATE_WIDTH,
        this.#depths.length / STATE_WIDTH,
        0,
        gl.RED,
        gl.FLOAT,
        this.#depths,
      );
      this.#stale = false;
    }
    gl.bindTexture(gl.TEXTURE_2D, this.#stateTexture);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 4);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
    gl.texSubImage2D(
      gl.TEXTURE_2D,
      0,
      0,
      0,
      STATE_WIDTH,
      this.#state.length / STATE_WIDTH / 4,
      gl.RGBA,
      gl.UNSIGNED_BYTE,
      this.#state,
    );
  }

  #reserve(capacity: number): void {
    const gl = this.#gl as Gl;
    const buffer = gl.createBuffer();
    gl.bindVertexArray(null);
    gl.bindBuffer(gl.COPY_WRITE_BUFFER, buffer);
    gl.bufferData(gl.COPY_WRITE_BUFFER, capacity * 12, gl.STATIC_DRAW);
    if (this.#vertices) {
      gl.bindBuffer(gl.COPY_READ_BUFFER, this.#vertices);
      gl.copyBufferSubData(gl.COPY_READ_BUFFER, gl.COPY_WRITE_BUFFER, 0, 0, this.#used * 12);
      gl.deleteBuffer(this.#vertices);
    }
    this.#vertices = buffer;
    this.#capacity = capacity;
    if (this.#vao) gl.deleteVertexArray(this.#vao);
    this.#vao = gl.createVertexArray();
    gl.bindVertexArray(this.#vao);
    bindPartVertices(gl, buffer);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, this.#indices);
    gl.bindVertexArray(null);
  }

  prerender(gl: Gl, args: CustomRenderMethodInput, { zoom, ratio }: Frame): void {
    if (!this.visible || !this.#program || !this.#stripes) return;
    this.#upload(gl);
    const [states, lands] = this.#counts;
    this.#states?.open();
    this.#draw(gl, args, this.#program, 0, states);
    this.#drawIslands(gl, args, zoom, ratio);
    this.overpaint?.(gl, args);
    if (lands > 0) {
      this.#striped?.open();
      this.#stripes.use(args).float('u_zoom', zoom);
      this.#draw(gl, args, this.#stripes, states, lands);
    }
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  }

  #drawIslands(gl: Gl, args: CustomRenderMethodInput, zoom: number, ratio: number): void {
    if (!this.#dots || !this.#islands) return;
    gl.enable(gl.DEPTH_TEST);
    gl.depthFunc(gl.LESS);
    this.#dots
      .use(args)
      .texture('u_state', 0, gl.TEXTURE_2D, this.#stateTexture)
      .texture('u_order', 1, gl.TEXTURE_2D, this.#orderTexture)
      .float('u_world', 512 * 2 ** zoom * ratio)
      .float('u_least', dotSize(zoom) * ratio);
    gl.bindVertexArray(this.#islands.vao);
    gl.drawArrays(gl.POINTS, 0, this.#islands.count);
    gl.bindVertexArray(null);
    flat(gl);
  }

  #draw(gl: Gl, args: CustomRenderMethodInput, program: Program, first: number, n: number): void {
    if (n === 0) return;
    gl.enable(gl.DEPTH_TEST);
    gl.depthFunc(gl.LESS);
    gl.depthRange(0, 1);
    program
      .use(args)
      .texture('u_state', 0, gl.TEXTURE_2D, this.#stateTexture)
      .texture('u_order', 1, gl.TEXTURE_2D, this.#orderTexture);
    gl.bindVertexArray(this.#vao);
    gl.drawElements(gl.TRIANGLES, n, gl.UNSIGNED_INT, first * 4);
    gl.bindVertexArray(null);
    flat(gl);
  }

  render(gl: Gl, _args: CustomRenderMethodInput, { ratio }: Frame): void {
    const { width, height, colors } = this.#states ?? {};
    if (!this.visible || !this.#composite || !this.#lands || !width || !height) return;
    if (this.there <= 0) return;
    flat(gl);
    this.#composite
      .use()
      .texture('u_picture', 0, gl.TEXTURE_2D, colors?.[0] ?? null)
      .float('u_pixel', ratio / width, ratio / height)
      .float('u_ink', ...this.ink)
      .float('u_fill', this.fill)
      .float('u_there', this.there);
    gl.bindVertexArray(null);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    if (this.#counts[1] === 0) return;
    this.#lands
      .use()
      .texture('u_picture', 0, gl.TEXTURE_2D, this.#striped?.colors[0] ?? null)
      .texture('u_stripes', 1, gl.TEXTURE_2D, this.#striped?.colors[1] ?? null)
      .float('u_pixel', ratio / width, ratio / height);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }
}

/** Pixels across. The whole globe has room for smaller ones only. */
const dotSize = (zoom: number) => Math.max(2.4, Math.min(5.5, 1.2 + zoom));

/** Something to draw on that is as large as the screen. Takes no memory before it is needed. */
class Picture {
  readonly colors: WebGLTexture[];
  width = 0;
  height = 0;
  #gl: Gl;
  #depth: WebGLRenderbuffer | null;
  #target: WebGLFramebuffer | null;

  constructor(gl: Gl, depth: WebGLRenderbuffer | null, colors: number) {
    this.#gl = gl;
    this.#depth = depth;
    this.#target = gl.createFramebuffer();
    this.colors = Array.from({ length: colors }, () => texture(gl, gl.TEXTURE_2D, gl.LINEAR));
  }

  /** From here on everything is drawn on this picture. It starts empty. */
  open(): void {
    const gl = this.#gl;
    const [w, h] = [gl.drawingBufferWidth, gl.drawingBufferHeight];
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.#target);
    if (this.width !== w || this.height !== h) {
      [this.width, this.height] = [w, h];
      const places = this.colors.map((color, i) => {
        const place = gl.COLOR_ATTACHMENT0 + i;
        gl.bindTexture(gl.TEXTURE_2D, color);
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
        gl.framebufferTexture2D(gl.FRAMEBUFFER, place, gl.TEXTURE_2D, color, 0);
        return place;
      });
      gl.drawBuffers(places);
      gl.bindRenderbuffer(gl.RENDERBUFFER, this.#depth);
      gl.renderbufferStorage(gl.RENDERBUFFER, gl.DEPTH_COMPONENT24, w, h);
      gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, this.#depth);
    }
    gl.viewport(0, 0, w, h);
    flat(gl);
    gl.disable(gl.SCISSOR_TEST);
    gl.clearColor(0, 0, 0, 0);
    gl.clearDepth(1);
    gl.depthMask(true);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
  }
}

/** Layout shared by everything that draws parts: x, y, part id. */
export function bindPartVertices(gl: Gl, buffer: WebGLBuffer | null): void {
  gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
  gl.enableVertexAttribArray(0);
  gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 12, 0);
  gl.enableVertexAttribArray(1);
  gl.vertexAttribPointer(1, 1, gl.FLOAT, false, 12, 8);
}

function join(lists: Uint32Array[]): Uint32Array {
  const out = new Uint32Array(lists.reduce((n, l) => n + l.length, 0));
  let at = 0;
  for (const list of lists) {
    out.set(list, at);
    at += list.length;
  }
  return out;
}
