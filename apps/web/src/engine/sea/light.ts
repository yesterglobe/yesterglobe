import type { Vec } from '../vector.ts';

/** What lights the scene at a moment. Colours are linear, and 1 is as bright as white paper. */
export interface Light {
  /** Degrees of the Sun above the horizon, and the way to it. */
  height: number;
  sun: Vec;
  /** Whether the lamps on board burn, from 0 to 1. */
  lamps: number;
  /** A rocket: where it bursts, and how bright. */
  flash: { at: Vec; much: number };
}

/** Shared by the sky, the water and everything that floats on it. */
export const SKY = `
  uniform float u_height;
  uniform vec3 u_sun;
  uniform vec4 u_flash;

  float twilight() { return smoothstep(-17.0, -3.0, u_height); }
  float day() { return smoothstep(-6.0, 14.0, u_height); }

  vec3 zenith() {
    vec3 c = mix(vec3(0.0003, 0.0007, 0.0019), vec3(0.016, 0.036, 0.095), twilight());
    return mix(c, vec3(0.1, 0.23, 0.52), day());
  }
  vec3 horizon() {
    vec3 c = mix(vec3(0.0011, 0.0021, 0.0046), vec3(0.075, 0.1, 0.17), twilight());
    return mix(c, vec3(0.5, 0.61, 0.76), day());
  }
  // The sky without stars. Below the horizon it stays as it is there.
  vec3 sky(vec3 way) {
    float up = max(0.0, way.z);
    vec3 c = mix(horizon(), zenith(), 1.0 - exp(-up * 5.2));
    float near = 0.5 + 0.5 * dot(normalize(way.xy + 1e-6), normalize(u_sun.xy + 1e-6));
    float glow = pow(near, 4.0) * twilight() * (1.0 - 0.66 * day());
    c += vec3(1.0, 0.36, 0.1) * glow * exp(-up * 15.0) * 0.62;
    c += vec3(0.62, 0.27, 0.27) * glow * exp(-up * 5.5) * 0.3;
    float sun = max(0.0, dot(way, u_sun));
    float risen = smoothstep(-1.0, 0.6, u_height);
    c += (vec3(1.0, 0.7, 0.38) * smoothstep(0.9999855, 0.9999915, sun) * 60.0
      + vec3(1.0, 0.62, 0.3) * (pow(sun, 900.0) * 0.4 + pow(sun, 60.0) * 0.12)) * risen;
    // A rocket lights up the haze around it.
    c += vec3(0.75, 0.82, 1.0) * u_flash.w * 0.0035;
    return c;
  }
  float hash(vec2 p) {
    vec3 q = fract(vec3(p.xyx) * 0.1031);
    q += dot(q, q.yzx + 33.33);
    return fract((q.x + q.y) * q.z);
  }
  float grain(vec2 p) {
    vec2 i = floor(p), f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y);
  }`;

/** Puts a place into the picture. \`u_mirror\` is -1 for the picture that the water throws back. */
export const LENS = `
  uniform mat3 u_camera;
  uniform vec3 u_eye;
  uniform vec2 u_tan;
  uniform vec2 u_shift;
  uniform float u_mirror;
  const float NEAR = 0.8;
  const float FAR = 70000.0;
  vec4 lens(vec3 world) {
    world.z *= u_mirror;
    vec3 c = transpose(u_camera) * (world - u_eye);
    float depth = ((FAR + NEAR) * c.z - 2.0 * FAR * NEAR) / (FAR - NEAR);
    return vec4(c.xy / u_tan + u_shift * c.z, depth, c.z);
  }`;
