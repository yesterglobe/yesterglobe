import type { VoyageFile } from '@atlas/format';
import type { Camera } from '../camera.ts';
import { Program } from '../gl.ts';
import { type Axes, dot, inward, len, sub, unit, type Vec } from '../vector.ts';

type Gl = WebGL2RenderingContext;

/** Pictures of the landing site, each about four times as close as the one before. */
const NEAR = 7;

const VERTEX = `
  uniform vec4 u_box;
  out vec2 v_at;
  void main() {
    v_at = mix(u_box.xy, u_box.zw, vec2(gl_VertexID & 1, gl_VertexID >> 1));
    gl_Position = vec4(v_at, 0.0, 1.0);
  }`;

/**
 * Every pixel follows its own ray until it meets the ball. So there is no mesh with corners, and
 * the same few lines draw the Moon as a dot and the ground a few metres below the eye.
 */
const FRAGMENT = `
  in vec2 v_at;
  out vec4 o_color;
  uniform vec2 u_tan;
  uniform vec2 u_shift;
  uniform mat3 u_camera;      // right, up, ahead
  uniform vec3 u_up;          // from the middle of the ball to the eye
  uniform float u_height;     // of the eye above the ground
  uniform float u_radius;
  uniform mat3 u_body;        // from the world into the axes of the ball
  uniform vec3 u_sun;
  uniform float u_pixel;      // the angle of one pixel
  uniform float u_fade;
  uniform int u_moon;
  uniform sampler2D u_color;
  uniform sampler2D u_relief;
  uniform sampler2DArray u_site;
  uniform float u_halves[${NEAR}];
  uniform vec3 u_east;
  uniform vec3 u_north;
  uniform vec3 u_from;        // from the landing site to the eye
  uniform float u_grain;
  uniform float u_gain;        // eyes get used to the dark plain
  uniform sampler2D u_soil;
  uniform vec2 u_below;       // the point below the engine, in metres east and north
  uniform float u_dust;
  uniform sampler2D u_coast;
  uniform mat3 u_shore;       // up, east and north at the launch site, as rows
  uniform float u_shore_half;
  uniform float u_time;
  const float PI = 3.14159265;

  float hash(vec2 p) {
    p = fract(p * vec2(0.1031, 0.1030));
    p += dot(p, p.yx + 33.33);
    return fract((p.x + p.y) * p.x * 7.13);
  }
  float noise(vec2 p) {
    vec2 i = floor(p), f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y);
  }
  /**
   * Slopes of the drawn ground, at m kilometres from the site. Every hollow in it is smaller than
   * what the photograph of this place could show, texel being the size of one of its points.
   */
  vec2 soil(vec2 m, float pixel, float texel) {
    vec2 slope = vec2(0.0);
    float size = 16.0;
    mat2 turn = mat2(1.0);
    for (int i = 0; i < 10; i++) {
      float lod = log2(max(1.0, pixel * 512.0 / size));
      float much = 1.0 - smoothstep(9.0, 24.0, size / texel);
      if (lod < 8.0 && much > 0.0)
        slope += much * (textureLod(u_soil, turn * m / size + float(i) * 0.37, lod).rg * 2.0 - 1.0) * turn;
      size *= 0.29;
      turn = mat2(0.8, 0.6, -0.6, 0.8) * turn;
    }
    return slope;
  }

  void main() {
    vec3 ray = normalize(u_camera * vec3((v_at - u_shift) * u_tan, 1.0));
    float down = dot(u_up, ray);
    float off = (u_radius + u_height) * length(cross(u_up, ray));
    float along = (u_radius + u_height) * down;
    // Far away the first form is exact, close to the ground the second.
    float disc = u_height > u_radius ? (u_radius - off) * (u_radius + off) : along * along - u_height * (2.0 * u_radius + u_height);
    float edge = clamp(disc / max(fwidth(disc), 1e-9) + 0.5, 0.0, 1.0);
    if (down >= 0.0) edge = 0.0;
    vec4 around = vec4(0.0);
    if (u_moon == 0) {
      // The closest that the ray comes to the ground, or the eye itself when it looks up.
      float h = max(0.0, down < 0.0 ? off - u_radius : u_height) / u_radius;
      vec3 rim = normalize(u_up * (u_radius + u_height) + ray * max(0.0, -along));
      float day = smoothstep(-0.35, 0.35, dot(rim, u_sun));
      float glow = exp(-h * 90.0) * 0.8 + exp(-h * 14.0) * 0.16;
      around = vec4(vec3(0.36, 0.62, 1.0) * glow * day, glow * day * 0.5);
      // Whoever is still inside of the air sees it blue, and paler towards the horizon.
      float air = exp(-u_height / 11.0) * smoothstep(-0.2, 0.2, dot(u_up, u_sun));
      vec3 blue = mix(vec3(0.62, 0.76, 0.92), vec3(0.16, 0.36, 0.74), smoothstep(0.0, 0.5, abs(down)));
      around = mix(around, vec4(blue, 1.0), air);
    }
    if (edge <= 0.0) { o_color = around * u_fade; return; }

    float t = u_height * (2.0 * u_radius + u_height) / (-along + sqrt(max(disc, 0.0)));
    if (u_height > u_radius) t = -along - sqrt(max(disc, 0.0));
    vec3 normal = normalize(u_up * (u_radius + u_height) + ray * t);
    vec3 p = u_body * normal;
    vec2 place = vec2(atan(p.y, p.x), asin(clamp(p.z, -1.0, 1.0)));
    float facing = max(0.03, -dot(normal, ray));
    float pixel = t * u_pixel;                                   // kilometres
    float level = log2(max(1.0, pixel / facing * 0.6 / (PI * u_radius / float(textureSize(u_color, 0).y))));
    float light = dot(normal, u_sun);
    vec3 color;
    if (u_moon == 0) {
      // Maps count the latitude from the plumb line, and the Earth is not quite a ball.
      float lat = atan(tan(place.y) * 1.00674);
      color = textureLod(u_color, vec2(place.x / (2.0 * PI) + 0.5, 0.5 - lat / PI), level).rgb;
      // The photograph knows no beach. Around the launch site the coast comes from a map.
      vec3 shore = p * u_shore;
      vec2 q = shore.yz * u_radius / max(u_shore_half, 1.0);
      if (u_shore_half > 0.0 && shore.x > 0.5 && max(abs(q.x), abs(q.y)) < 1.0) {
        float v = textureLod(u_coast, vec2(q.x * 0.5 + 0.5, 0.5 - q.y * 0.5), log2(max(1.0, pixel * 512.0 / u_shore_half))).r * 2.0 - 1.0;
        float far = sign(v) * v * v * 40.0;                      // kilometres, on land above zero
        float soft = max(pixel / facing, 0.03);
        vec3 land = mix(vec3(0.27, 0.31, 0.17), color, smoothstep(3.0, 18.0, far));
        vec3 sea = mix(vec3(0.03, 0.09, 0.22), color, smoothstep(5.0, 30.0, -far));
        float inside = 1.0 - smoothstep(0.8, 0.98, max(abs(q.x), abs(q.y)));
        color = mix(color, mix(sea, land, smoothstep(-soft, soft, far)), inside);
      }
      float day = smoothstep(-0.08, 0.30, light);
      float rim = pow(1.0 - facing, 3.0);
      vec3 lit = pow(color, vec3(0.92)) * 1.25 * (0.25 + 0.75 * max(light, 0.0)) + vec3(0.25, 0.45, 0.8) * rim * 0.75;
      // Down in the air the sky lights the ground before the sun does.
      float dawn = 0.45 * smoothstep(-0.2, 0.05, light) * exp(-u_height / 40.0);
      color = mix(color * (vec3(0.03, 0.045, 0.08) + dawn) + vec3(0.10, 0.17, 0.32) * (rim * 0.15 + dawn * 0.6), lit, day);
      // Air between the eye and the ground makes far things pale.
      float haze = 1.0 - exp(-t * exp(-u_height / 11.0) / 60.0);
      color = mix(color, vec3(0.62, 0.76, 0.92) * smoothstep(-0.2, 0.2, light), haze * 0.95);
    } else {
      vec2 uv = vec2(place.x / (2.0 * PI) + 0.5, 0.5 - place.y / PI);
      color = textureLod(u_color, uv, level).rgb;
      vec3 east = normalize(vec3(-p.y, p.x, 0.0));
      vec3 north = cross(p, east);
      float detail = log2(max(1.0, pixel / facing * 0.6 / (PI * u_radius / 1280.0)));
      vec2 s = vec2(textureLod(u_relief, vec2(uv.x, uv.y * 0.5), detail).r, textureLod(u_relief, vec2(uv.x, 0.5 + uv.y * 0.5), detail).r) * 2.0 - 1.0;
      vec2 slope = sign(s) * s * s;
      vec3 sun = u_body * u_sun;

      // Closer pictures around the landing site take over one after the other.
      vec3 here = u_from + ray * t;
      vec2 site = vec2(dot(here, u_east), dot(here, u_north));
      float grey = dot(color, vec3(0.299, 0.587, 0.114));
      vec3 tone = mix(vec3(1.0), color / max(grey, 0.02), 0.6 - 0.35 * u_grain);
      float close = 0.0;
      float texel = 2.7;
      bool front = dot(p, u_body * cross(u_east, u_north)) > 0.5;
      if (front) for (int i = 0; i < ${NEAR}; i++) {
        float half_ = u_halves[i];
        vec2 q = site / half_;
        float inside = 1.0 - smoothstep(0.72, 0.98, max(abs(q.x), abs(q.y)));
        if (inside <= 0.0) break;
        float lod = log2(max(1.0, pixel / sqrt(facing) * 512.0 / half_));
        inside *= 1.0 - smoothstep(2.5, 4.5, lod);
        float g = textureLod(u_site, vec3(q.x * 0.5 + 0.5, 0.5 - q.y * 0.5, float(i)), lod).r;
        grey = mix(grey, g, inside);
        texel = mix(texel, half_ / 512.0, inside);
        close = i == 0 ? inside : max(close, inside);
      }
      color = tone * grey;
      // The pictures from close by have their own shadows in them.
      vec3 n = normalize(p - (east * slope.x + north * slope.y) * mix(1.0, 0.12, close));
      if (u_grain > 0.0 && front) {
        vec2 m = site * 1000.0;
        vec2 bump = soil(site, pixel / sqrt(facing), texel) * 0.62;
        n = normalize(n - (east * bump.x + north * bump.y) * u_grain);
        // Dust that the engine blows away flies outward in flat streaks.
        if (u_dust > 0.0) {
          vec2 d = m - u_below;
          float r = length(d);
          float a = atan(d.y, d.x);
          float streak = noise(vec2(a * 9.0, r * 0.16 - u_time * 2.6)) * noise(vec2(a * 23.0, r * 0.3 - u_time * 4.0));
          float veil = u_dust * smoothstep(1.5, 5.0, r) * exp(-r * 0.045) * (0.35 + 1.6 * streak);
          color = mix(color, vec3(0.50, 0.48, 0.45), clamp(veil, 0.0, 0.9));
          n = normalize(mix(n, normalize(p + sun * 0.35), clamp(veil * 1.3, 0.0, 0.95)));
        }
      }
      float mu0 = max(0.0, dot(n, sun));
      float flat_ = smoothstep(-0.02, 0.05, dot(p, sun));
      // The Moon reflects towards the light, so its edge is as bright as its middle.
      float lit = u_gain * mu0 / (mu0 + max(facing, 0.12)) * flat_;
      color = pow(color, vec3(1.12)) * (lit * vec3(1.0, 0.985, 0.955) + 0.012);
    }
    float a = max(edge, around.a);
    o_color = vec4(color * edge + around.rgb * (1.0 - edge), mix(around.a, 1.0, edge)) * u_fade;
  }`;

/** Dust that an engine blows away: how much, and where from in metres. */
export interface Dust {
  much: number;
  east: number;
  north: number;
}

export interface Body {
  what: 'earth' | 'moon';
  center: Vec;
  radius: number;
  /** In the axes of the picture’s world. */
  axes: Axes;
}

/** Draws the Earth and the Moon, from a dot at the edge of the picture down to the ground. */
export class Globes {
  readonly #gl: Gl;
  readonly #program: Program;
  readonly #textures: Record<'earth' | 'moon' | 'relief' | 'coast', WebGLTexture>;
  readonly #site: WebGLTexture;
  readonly #soil: WebGLTexture;
  readonly #halves = new Float32Array(NEAR).fill(1e-9);
  readonly #file: VoyageFile;

  constructor(gl: Gl, file: VoyageFile) {
    this.#gl = gl;
    this.#file = file;
    this.#program = new Program(gl, VERTEX, FRAGMENT);
    const one = () => {
      const texture = gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D, texture);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, GREY);
      return texture;
    };
    this.#textures = { earth: one(), moon: one(), relief: one(), coast: one() };
    this.#soil = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, this.#soil);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RG8, SOIL, SOIL, 0, gl.RG, gl.UNSIGNED_BYTE, soil());
    gl.generateMipmap(gl.TEXTURE_2D);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    this.#site = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D_ARRAY, this.#site);
    gl.texStorage3D(gl.TEXTURE_2D_ARRAY, 11, gl.R8, 1024, 1024, NEAR);
    gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D_ARRAY, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  }

  /** Loads the pictures of one body. The voyage begins with the Earth and has days for the rest. */
  async load(what: 'earth' | 'moon'): Promise<void> {
    const { pictures } = this.#file;
    const gl = this.#gl;
    const fill = async (texture: WebGLTexture, url: string, format: number, kind: number) => {
      const image = await picture(url);
      gl.bindTexture(gl.TEXTURE_2D, texture);
      gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
      gl.texImage2D(gl.TEXTURE_2D, 0, format, kind, gl.UNSIGNED_BYTE, image);
      gl.generateMipmap(gl.TEXTURE_2D);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      const sharp = gl.getExtension('EXT_texture_filter_anisotropic');
      if (sharp) gl.texParameterf(gl.TEXTURE_2D, sharp.TEXTURE_MAX_ANISOTROPY_EXT, 4);
      image.close();
    };
    if (what === 'earth') {
      const { coast } = pictures;
      await Promise.all([
        fill(this.#textures.earth, pictures.earth, gl.RGB8, gl.RGB),
        coast && fill(this.#textures.coast, coast.url, gl.R8, gl.RED),
      ]);
      return;
    }
    const site = pictures.site.slice(0, NEAR).map(async ({ url, half }, i) => {
      const image = await picture(url);
      gl.bindTexture(gl.TEXTURE_2D_ARRAY, this.#site);
      gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
      gl.texSubImage3D(
        gl.TEXTURE_2D_ARRAY,
        0,
        0,
        0,
        i,
        1024,
        1024,
        1,
        gl.RED,
        gl.UNSIGNED_BYTE,
        image,
      );
      image.close();
      return half;
    });
    await Promise.all([
      fill(this.#textures.moon, pictures.moon, gl.RGB8, gl.RGB),
      fill(this.#textures.relief, pictures.relief, gl.R8, gl.RED),
      Promise.all(site).then((halves) => {
        gl.bindTexture(gl.TEXTURE_2D_ARRAY, this.#site);
        gl.generateMipmap(gl.TEXTURE_2D_ARRAY);
        this.#halves.set(halves);
      }),
    ]);
  }

  draw(body: Body, camera: Camera, sun: Vec, dust: Dust, wall: number, fade: number): void {
    const gl = this.#gl;
    const moon = body.what === 'moon';
    const from = sub(camera.eye, body.center);
    const distance = len(from);
    const box = this.#box(body, camera, distance, moon ? 1.02 : 1.5);
    if (!box) return;
    const height = distance - body.radius;
    // From 20 kilometres down to one: outside the Moon is bright, on the plain it is dark grey.
    const gain = 1.5 + 1.7 * Math.max(0, Math.min(1, Math.log(20 / height) / Math.log(20)));
    const program = this.#program.use();
    const { drawingBufferHeight: rows } = gl;
    const [right, up, ahead] = camera.axes;
    const { p, east, north } = this.#file.site;
    const turned = (v: number[]) =>
      [0, 1, 2].map((k) =>
        dot([body.axes[0][k], body.axes[1][k], body.axes[2][k]] as Vec, v as Vec),
      );
    program
      .float('u_box', ...box)
      .float('u_tan', ...camera.tan)
      .float('u_shift', ...camera.shift)
      .float('u_up', ...unit(from))
      .float('u_height', distance - body.radius)
      .float('u_radius', body.radius)
      .float('u_sun', ...sun)
      .float('u_pixel', (2 * camera.tan[1]) / rows)
      .float('u_fade', fade)
      .int('u_moon', moon ? 1 : 0)
      .texture('u_color', 0, gl.TEXTURE_2D, this.#textures[body.what])
      .texture('u_relief', 1, gl.TEXTURE_2D, this.#textures.relief)
      .texture('u_site', 2, gl.TEXTURE_2D_ARRAY, this.#site)
      .float('u_east', ...turned(east))
      .float('u_north', ...turned(north))
      .float('u_from', ...sub(from, turned(p) as Vec))
      .float('u_grain', moon ? Math.max(0, Math.min(1, 3 - (distance - body.radius) / 30)) : 0)
      .float('u_gain', gain)
      .texture('u_soil', 3, gl.TEXTURE_2D, this.#soil)
      .float('u_below', dust.east, dust.north)
      .float('u_dust', dust.much)
      .float('u_time', wall % 1000);
    const { coast } = this.#file.pictures;
    program
      .texture('u_coast', 4, gl.TEXTURE_2D, this.#textures.coast)
      .float('u_shore_half', coast?.half ?? 0);
    if (coast) gl.uniformMatrix3fv(program.at('u_shore'), false, coast.axes.flat());
    gl.uniform1fv(program.at('u_halves'), this.#halves);
    gl.uniformMatrix3fv(program.at('u_camera'), false, [...right, ...up, ...ahead]);
    const columns = [0, 1, 2].flatMap((k) => body.axes.map((axis) => axis[k] ?? 0));
    gl.uniformMatrix3fv(program.at('u_body'), false, columns);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
  }

  /** The part of the picture that the ball and its glow can cover. */
  #box({ center, radius }: Body, camera: Camera, distance: number, air: number) {
    const size = (radius * air) / distance;
    if (size > 0.5) return [-1, -1, 1, 1] as const;
    const [x, y, z] = inward(camera.axes, sub(center, camera.eye));
    if (z <= 0) return null;
    const [cx, cy] = [
      x / z / camera.tan[0] + camera.shift[0],
      y / z / camera.tan[1] + camera.shift[1],
    ];
    // A ball at the edge of the picture looks longer than in its middle.
    const wide = (size / (1 - size)) * (1 + (x * x + y * y) / (z * z));
    const [w, h] = [wide / camera.tan[0] + 0.004, wide / camera.tan[1] + 0.004];
    const [left, low, right, high] = [cx - w, cy - h, cx + w, cy + h];
    if (left > 1 || low > 1 || right < -1 || high < -1) return null;
    return [Math.max(-1, left), Math.max(-1, low), Math.min(1, right), Math.min(1, high)] as const;
  }
}

const SOIL = 512;
/**
 * Slopes of a square of ground full of hollows, a few large and many small ones as everywhere on
 * the Moon. The square continues itself. No photograph shows the ground this close, so it is drawn.
 */
function soil(): Uint8Array {
  let seed = 11;
  const chance = () => {
    seed = (seed * 16807) % 2147483647;
    return seed / 2147483647;
  };
  const high = new Float32Array(SOIL * SOIL);
  const at = (x: number, y: number) => ((y + SOIL) % SOIL) * SOIL + ((x + SOIL) % SOIL);
  for (let i = 0; i < 900; i++) {
    const size = Math.min(44, 2.6 / Math.sqrt(chance() + 0.002));
    const [cx, cy, deep] = [chance() * SOIL, chance() * SOIL, 0.35 + 0.65 * chance()];
    const reach = Math.ceil(size * 1.7);
    for (let y = -reach; y <= reach; y++)
      for (let x = -reach; x <= reach; x++) {
        const [px, py] = [Math.round(cx) + x, Math.round(cy) + y];
        const d = Math.hypot(px - cx, py - cy) / size;
        const bowl = d < 1 ? -((1 - d * d) ** 1.5) * 0.24 : 0;
        const rim = Math.exp(-(((d - 1.02) / 0.24) ** 2)) * 0.045;
        const k = at(px, py);
        high[k] = (high[k] ?? 0) + (bowl + rim) * size * deep;
      }
  }
  const out = new Uint8Array(SOIL * SOIL * 2);
  for (let y = 0; y < SOIL; y++)
    for (let x = 0; x < SOIL; x++) {
      const [e, n] = [
        (high[at(x + 1, y)] ?? 0) - (high[at(x - 1, y)] ?? 0),
        (high[at(x, y + 1)] ?? 0) - (high[at(x, y - 1)] ?? 0),
      ];
      const k = at(x, y) * 2;
      out[k] = Math.max(0, Math.min(255, 127.5 + e * 63));
      out[k + 1] = Math.max(0, Math.min(255, 127.5 + n * 63));
    }
  return out;
}

const GREY = new Uint8Array([90, 90, 90, 255]);

async function picture(url: string): Promise<ImageBitmap> {
  const response = await fetch(url);
  if (!response.ok) throw new Error(`${response.status} for ${url}`);
  return createImageBitmap(await response.blob(), { colorSpaceConversion: 'none' });
}
