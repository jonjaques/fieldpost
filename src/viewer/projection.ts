import { Vector2, type IUniform } from 'three';

/**
 * The stereographic projection, shared by every tile shader.
 *
 * three.js still supplies `modelViewMatrix`, composed on the CPU in float64,
 * so a vertex arrives in camera space with full precision. From there the
 * shader projects it itself instead of using the camera's projection matrix.
 */
export type ProjectionUniform = IUniform<Vector2>;

export function createProjectionUniform(): ProjectionUniform {
  return { value: new Vector2(1, 1) };
}

/** Vertex shader chunk. Call `projectSky` with a camera-space position. */
export const PROJECT_VERTEX = /* glsl */ `
uniform vec2 uProjection;
varying float vForward;
vec4 projectSky(vec3 cameraPosition) {
  // The camera looks down -Z. A direction at angle t from the axis lands
  // 2·tan(t/2) from the center, which is 2·xy / (1 + forward).
  vec3 d = normalize(cameraPosition);
  vForward = -d.z;
  return vec4(2.0 * d.xy / max(1.0 - d.z, 1e-3) * uProjection, 0.0, 1.0);
}`;

/**
 * Fragment shader chunk. The point directly behind the observer projects to
 * infinity, and a triangle that spans it would smear across the screen, so
 * anything that far round is dropped.
 */
export const PROJECT_FRAGMENT = /* glsl */ `
varying float vForward;
void discardBehind() {
  if (vForward < -0.9) discard;
}`;
