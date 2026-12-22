import type { Pack, WeatherMeta } from '@atlas/format';
import type { CustomRenderMethodInput, Map as MapLibre } from 'maplibre-gl';
import { flat, fromMercator, Program, texture, toMercator } from '../gl.ts';
import type { Frame, Layer } from '../layer.ts';

type Gl = WebGL2RenderingContext;
const COLUMNS = 96;
const ROWS = 72;
const PARTICLES = 2600;
const TRAIL = 9;

const GRID_VERTEX = `
  out vec2 v_mercator;
  void main() {
    int cell = gl_VertexID / 6;
    int k = gl_VertexID % 6;
    ivec2 corner = ivec2(k == 1 || k == 2 || k == 4 ? 1 : 0, k == 2 || k == 4 || k == 5 ? 1 : 0);
    v_mercator = vec2(ivec2(cell % ${COLUMNS}, cell / ${COLUMNS}) + corner) / vec2(${COLUMNS}.0, ${ROWS}.0);
    gl_Position = projectTile(v_mercator);
  }`;

const CLOUD_FRAGMENT = `
  in vec2 v_mercator;
  out vec4 o_color;
  uniform sampler3D u_cloud;
  uniform sampler3D u_rain;
  uniform float u_day;
  uniform float u_alpha;
  uniform float u_drift;
  uniform float u_detail;
  float hash(vec3 p) { p = fract(p * vec3(0.1031, 0.1030, 0.0973)); p += dot(p, p.yxz + 33.33); return fract((p.x + p.y) * p.z); }
  float noise(vec3 p) {
    vec3 i = floor(p), f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    return mix(mix(mix(hash(i), hash(i + vec3(1,0,0)), f.x), mix(hash(i + vec3(0,1,0)), hash(i + vec3(1,1,0)), f.x), f.y),
               mix(mix(hash(i + vec3(0,0,1)), hash(i + vec3(1,0,1)), f.x), mix(hash(i + vec3(0,1,1)), hash(i + vec3(1,1,1)), f.x), f.y), f.z);
  }
  void main() {
    float lat = atan(sinh(3.14159265 * (1.0 - 2.0 * v_mercator.y)));
    float lon = v_mercator.x * 6.2831853;
    vec3 where = vec3(v_mercator.x, 0.5 - lat / 3.14159265, u_day);
    float cover = texture(u_cloud, where).r;
    float rain = texture(u_rain, where).r;
    // The measured cover decides where clouds are; noise on the sphere only gives them texture.
    vec3 p = vec3(cos(lat) * cos(lon), sin(lat), cos(lat) * sin(lon)) * 9.0;
    float n = 0.0, weight = 0.5;
    for (int i = 0; i < 5; i++) {
      n += noise(p + vec3(u_drift, 0.0, u_drift * 0.6)) * weight;
      p = p * 2.13 + 7.1;
      weight *= 0.52;
    }
    float density = smoothstep(0.42, 1.02, cover * 0.86 + (n - 0.46) * mix(0.9, 1.25, u_detail));
    float shade = smoothstep(0.25, 0.75, n);
    vec3 color = mix(vec3(0.60, 0.66, 0.74), vec3(0.97, 0.97, 0.95), shade);
    color = mix(color, vec3(0.42, 0.52, 0.66), smoothstep(0.22, 0.6, rain) * 0.75);
    float alpha = density * u_alpha * (0.75 + 0.25 * smoothstep(0.2, 0.6, rain)) * (1.0 - smoothstep(1.30, 1.45, abs(lat)));
    o_color = vec4(color * alpha, alpha);
  }`;

const WIND_VERTEX = `
  layout(location = 0) in vec4 a_ends;
  layout(location = 1) in vec2 a_look;   // opacity, speed
  uniform vec2 u_viewport;
  uniform float u_ratio;
  out float v_side;
  flat out vec2 v_look;
  void main() {
    vec4 a = projectTile(a_ends.xy), b = projectTile(a_ends.zw);
    vec2 direction = (b.xy / b.w - a.xy / a.w) * u_viewport;
    direction = length(direction) > 1e-4 ? normalize(direction) : vec2(1.0, 0.0);
    float side = float(gl_VertexID & 1) * 2.0 - 1.0;
    vec4 p = (gl_VertexID >> 1) == 0 ? a : b;
    p.xy += vec2(-direction.y, direction.x) * side * u_ratio * 0.95 / u_viewport * 2.0 * p.w;
    v_side = side;
    v_look = a_look;
    gl_Position = p;
  }`;
const WIND_FRAGMENT = `
  in float v_side;
  flat in vec2 v_look;
  out vec4 o_color;
  void main() {
    float alpha = (1.0 - abs(v_side) * 0.6) * v_look.x;
    vec3 color = mix(vec3(0.62, 0.80, 0.92), vec3(1.0, 0.98, 0.9), clamp(v_look.y / 16.0, 0.0, 1.0));
    o_color = vec4(color * alpha, alpha);
  }`;

/** The weather of the day: real cloud cover, rain and wind from a historical reanalysis. */
export class WeatherLayer implements Layer {
  readonly id = 'weather';
  readonly below = 'label-sea';
  visible = false;
  #map: MapLibre | null = null;
  #meta: WeatherMeta | null = null;
  #pack: Pack<WeatherMeta> | null = null;
  #clouds: Program | null = null;
  #wind: Program | null = null;
  #cloudTexture: WebGLTexture | null = null;
  #rainTexture: WebGLTexture | null = null;
  #empty: WebGLVertexArrayObject | null = null;
  #vao: WebGLVertexArrayObject | null = null;
  #buffer: WebGLBuffer | null = null;
  #trails = new Float32Array(PARTICLES * TRAIL * 2);
  #ages = new Float32Array(PARTICLES);
  #speeds = new Float32Array(PARTICLES);
  #vertices = new Float32Array(PARTICLES * (TRAIL - 1) * 6);
  #strength = 0;

  covers(now: number): boolean {
    return (
      this.#meta !== null && now >= this.#meta.start && now < this.#meta.start + this.#meta.days
    );
  }
  get range(): { start: number; end: number } | null {
    return this.#meta ? { start: this.#meta.start, end: this.#meta.start + this.#meta.days } : null;
  }

  setWeather(pack: Pack<WeatherMeta>): void {
    this.#pack = pack;
    this.#meta = pack.meta;
  }

  attach(map: MapLibre, gl: Gl): void {
    this.#map = map;
    this.#clouds = new Program(gl, GRID_VERTEX, CLOUD_FRAGMENT);
    this.#wind = new Program(gl, WIND_VERTEX, WIND_FRAGMENT);
    this.#empty = gl.createVertexArray();
    this.#vao = gl.createVertexArray();
    this.#buffer = gl.createBuffer();
    gl.bindVertexArray(this.#vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.#buffer);
    gl.bufferData(gl.ARRAY_BUFFER, this.#vertices.byteLength, gl.DYNAMIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 4, gl.FLOAT, false, 24, 0);
    gl.vertexAttribDivisor(0, 1);
    gl.enableVertexAttribArray(1);
    gl.vertexAttribPointer(1, 2, gl.FLOAT, false, 24, 16);
    gl.vertexAttribDivisor(1, 1);
    gl.bindVertexArray(null);
  }

  update({ now, dt, still }: Frame): boolean {
    const target = this.visible && this.covers(now) ? 1 : 0;
    this.#strength +=
      Math.sign(target - this.#strength) *
      Math.min(Math.abs(target - this.#strength), still ? 1 : dt * 1.4);
    if (this.#strength > 0 && !still) this.#advect(now, Math.min(dt, 0.05));
    return this.#strength > 0;
  }

  /** Moves the particles with the wind of the day, faster than life so that it can be seen. */
  #advect(now: number, dt: number): void {
    const { start = 0, days = 1, windScale = 1 } = this.#meta ?? {};
    const map = this.#map;
    if (!this.#pack || !map) return;
    const u = this.#pack.block<Int8Array>('u');
    const v = this.#pack.block<Int8Array>('v');
    const time = Math.max(0, Math.min(days - 1.001, now - start - 0.5));
    const day = Math.floor(time);
    const blend = time - day;
    const zoom = map.getZoom();
    const scale = (0.0022 / 2 ** Math.max(0, zoom * 0.86)) * dt;
    const bounds = map.getBounds();
    const wide = zoom < 2.6;
    const [west, north] = wide
      ? [0, 0.12]
      : toMercator(bounds.getWest(), Math.min(80, bounds.getNorth()));
    const [east, south] = wide
      ? [1, 0.8]
      : toMercator(bounds.getEast(), Math.max(-75, bounds.getSouth()));

    const sample = (field: Int8Array, x: number, y: number) => {
      const [lon, lat] = fromMercator(x, y);
      const gx = ((((lon + 180) / 2) % 180) + 180) % 180;
      const gy = Math.max(0, Math.min(89.999, (90 - lat) / 2));
      const [x0, y0] = [Math.floor(gx), Math.floor(gy)];
      const [fx, fy] = [gx - x0, gy - y0];
      const at = (d: number, dx: number, dy: number) =>
        field[(d * 91 + y0 + dy) * 180 + ((x0 + dx) % 180)] ?? 0;
      const plane = (d: number) =>
        (at(d, 0, 0) * (1 - fx) + at(d, 1, 0) * fx) * (1 - fy) +
        (at(d, 0, 1) * (1 - fx) + at(d, 1, 1) * fx) * fy;
      return (plane(day) * (1 - blend) + plane(day + 1) * blend) * windScale;
    };

    let o = 0;
    for (let i = 0; i < PARTICLES; i++) {
      const base = i * TRAIL * 2;
      let age = (this.#ages[i] ?? 0) - dt;
      if (age <= 0) {
        age = 1.4 + Math.random() * 2.6;
        const x = west + Math.random() * (east - west);
        const y = north + Math.random() * (south - north);
        for (let k = 0; k < TRAIL; k++) this.#trails.set([x, y], base + k * 2);
      }
      this.#ages[i] = age;
      this.#trails.copyWithin(base + 2, base, base + (TRAIL - 1) * 2);
      const [x = 0, y = 0] = [this.#trails[base], this.#trails[base + 1]];
      const [east1, north1] = [sample(u, x, y), sample(v, x, y)];
      // Mercator stretches towards the poles; the particle has to speed up with it.
      const stretch = Math.cosh(Math.PI * (1 - 2 * y));
      this.#trails[base] = x + east1 * scale * stretch;
      this.#trails[base + 1] = y - north1 * scale * stretch;
      this.#speeds[i] = Math.hypot(east1, north1);
      const life = Math.min(1, age * 1.6) * this.#strength;
      for (let k = 0; k < TRAIL - 1; k++) {
        this.#vertices[o++] = this.#trails[base + k * 2 + 2] ?? 0;
        this.#vertices[o++] = this.#trails[base + k * 2 + 3] ?? 0;
        this.#vertices[o++] = this.#trails[base + k * 2] ?? 0;
        this.#vertices[o++] = this.#trails[base + k * 2 + 1] ?? 0;
        this.#vertices[o++] =
          life * (1 - k / (TRAIL - 1)) * Math.min(0.85, 0.2 + (this.#speeds[i] ?? 0) * 0.05);
        this.#vertices[o++] = this.#speeds[i] ?? 0;
      }
    }
  }

  render(gl: Gl, args: CustomRenderMethodInput, { now, zoom, wall, ratio, still }: Frame): void {
    if (this.#strength <= 0 || !this.#pack || !this.#meta || !this.#clouds || !this.#wind) return;
    const { start, days } = this.#meta;
    if (!this.#cloudTexture) {
      this.#cloudTexture = volume(gl, this.#pack.block('cloud'), 360, 181, days);
      this.#rainTexture = volume(gl, this.#pack.block('rain'), 180, 91, days);
    }
    flat(gl);
    // Up close the clouds thin out, so that they never hide the events below.
    const alpha = this.#strength * (0.62 - 0.44 * Math.max(0, Math.min(1, (zoom - 2.5) / 3.5)));
    this.#clouds
      .use(args)
      .texture('u_cloud', 0, gl.TEXTURE_3D, this.#cloudTexture)
      .texture('u_rain', 1, gl.TEXTURE_3D, this.#rainTexture)
      .float('u_day', (now - start) / days)
      .float('u_alpha', alpha)
      .float('u_drift', still ? 0 : wall * 0.012)
      .float('u_detail', Math.max(0, Math.min(1, zoom / 6)));
    gl.bindVertexArray(this.#empty);
    gl.drawArrays(gl.TRIANGLES, 0, COLUMNS * ROWS * 6);

    if (!still) {
      gl.bindBuffer(gl.ARRAY_BUFFER, this.#buffer);
      gl.bufferSubData(gl.ARRAY_BUFFER, 0, this.#vertices);
      this.#wind
        .use(args)
        .float('u_viewport', gl.drawingBufferWidth, gl.drawingBufferHeight)
        .float('u_ratio', ratio);
      gl.bindVertexArray(this.#vao);
      gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, PARTICLES * (TRAIL - 1));
    }
    gl.bindVertexArray(null);
    gl.activeTexture(gl.TEXTURE0);
  }
}

function volume(
  gl: Gl,
  data: Uint8Array,
  width: number,
  height: number,
  depth: number,
): WebGLTexture {
  const t = texture(gl, gl.TEXTURE_3D, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_3D, gl.TEXTURE_WRAP_S, gl.REPEAT);
  gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
  gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
  gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
  gl.texImage3D(gl.TEXTURE_3D, 0, gl.R8, width, height, depth, 0, gl.RED, gl.UNSIGNED_BYTE, data);
  gl.pixelStorei(gl.UNPACK_ALIGNMENT, 4);
  return t;
}
