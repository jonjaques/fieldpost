/**
 * The path a fly-to takes through position and zoom together, after van Wijk
 * and Nuij, "Smooth and efficient zooming and panning" (IEEE InfoVis 2003),
 * the same path d3.interpolateZoom follows.
 *
 * Moving the camera a fixed angle sweeps past more screens the narrower the
 * field, so a deep close-up that pans while it zooms out whips the sky past in
 * a blur. This path keeps the apparent speed even instead: it pulls back
 * first, crosses at a wide field, then closes in on the destination. Short
 * hops barely pull back at all, and a pure zoom does not move.
 *
 * The model treats the sky as flat, measuring both the trip and the field in
 * degrees. That holds at every field where the speed matters. For the longest
 * trips the peak field can exceed what the projection can show, so the caller
 * clamps it.
 */

/** How strongly the path trades zooming for panning. √2 is the value van Wijk and Nuij found most comfortable. */
export const RHO = Math.SQRT2;

export interface ZoomPath {
  /**
   * The path's length in van Wijk's units. Proportional to how long the trip
   * should take at an even apparent speed: each unit is a fixed number of
   * screen widths of travel.
   */
  length: number;
  /**
   * Where the camera is at `t` from 0 to 1 along the path: the share of the
   * angular trip covered so far, and the field of view in degrees.
   */
  at(t: number): { progress: number; fov: number };
}

/**
 * The path from a field of `fovFrom` to a field of `fovTo`, both in degrees,
 * across an angular distance of `distance` degrees.
 */
export function zoomPath(fovFrom: number, fovTo: number, distance: number, rho = RHO): ZoomPath {
  const w0 = fovFrom;
  const w1 = fovTo;
  const u1 = distance;
  const rho2 = rho * rho;

  // Nowhere to go but in or out: the closed form divides by the distance.
  if (u1 < 1e-9 * Math.min(w0, w1)) {
    const length = Math.abs(Math.log(w1 / w0)) / rho;
    return {
      length,
      at: (t) => ({ progress: t, fov: w0 * Math.exp(Math.log(w1 / w0) * t) }),
    };
  }

  const b0 = (w1 * w1 - w0 * w0 + rho2 * rho2 * u1 * u1) / (2 * w0 * rho2 * u1);
  const b1 = (w1 * w1 - w0 * w0 - rho2 * rho2 * u1 * u1) / (2 * w1 * rho2 * u1);
  // The paper writes these as ln(√(b² + 1) − b), which loses precision when b
  // is large and positive, as it is for a long trip out of a close-up.
  const r0 = -Math.asinh(b0);
  const r1 = -Math.asinh(b1);
  const length = (r1 - r0) / rho;
  const coshR0 = Math.cosh(r0);
  const sinhR0 = Math.sinh(r0);

  return {
    length,
    at(t) {
      const s = t * length;
      const u = (w0 / rho2) * (coshR0 * Math.tanh(rho * s + r0) - sinhR0);
      const fov = (w0 * coshR0) / Math.cosh(rho * s + r0);
      // Land exactly: the closed form drifts by rounding at the far end.
      if (t >= 1) return { progress: 1, fov: w1 };
      // A near-pure zoom across a sliver of sky makes b huge, and u then cancels
      // to rounding noise that can read as several times the trip. Keep it in range.
      return { progress: Math.min(1, Math.max(0, u / u1)), fov };
    },
  };
}
