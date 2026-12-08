import type { PerspectiveCamera } from 'three';
import {
  DEG,
  GALACTIC_X,
  GALACTIC_Y,
  GALACTIC_Z,
  cross,
  dot,
  radecToVec,
  vecToGalactic,
  vecToRadec,
  type Vec3,
} from '../sky/coords';

/** A view as it is shared and stored: where the center points and how wide it is. */
export interface ViewState {
  /** Right ascension of the view center, degrees. */
  ra: number;
  /** Declination of the view center, degrees. */
  dec: number;
  /** Field of view across the shorter side of the viewport, degrees. */
  fov: number;
}

/** 14 arcseconds across the short side: one Roman pixel covers about 8 screen pixels. */
export const MIN_FOV = 0.004;
export const MAX_FOV = 150;
const MAX_LATITUDE = 89.5;
/** Past this the stereographic projection runs off to infinity. Cosine of about 168°. */
const BEHIND = -0.98;

/**
 * Where the observer is looking, and the conversions between screen pixels and
 * sky directions that follow from it.
 *
 * Orientation follows the Milky Way. The view turns in galactic longitude and
 * latitude and galactic north is always up, so the plane of the galaxy runs
 * level across the screen and the poles, where turning gets twitchy, sit far
 * from anything Roman has imaged. East (increasing longitude) is to the left,
 * as it is for anyone looking up from inside.
 *
 * The projection is stereographic. Zoomed in it is indistinguishable from an
 * ordinary camera; zoomed out it keeps shapes true where a perspective camera
 * would smear the edges, and it can show more than half the sky at once.
 *
 * Everything is float64 here. The GPU only ever sees camera-relative values.
 */
export class SkyView {
  /** Galactic longitude and latitude of the view center, degrees. */
  lon = 0;
  lat = 0;
  /** Field of view across the shorter side of the viewport, degrees. */
  fov = 60;
  /** Viewport size in CSS pixels. */
  width = 1;
  height = 1;

  /** Equatorial coordinates of the view center, degrees. Derived from lon and lat. */
  ra = 0;
  dec = 0;
  forward: Vec3 = [0, 0, 1];
  right: Vec3 = [-1, 0, 0];
  up: Vec3 = [0, 1, 0];
  /** CSS pixels per unit of the projection plane, which is pixels per radian at the center. */
  scale = 1;

  constructor() {
    this.update();
  }

  get state(): ViewState {
    return { ra: this.ra, dec: this.dec, fov: this.fov };
  }

  set(state: Partial<ViewState>): void {
    const ra = Number.isFinite(state.ra) ? state.ra : undefined;
    const dec = Number.isFinite(state.dec) ? state.dec : undefined;
    if (ra !== undefined || dec !== undefined) {
      const [lon, lat] = vecToGalactic(radecToVec(ra ?? this.ra, Math.max(-90, Math.min(90, dec ?? this.dec))));
      this.lon = lon;
      this.lat = clampLatitude(lat);
    }
    if (state.fov !== undefined && Number.isFinite(state.fov)) this.fov = clampFov(state.fov);
    this.update();
  }

  setGalactic(lon: number, lat: number, fov = this.fov): void {
    this.lon = ((lon % 360) + 360) % 360;
    this.lat = clampLatitude(lat);
    this.fov = clampFov(fov);
    this.update();
  }

  resize(width: number, height: number): void {
    this.width = Math.max(1, width);
    this.height = Math.max(1, height);
    this.update();
  }

  private update(): void {
    const lon = this.lon * DEG;
    const lat = this.lat * DEG;
    const cl = Math.cos(lat);
    const sl = Math.sin(lat);
    // Unit vector in the galactic plane at this longitude.
    const hx = Math.cos(lon) * GALACTIC_X[0] + Math.sin(lon) * GALACTIC_Y[0];
    const hy = Math.cos(lon) * GALACTIC_X[1] + Math.sin(lon) * GALACTIC_Y[1];
    const hz = Math.cos(lon) * GALACTIC_X[2] + Math.sin(lon) * GALACTIC_Y[2];
    this.forward = [cl * hx + sl * GALACTIC_Z[0], cl * hy + sl * GALACTIC_Z[1], cl * hz + sl * GALACTIC_Z[2]];
    this.up = [cl * GALACTIC_Z[0] - sl * hx, cl * GALACTIC_Z[1] - sl * hy, cl * GALACTIC_Z[2] - sl * hz];
    this.right = cross(this.forward, this.up);
    [this.ra, this.dec] = vecToRadec(this.forward);
    const short = Math.min(this.width, this.height);
    // A point at angle t off-axis lands 2·tan(t/2) from the center of the plane.
    this.scale = short / 2 / (2 * Math.tan((this.fov * DEG) / 4));
  }

  /** Angle one CSS pixel subtends at the center of the view, radians. */
  get pixelAngle(): number {
    return 1 / this.scale;
  }

  /**
   * Angle one CSS pixel subtends at a given sky direction. The projection
   * magnifies away from the center, so this shrinks toward the edges.
   */
  pixelAngleAt(direction: Vec3): number {
    return Math.max(0, 1 + dot(direction, this.forward)) / (2 * this.scale);
  }

  /** Half-angle of the cone that contains the whole viewport, radians. */
  get radius(): number {
    return 2 * Math.atan(Math.hypot(this.width, this.height) / (4 * this.scale));
  }

  /** NDC units per unit of the projection plane, for the tile shaders. */
  get projection(): [number, number] {
    return [(2 * this.scale) / this.width, (2 * this.scale) / this.height];
  }

  /** The ray through a viewport point, as [right, up, forward] components of a unit vector. */
  private screenToCamera(px: number, py: number): Vec3 {
    const x = (px - this.width / 2) / this.scale;
    const y = (this.height / 2 - py) / this.scale;
    const q = 4 + x * x + y * y;
    return [(4 * x) / q, (4 * y) / q, (8 - q) / q];
  }

  /** Unit sky direction under a point of the viewport (CSS pixels from the top-left). */
  screenToWorld(px: number, py: number): Vec3 {
    const [x, y, f] = this.screenToCamera(px, py);
    const { right: r, up: u, forward: w } = this;
    return [r[0] * x + u[0] * y + w[0] * f, r[1] * x + u[1] * y + w[1] * f, r[2] * x + u[2] * y + w[2] * f];
  }

  /** Viewport position of a unit sky direction, or null when it is almost directly behind. */
  worldToScreen(v: Vec3): [number, number] | null {
    const f = dot(v, this.forward);
    if (f < BEHIND) return null;
    const k = (2 * this.scale) / (1 + f);
    return [this.width / 2 + k * dot(v, this.right), this.height / 2 - k * dot(v, this.up)];
  }

  screenToRadec(px: number, py: number): [number, number] {
    return vecToRadec(this.screenToWorld(px, py));
  }

  /**
   * Turn the view so that the sky direction `anchor` appears under viewport
   * point (px, py). This is what makes dragging feel like holding the sky, and
   * what keeps the point under the cursor fixed while zooming.
   *
   * The answer is exact. The ray through (px, py) is fixed in the camera, so
   * the question is which pitch and heading carry that ray onto the anchor.
   * Pitch alone sets the ray's height above the galactic plane, which gives
   * the latitude; heading then swings it to the anchor's longitude.
   */
  panToKeep(anchor: Vec3, px: number, py: number): void {
    const [cx, cy, cf] = this.screenToCamera(px, py);
    const height = dot(anchor, GALACTIC_Z);

    // height = cy·cos(lat) + cf·sin(lat) = reach·sin(lat + tilt)
    let lat = this.lat * DEG;
    const reach = Math.hypot(cy, cf);
    if (reach > 1e-9) {
      const tilt = Math.atan2(cy, cf);
      const rise = Math.asin(Math.max(-1, Math.min(1, height / reach)));
      // Two pitches satisfy the equation. Keep to legal latitudes and, of those, the one nearer now.
      const limit = MAX_LATITUDE * DEG;
      const options = [rise - tilt, Math.PI - rise - tilt]
        .map((angle) => Math.atan2(Math.sin(angle), Math.cos(angle)))
        .filter((angle) => Math.abs(angle) <= limit)
        .sort((a, b) => Math.abs(a - lat) - Math.abs(b - lat));
      // With no legal pitch the anchor is out of reach: go as far as the pole allows.
      lat = options[0] ?? Math.max(-limit, Math.min(limit, rise - tilt));
    }

    // The ray's footprint in the galactic plane, along the heading and to the right of it.
    const ahead = cf * Math.cos(lat) - cy * Math.sin(lat);
    const ax = dot(anchor, GALACTIC_X);
    const ay = dot(anchor, GALACTIC_Y);
    let lon = this.lon * DEG;
    if (Math.hypot(ax, ay) > 1e-9 && Math.hypot(cx, ahead) > 1e-9) {
      lon = Math.atan2(ay, ax) + Math.atan2(cx, ahead);
    }
    this.setGalactic(lon / DEG, lat / DEG);
  }

  /**
   * Copy the orientation into a three.js camera. Only its world matrix
   * matters: the tile shaders do the projection themselves.
   */
  applyToCamera(camera: PerspectiveCamera): void {
    const { right: r, up: u, forward: f } = this;
    // Camera space is +X right, +Y up, -Z forward.
    camera.matrix.set(
      r[0], u[0], -f[0], 0,
      r[1], u[1], -f[1], 0,
      r[2], u[2], -f[2], 0,
      0, 0, 0, 1,
    );
    camera.matrixWorldNeedsUpdate = true;
    camera.updateMatrixWorld(true);
  }
}

function clampLatitude(lat: number): number {
  return Math.max(-MAX_LATITUDE, Math.min(MAX_LATITUDE, lat));
}

/** Keep a field of view within what the viewer can show, MIN_FOV to MAX_FOV degrees. */
export function clampFov(fov: number): number {
  return Math.max(MIN_FOV, Math.min(MAX_FOV, fov));
}

/** Wrap an angle in degrees to (-180, 180]. */
export function wrapDegrees(angle: number): number {
  const wrapped = ((((angle + 180) % 360) + 360) % 360) - 180;
  return wrapped === -180 ? 180 : wrapped;
}
