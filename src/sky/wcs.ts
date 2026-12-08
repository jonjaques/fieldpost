import type { TanWcs } from '../../shared/catalog';
import { DEG, add, dot, scale, sub, tangentBasis, vecToRadec, type Vec3 } from './coords';

/**
 * A gnomonic (TAN) image placed in the world.
 *
 * A gnomonic projection is what a pinhole camera at the center of the sphere
 * records, so the image is exactly a flat plane touching the unit sphere at the
 * reference point. Put the plane there, look at it from the origin, and every
 * pixel sits in its true sky direction. Tiles are sub-rectangles of that plane,
 * so no per-vertex reprojection or warping is needed.
 *
 * Raster coordinates used here: (0, 0) is the top-left corner of the top-left
 * pixel, x grows right and y grows down, matching Deep Zoom tile addressing.
 * FITS pixel coordinates (1-based, y up) only appear inside this class.
 */
export class TanPlane {
  /** Unit vector to the tangent point. Also the plane's normal. */
  readonly normal: Vec3;
  /** World position of raster (0, 0). */
  readonly origin: Vec3;
  /** World displacement for one raster pixel to the right. */
  readonly du: Vec3;
  /** World displacement for one raster pixel down. */
  readonly dv: Vec3;
  /** Angular size of one pixel at the tangent point, in radians. */
  readonly pixelScale: number;

  private readonly gram: [number, number, number];

  constructor(
    wcs: TanWcs,
    readonly width: number,
    readonly height: number,
  ) {
    const { center, east, north } = tangentBasis(wcs.crval[0], wcs.crval[1]);
    const [cd11, cd12, cd21, cd22] = wcs.cd.map((v) => v * DEG) as [number, number, number, number];
    this.normal = center;
    // FITS x = rasterX + 0.5 and FITS y = height - rasterY + 0.5, so raster y
    // runs opposite to FITS y.
    this.du = add(scale(east, cd11), scale(north, cd21));
    this.dv = scale(add(scale(east, cd12), scale(north, cd22)), -1);
    const fx0 = 0.5 - wcs.crpix[0];
    const fy0 = height + 0.5 - wcs.crpix[1];
    this.origin = add(
      center,
      add(scale(east, cd11 * fx0 + cd12 * fy0), scale(north, cd21 * fx0 + cd22 * fy0)),
    );
    this.gram = [dot(this.du, this.du), dot(this.du, this.dv), dot(this.dv, this.dv)];
    this.pixelScale = Math.sqrt(Math.abs(cd11 * cd22 - cd12 * cd21));
  }

  /** Point on the plane for a raster position. Not unit length. */
  pixelToWorld(x: number, y: number): Vec3 {
    return add(this.origin, add(scale(this.du, x), scale(this.dv, y)));
  }

  /** Raster position a sky direction falls on, or null if it points away from the plane. */
  worldToPixel(direction: Vec3): [number, number] | null {
    const along = dot(direction, this.normal);
    if (along <= 1e-9) return null;
    const q = sub(scale(direction, 1 / along), this.origin);
    const a = dot(q, this.du);
    const b = dot(q, this.dv);
    const [g11, g12, g22] = this.gram;
    const det = g11 * g22 - g12 * g12;
    return [(a * g22 - b * g12) / det, (b * g11 - a * g12) / det];
  }

  /** True when a sky direction falls inside the raster. */
  contains(direction: Vec3): boolean {
    const pixel = this.worldToPixel(direction);
    if (!pixel) return false;
    return pixel[0] >= 0 && pixel[1] >= 0 && pixel[0] <= this.width && pixel[1] <= this.height;
  }

  pixelToRadec(x: number, y: number): [number, number] {
    return vecToRadec(this.pixelToWorld(x, y));
  }

  /** Sky position of the image center, and the angle from there to the farthest corner. */
  bounds(): { center: Vec3; radius: number } {
    const c = this.pixelToWorld(this.width / 2, this.height / 2);
    const len = Math.hypot(c[0], c[1], c[2]);
    const center: Vec3 = [c[0] / len, c[1] / len, c[2] / len];
    let radius = 0;
    for (const [x, y] of [
      [0, 0],
      [this.width, 0],
      [0, this.height],
      [this.width, this.height],
    ] as const) {
      const p = this.pixelToWorld(x, y);
      const cos = dot(p, center) / Math.hypot(p[0], p[1], p[2]);
      radius = Math.max(radius, Math.acos(Math.max(-1, Math.min(1, cos))));
    }
    return { center, radius };
  }
}
