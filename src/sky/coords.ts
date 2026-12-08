/**
 * Celestial coordinates in the viewer's world frame.
 *
 * The observer sits at the origin and the sky is the unit sphere around it.
 * World axes are a cyclic permutation of ICRS, chosen so three.js's +Y is the
 * north celestial pole:
 *
 *   world.x = icrs.y    (RA 6h on the equator)
 *   world.y = icrs.z    (north celestial pole)
 *   world.z = icrs.x    (RA 0h on the equator, the vernal equinox)
 *
 * A cyclic permutation keeps the frame right-handed, so a camera looking out
 * from the origin with +Y up sees the sky the way an observer does: north up,
 * east (increasing RA) to the left. Nothing is mirrored.
 *
 * All math here runs in float64. Positions only drop to float32 once they are
 * camera-relative, which is what keeps 0.1-arcsecond pixels stable on the GPU.
 */

export type Vec3 = [number, number, number];

export const DEG = Math.PI / 180;
export const ARCSEC = DEG / 3600;

export function radecToVec(raDeg: number, decDeg: number): Vec3 {
  const ra = raDeg * DEG;
  const dec = decDeg * DEG;
  const cd = Math.cos(dec);
  return [cd * Math.sin(ra), Math.sin(dec), cd * Math.cos(ra)];
}

/** Returns [ra, dec] in degrees, with ra in [0, 360). */
export function vecToRadec(v: Vec3): [number, number] {
  const len = Math.hypot(v[0], v[1], v[2]);
  const dec = Math.asin(Math.max(-1, Math.min(1, v[1] / len)));
  let ra = Math.atan2(v[0], v[2]);
  if (ra < 0) ra += 2 * Math.PI;
  return [ra / DEG, dec / DEG];
}

export function dot(a: Vec3, b: Vec3): number {
  return a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
}

export function cross(a: Vec3, b: Vec3): Vec3 {
  return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
}

export function add(a: Vec3, b: Vec3): Vec3 {
  return [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
}

export function sub(a: Vec3, b: Vec3): Vec3 {
  return [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
}

export function scale(a: Vec3, s: number): Vec3 {
  return [a[0] * s, a[1] * s, a[2] * s];
}

export function normalize(a: Vec3): Vec3 {
  const len = Math.hypot(a[0], a[1], a[2]);
  return [a[0] / len, a[1] / len, a[2] / len];
}

/** Angle between two directions in radians. Accurate for tiny separations. */
export function separation(a: Vec3, b: Vec3): number {
  const c = cross(a, b);
  return Math.atan2(Math.hypot(c[0], c[1], c[2]), dot(a, b));
}

/** Unit vectors toward the point, local east and local north at a sky position. */
export function tangentBasis(raDeg: number, decDeg: number): { center: Vec3; east: Vec3; north: Vec3 } {
  const ra = raDeg * DEG;
  const dec = decDeg * DEG;
  const sr = Math.sin(ra);
  const cr = Math.cos(ra);
  const sd = Math.sin(dec);
  const cd = Math.cos(dec);
  return {
    center: [cd * sr, sd, cd * cr],
    east: [cr, 0, -sr],
    north: [-sd * sr, cd, -sd * cr],
  };
}

/**
 * The galactic frame's axes as world vectors: toward the galactic center,
 * toward longitude 90° in the plane, and toward the north galactic pole.
 * These are the rows of the Hipparcos ICRS-to-galactic rotation (ESA 1997,
 * vol. 1, eq. 1.5.11), with their components permuted into the world frame.
 */
export const GALACTIC_X: Vec3 = [-0.873437090234885, -0.4838350155487132, -0.0548755604162154];
export const GALACTIC_Y: Vec3 = [-0.4448296299600112, 0.7469822444972189, 0.4941094278755837];
export const GALACTIC_Z: Vec3 = [-0.1980763734312015, 0.4559837761750669, -0.8676661490190047];

export function galacticToVec(lonDeg: number, latDeg: number): Vec3 {
  const lon = lonDeg * DEG;
  const lat = latDeg * DEG;
  const x = Math.cos(lat) * Math.cos(lon);
  const y = Math.cos(lat) * Math.sin(lon);
  const z = Math.sin(lat);
  return [
    GALACTIC_X[0] * x + GALACTIC_Y[0] * y + GALACTIC_Z[0] * z,
    GALACTIC_X[1] * x + GALACTIC_Y[1] * y + GALACTIC_Z[1] * z,
    GALACTIC_X[2] * x + GALACTIC_Y[2] * y + GALACTIC_Z[2] * z,
  ];
}

/** Returns galactic [longitude, latitude] in degrees, with longitude in [0, 360). */
export function vecToGalactic(v: Vec3): [number, number] {
  const len = Math.hypot(v[0], v[1], v[2]);
  const lat = Math.asin(Math.max(-1, Math.min(1, dot(v, GALACTIC_Z) / len)));
  let lon = Math.atan2(dot(v, GALACTIC_Y), dot(v, GALACTIC_X));
  if (lon < 0) lon += 2 * Math.PI;
  return [lon / DEG, lat / DEG];
}

/** "05h 35m 17.3s" */
export function formatRa(raDeg: number, decimals = 1): string {
  const hours = (((raDeg % 360) + 360) % 360) / 15;
  return sexagesimal(hours, decimals, 'h', 'm', 's', 24);
}

/** "−05° 23′ 28″" */
export function formatDec(decDeg: number, decimals = 0): string {
  const sign = decDeg < 0 ? '−' : '+';
  return sign + sexagesimal(Math.abs(decDeg), decimals, '°', '′', '″');
}

function sexagesimal(value: number, decimals: number, a: string, b: string, c: string, wrap?: number): string {
  const unit = 10 ** decimals;
  let total = Math.round(value * 3600 * unit);
  // Rounding can carry a value just short of a full turn up to the turn itself: 23h 59m 59.97s is 00h, not 24h.
  if (wrap !== undefined) total %= wrap * 3600 * unit;
  const whole = Math.floor(total / (3600 * unit));
  const minutes = Math.floor((total % (3600 * unit)) / (60 * unit));
  const seconds = (total % (60 * unit)) / unit;
  const pad = (n: number) => String(n).padStart(2, '0');
  const sec = seconds.toFixed(decimals).padStart(decimals ? decimals + 3 : 2, '0');
  return `${pad(whole)}${a} ${pad(minutes)}${b} ${sec}${c}`;
}

/** A field of view as a human-scale angle: "62°", "14.2′", "38″". */
export function formatAngle(deg: number): string {
  if (deg >= 10) return `${deg.toFixed(0)}°`;
  if (deg >= 1) return `${deg.toFixed(1)}°`;
  const arcmin = deg * 60;
  if (arcmin >= 10) return `${arcmin.toFixed(0)}′`;
  if (arcmin >= 1) return `${arcmin.toFixed(1)}′`;
  const arcsec = arcmin * 60;
  return arcsec >= 10 ? `${arcsec.toFixed(0)}″` : `${arcsec.toFixed(1)}″`;
}
