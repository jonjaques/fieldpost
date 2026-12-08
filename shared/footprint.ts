import { DEG, dot, galacticToVec, normalize, vecToRadec, type Vec3 } from '../src/sky/coords';
import { TanPlane } from '../src/sky/wcs';
import { MAX_FOV, SkyView, type ViewState } from '../src/viewer/view';
import { CATALOG, type CatalogImage } from './catalog';
import { DEFAULT_LINK_FOV } from './view-query';

/**
 * Where each Roman observation sits on the sky, and the questions the client,
 * the Worker and the build ask about it: which observation a view is in, how
 * prominent one looks, and which views frame one or all of them.
 *
 * No three.js and no DOM, so all three can import it. SkyView only serves as
 * a probe here, and its one import from three.js is a type.
 */

/** One observation's place on the sky, derived once from its astrometry. */
export interface Footprint {
  readonly image: CatalogImage;
  readonly plane: TanPlane;
  /** Unit vector to the image's middle pixel. */
  readonly center: Vec3;
  /** Angle from the image center to its farthest corner, radians. */
  readonly radius: number;
}

/** The part of a view these questions need. A SkyView is one. */
export interface Viewport {
  /** CSS pixels. */
  width: number;
  height: number;
}

/** Space to keep clear at each edge of the viewport, in CSS pixels. */
export interface Insets {
  top: number;
  right: number;
  bottom: number;
  left: number;
}

const NO_INSETS: Insets = { top: 0, right: 0, bottom: 0, left: 0 };

/**
 * How large an image must look before a view counts as being in it: its
 * radius has to span this share of the viewport's short side. Smaller than
 * that, it is a speck, and its sky label names it. The labels start fading at
 * this size and are gone at twice it (see labelFade). The home view centers
 * between fields at over 100°, so it is never "in" whichever speck sits at
 * its middle.
 */
const MIN_SELECTED_SHARE = 0.08;
/** How much of the viewport a Roman image fills when the view flies to it. */
const IMAGE_FIT = 0.88;
/**
 * The opening view never gets narrower than this, however large the screen.
 * It is also the field a link opens at when it names a center alone.
 */
const MIN_HOME_FOV = DEFAULT_LINK_FOV;
/** How much sky around an image its shortcut shows, as a multiple of the image's diameter. */
const SHORTCUT_MARGIN = 1.15;

function build(image: CatalogImage): Footprint {
  const plane = new TanPlane(image.wcs, image.width, image.height);
  const { center, radius } = plane.bounds();
  return { image, plane, center, radius };
}

/** Every observation's footprint, in catalog order. */
export const FOOTPRINTS: readonly Footprint[] = CATALOG.map(build);

const BY_IMAGE = new Map(FOOTPRINTS.map((footprint) => [footprint.image, footprint]));

/** The footprint of an image. Catalog images reuse the one built at load. */
export function footprintOf(image: CatalogImage): Footprint {
  return BY_IMAGE.get(image) ?? build(image);
}

/**
 * True when an image of this angular radius (radians), under the center of a
 * view of this field (degrees), is large enough to be the selected one.
 *
 * The sky is drawn stereographically: an angle θ from the center lands
 * 2·tan(θ/2) out on the projection plane, and the short side spans
 * 4·tan(fov/4). So the share depends on the field alone, never on the
 * viewport's size, and a shared link means the same on any screen.
 */
function largeEnoughToSelect(radius: number, fov: number): boolean {
  const halfShort = 2 * Math.tan((Math.min(fov, 359) * Math.PI) / 720);
  return Math.tan(radius / 2) / halfShort >= MIN_SELECTED_SHARE;
}

/**
 * The observation a view is in: the first, in catalog order, whose footprint
 * holds the view's center and that is large enough at this field (degrees)
 * to be more than a speck. With no field, or a field of zero or less, only
 * the footprint counts. Like the center, it follows from the camera alone, so
 * restoring a shared camera restores the selection.
 */
export function observationAt(center: Vec3, fov?: number): Footprint | null {
  const sized = fov !== undefined && fov > 0;
  return (
    FOOTPRINTS.find(
      (footprint) => footprint.plane.contains(center) && (!sized || largeEnoughToSelect(footprint.radius, fov)),
    ) ?? null
  );
}

/**
 * How large a field looks in a view, for its sky label. `radius` is the
 * field's radius on screen in CSS pixels. `prominence` runs from 1, while the
 * field is small enough to need its label, down to 0 once it is large enough
 * to speak for itself. The fade starts at the size that selects an
 * observation and ends at twice that.
 */
export function labelFade(footprint: Footprint, view: SkyView): { radius: number; prominence: number } {
  const short = Math.min(view.width, view.height);
  const radius = footprint.radius / Math.max(1e-9, view.pixelAngleAt(footprint.center));
  const start = MIN_SELECTED_SHARE * short;
  const prominence = Math.max(0, Math.min(1, (2 * start - radius) / start));
  return { radius, prominence };
}

/**
 * How many CSS pixels one full-resolution image pixel covers. Measured at the
 * view center when that is inside the image, otherwise at the image's own
 * center, since the projection magnifies toward the edges of a wide view.
 */
export function nativeScale(footprint: Footprint, view: SkyView): number {
  const pixelAngle = footprint.plane.contains(view.forward) ? view.pixelAngle : view.pixelAngleAt(footprint.center);
  return footprint.plane.pixelScale / pixelAngle;
}

/** The field, in degrees, across the short side of a viewport at this scale (pixels per plane unit). */
function fovForScale(viewport: Viewport, scale: number): number {
  return (4 * Math.atan(Math.min(viewport.width, viewport.height) / (4 * scale))) / DEG;
}

/**
 * A view that frames one observation in a viewport: centered on it and just
 * wide enough to hold its whole outline with galactic north up.
 */
export function framingView(footprint: Footprint, viewport: Viewport): ViewState {
  const { plane, image } = footprint;
  const [ra, dec] = vecToRadec(footprint.center);

  // Aim a scratch view at the image and see how far its corners reach on the projection plane.
  const probe = new SkyView();
  probe.set({ ra, dec });
  let halfX = 0;
  let halfY = 0;
  for (const [x, y] of [[0, 0], [image.width, 0], [0, image.height], [image.width, image.height]] as const) {
    const corner = normalize(plane.pixelToWorld(x, y));
    const k = 2 / (1 + dot(corner, probe.forward));
    halfX = Math.max(halfX, Math.abs(k * dot(corner, probe.right)));
    halfY = Math.max(halfY, Math.abs(k * dot(corner, probe.up)));
  }
  const { width, height } = viewport;
  const scale = IMAGE_FIT * Math.min(width / 2 / halfX, height / 2 / halfY);
  return { ra, dec, fov: fovForScale(viewport, scale) };
}

/**
 * The opening view: the widest look at the southern Milky Way that still
 * holds all six Roman fields, from the galactic center on the left to Orion
 * on the right, clear of whatever the interface covers.
 *
 * It is centered on the galactic plane when the fields fit that way, so the
 * Milky Way runs straight and level through the middle of the screen. It
 * only drops south of the plane on screens too short to reach the fields
 * far below it. The field stays between MIN_HOME_FOV and MAX_FOV, so on a
 * very large screen the fields sit nearer the middle than the insets require.
 */
export function homeView(viewport: Viewport, insets: Insets = NO_INSETS): ViewState {
  const { width, height } = viewport;
  const probe = new SkyView();
  let best = { lon: 290, lat: 0, scale: 0, score: -Infinity };
  for (let lat = 0; lat >= -20; lat -= 2) {
    for (let lon = 270; lon <= 310; lon += 1) {
      probe.setGalactic(lon, lat);
      // The largest scale at which every field still lands inside the clear area.
      let scale = Infinity;
      for (const { center } of FOOTPRINTS) {
        const k = 2 / (1 + dot(center, probe.forward));
        const x = k * dot(center, probe.right);
        const y = k * dot(center, probe.up);
        const roomX = width / 2 - (x < 0 ? insets.left : insets.right);
        const roomY = height / 2 - (y > 0 ? insets.top : insets.bottom);
        scale = Math.min(scale, Math.max(1, roomX) / Math.abs(x), Math.max(1, roomY) / Math.abs(y));
      }
      // A small penalty for leaving the plane, so equal fits prefer a level Milky Way.
      const score = scale * (1 + lat / 100);
      if (score > best.score) best = { lon, lat, scale, score };
    }
  }
  const [ra, dec] = vecToRadec(galacticToVec(best.lon, best.lat));
  const fov = fovForScale(viewport, best.scale);
  return { ra, dec, fov: Math.max(MIN_HOME_FOV, Math.min(MAX_FOV, fov)) };
}

/**
 * A view of one observation for a launcher, which has no viewport yet: the
 * field holds the image's widest extent on the short side, so it fits on any
 * screen shape, where framingView can fit it tighter.
 */
export function shortcutView(footprint: Footprint): ViewState {
  const [ra, dec] = vecToRadec(footprint.center);
  return { ra, dec, fov: ((2 * footprint.radius * 180) / Math.PI) * SHORTCUT_MARGIN };
}
