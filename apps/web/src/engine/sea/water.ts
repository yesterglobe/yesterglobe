import type { Camera } from '../camera.ts';
import { Program, SCREEN_VERTEX } from '../gl.ts';
import type { Axes } from '../vector.ts';
import { LENS, type Light, SKY } from './light.ts';
import { look } from './solids.ts';

type Gl = WebGL2RenderingContext;

const AIR = `
  in vec2 v_uv;
  out vec4 o_color;
  uniform mat3 u_camera;
  uniform vec2 u_tan;
  uniform vec2 u_shift;
  uniform float u_mirror;
  uniform mat3 u_heaven;
  ${SKY}
  // The Milky Way at its true place: a band around the pole of the galaxy, brighter to its middle,
  // with dark clouds along its spine.
  vec3 galaxy(vec3 way) {
    vec3 at = transpose(u_heaven) * way;
    const vec3 POLE = vec3(-0.8677, -0.1981, 0.4559);
    const vec3 HEART = vec3(-0.0549, -0.8734, -0.4838);
    float b = asin(clamp(dot(at, POLE), -1.0, 1.0));
    float l = atan(dot(at, cross(POLE, HEART)), dot(at, HEART));
    vec2 p = vec2(l * 9.0, b * 14.0);
    float cloud = grain(p) * 0.5 + grain(p * 2.3 + 7.0) * 0.3 + grain(p * 5.1 + 3.0) * 0.2;
    float wide = 0.13 + 0.07 * cos(l * 0.5) * cos(l * 0.5);
    float much = exp(-b * b / (wide * wide)) * (0.35 + 0.65 * pow(cos(l * 0.5), 2.0));
    float rift = exp(-pow((b - 0.03 + 0.05 * sin(l * 3.0)) / 0.05, 2.0)) * smoothstep(1.9, 0.6, abs(l));
    much *= (0.45 + 1.1 * cloud) * (1.0 - 0.72 * rift * smoothstep(0.25, 0.6, cloud));
    return vec3(0.0098, 0.0112, 0.0158) * much;
  }
  void main() {
    vec3 way = normalize(u_camera * vec3((v_uv * 2.0 - 1.0 - u_shift) * u_tan, 1.0));
    way.z *= u_mirror;
    vec3 c = sky(way);
    if (way.z > 0.0) c += galaxy(way) * pow(1.0 - twilight(), 3.0) * smoothstep(0.0, 0.16, way.z);
    o_color = vec4(c, 1.0);
  }`;

const VERTEX = `
  ${LENS}
  out vec3 v_world;
  void main() {
    vec2 corner = vec2(gl_VertexID & 1, gl_VertexID >> 1) * 2.0 - 1.0;
    v_world = vec3(u_eye.xy + corner * 60000.0, 0.0);
    gl_Position = lens(v_world);
  }`;

const FRAGMENT = `
  in vec3 v_world;
  out vec4 o_color;
  uniform sampler2D u_picture;   // what stands above the water, upside down
  uniform vec2 u_size;
  uniform mat3 u_camera;
  uniform vec3 u_eye;
  uniform vec2 u_tan;
  uniform float u_time;
  uniform vec4 u_ship;           // place of the bow, heading as sine and cosine
  uniform float u_wake;          // speed of the ship from 0 to 1
  uniform vec2 u_drift;          // takes away how far the pace has carried the ship
  ${SKY}

  // A swell so low that boats could lie across it, and hardly a ripple.
  vec2 slope(vec2 p, float far) {
    vec2 s = vec2(0.0);
    vec2 way = vec2(0.86, 0.5);
    float wide = 62.0;
    float high = 0.0042;
    for (int i = 0; i < 6; i++) {
      float k = 6.2832 / wide;
      float fade = 1.0 - smoothstep(0.1, 0.55, far * 0.0016 / wide * 3.0);
      s += way * high * cos(dot(p, way) * k + u_time * sqrt(9.81 * k) * 0.8 + float(i) * 1.7) * fade;
      way = mat2(0.36, 0.93, -0.93, 0.36) * way;
      wide *= 0.46;
      high *= 0.86;
    }
    float g = grain(p * 0.21 + u_time * 0.05);
    return s * (0.45 + 1.1 * g);
  }

  void main() {
    vec3 to = v_world - u_eye;
    float far = length(to);
    vec3 way = to / far;
    vec2 sea = v_world.xy - u_drift;
    vec2 n = slope(sea, far);
    vec2 uv = gl_FragCoord.xy / u_size;
    vec2 ahead = normalize(way.xy);
    float along = dot(n, ahead);
    float across = dot(n, vec2(-ahead.y, ahead.x));
    // Along the line of sight a slope moves the image up and down, across it hardly at all.
    vec2 bend = vec2(across * max(-way.z, 0.03) * 1.2 / u_tan.x, -along / u_tan.y) * 0.55;
    float rough = (0.0034 + 0.012 * smoothstep(400.0, 5000.0, far)) / u_tan.y;
    vec3 seen = vec3(0.0);
    float sum = 0.0;
    float jitter = hash(gl_FragCoord.xy) - 0.5;
    for (int i = -3; i <= 3; i++) {
      float x = (float(i) + jitter) / 3.0;
      float w = exp(-x * x * 1.6);
      vec2 at = uv + bend + vec2(0.0, x * rough);
      seen += min(textureLod(u_picture, clamp(at, 0.002, 0.998), 0.0).rgb, vec3(4.0)) * w;
      sum += w;
    }
    seen /= sum;
    float facing = clamp(-way.z + along, 0.0, 1.0);
    float mirror = 0.02 + 0.98 * pow(1.0 - facing, 5.0);
    vec3 deep = mix(vec3(0.0006, 0.0014, 0.0024), vec3(0.012, 0.034, 0.05), max(twilight() * 0.35, day()));
    vec3 c = mix(deep, seen, mirror);

    // The way the ship came through the water, as long as she moved.
    vec2 rel = v_world.xy - u_ship.xy;
    float back = -dot(rel, u_ship.zw);
    float side = abs(dot(rel, vec2(-u_ship.w, u_ship.z)));
    float foam = 0.0;
    float mottle = grain(sea * 0.45) * grain(sea * 1.7 + 9.0) * 2.2;
    if (back > -3.0) {
      float bow = 1.8 + back * 0.17 + smoothstep(0.0, 60.0, back) * 7.0;
      foam += exp(-pow((side - bow) / (0.9 + back * 0.02), 2.0)) * exp(-back / 80.0) * 1.1;
      foam += exp(-pow((side - bow - 9.0) / (2.0 + back * 0.025), 2.0)) * exp(-back / 150.0) * 0.35;
      foam += smoothstep(235.0, 262.0, back) * exp(-(back - 250.0) / 700.0) * (1.0 - smoothstep(6.0, 15.0 + back * 0.012, side)) * 0.9;
      foam += smoothstep(4.0, 30.0, back) * (1.0 - smoothstep(235.0, 262.0, back)) * exp(-pow((side - 14.6) / 1.3, 2.0)) * 0.5;
    }
    foam *= u_wake * mottle;
    vec3 lit = horizon() * 0.9 + vec3(0.012, 0.016, 0.024) + vec3(1.0, 0.8, 0.6) * max(0.0, u_sun.z) * smoothstep(-1.0, 4.0, u_height);
    lit += vec3(0.8, 0.88, 1.0) * u_flash.w * 0.3;
    c = mix(c, lit * 0.8, clamp(foam, 0.0, 0.85));
    c = mix(c, sky(vec3(way.xy, 0.0)), smoothstep(6000.0, 40000.0, far));
    o_color = vec4(c, 1.0);
  }`;

/** The sky, and a sea as flat as a pond that shows everything a second time. */
export class Water {
  readonly #gl: Gl;
  readonly #air: Program;
  readonly #water: Program;

  constructor(gl: Gl) {
    this.#gl = gl;
    this.#air = new Program(gl, SCREEN_VERTEX, AIR);
    this.#water = new Program(gl, VERTEX, FRAGMENT);
  }

  air(camera: Camera, light: Light, mirrored: boolean, heaven: Axes): void {
    const gl = this.#gl;
    gl.disable(gl.BLEND);
    gl.disable(gl.DEPTH_TEST);
    gl.depthMask(false);
    const program = look(gl, this.#air.use(), camera, light, mirrored);
    gl.uniformMatrix3fv(program.at('u_heaven'), false, heaven.flat());
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }

  sea(
    camera: Camera,
    light: Light,
    picture: WebGLTexture,
    size: [number, number],
    wall: number,
    ship: {
      bow: [number, number];
      place: [number, number];
      heading: number;
      speed: number;
      drift: [number, number];
    },
  ): void {
    const gl = this.#gl;
    gl.disable(gl.BLEND);
    gl.enable(gl.DEPTH_TEST);
    gl.depthMask(true);
    const h = (ship.heading * Math.PI) / 180;
    look(gl, this.#water.use(), camera, light, false)
      .texture('u_picture', 0, gl.TEXTURE_2D, picture)
      .float('u_size', ...size)
      .float('u_time', wall % 3600)
      .float('u_ship', ...ship.bow, Math.sin(h), Math.cos(h))
      .float('u_wake', Math.min(1, ship.speed / 11))
      .float('u_drift', ship.place[0] - ship.drift[0], ship.place[1] - ship.drift[1]);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
  }
}
