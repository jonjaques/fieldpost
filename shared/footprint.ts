import { DEG, dot, galacticToVec, normalize, vecToRadec, type Vec3 } from '../src/sky/coords';
import { TanPlane } from '../src/sky/wcs';
import { MAX_FOV, SkyView, type ViewState } from '../src/viewer/view';
import { CATALOG, type CatalogImage } from './catalog';
import { ALL_LAYERS, DEFAULT_ORDER, layerRank, sameOrder, withLayerAt, type LayerOrder, type LayerSet } from './layers';
import { DEFAULT_LINK_FOV } from './link';

/**
 * Where each observation sits on the sky, and the questions the client, the
 * Worker and the build ask about it: which observation a view is in, which
 * one is drawn over which, how prominent one looks, and which views frame one
 * or all of them.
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
  /** Sky the image's rectangle covers, in steradians. Close enough for ordering by size. */
  readonly area: number;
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
/**
 * How large an observation drawn over another must look before it takes the
 * selection from the one under it: its radius has to span this share of the
 * short side. A view that frames an observation (framingView) shows it at 44%
 * or more on any screen, while the images nested inside the ones in the
 * catalog stay at 23% or less. So picking an observation in the panel selects
 * it, rather than whichever smaller image sits over its middle. Zoom in on that
 * smaller image and it takes over once it fills most of the screen. A larger
 * image drawn over the one picked would still take it, so a pick raises its
 * layer over that one first (orderShowing).
 */
const MIN_STACKED_SHARE = 0.3;
/** How much of the viewport an image fills when the view flies to it. */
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
  // Every image here spans a few degrees at most, where the tangent plane's
  // stretch is a fraction of a percent: pixel count times pixel area will do.
  const area = image.width * image.height * plane.pixelScale ** 2;
  return { image, plane, center, radius, area };
}

/** Every observation's footprint, in catalog order. */
export const FOOTPRINTS: readonly Footprint[] = CATALOG.map(build);

const BY_IMAGE = new Map(FOOTPRINTS.map((footprint) => [footprint.image, footprint]));

/** The footprint of an image. Catalog images reuse the one built at load. */
export function footprintOf(image: CatalogImage): Footprint {
  return BY_IMAGE.get(image) ?? build(image);
}

/**
 * The stacking rule, bottom to top: by layer first, in the layer order (Roman,
 * Hubble, Webb unless the visitor reorders them), then the larger footprint
 * under the smaller, then by id so the order never depends on how the list
 * came. Where two observations overlap, the higher one is drawn over the
 * other and is the one a view selects. The renderer orders tiles by it
 * (src/viewer/draw-order.ts) and observationAt reads it.
 */
export function stackOrder(footprints: readonly Footprint[], order: LayerOrder = DEFAULT_ORDER): Footprint[] {
  return [...footprints].sort(
    (a, b) =>
      layerRank(a.image.layer, order) - layerRank(b.image.layer, order) ||
      b.area - a.area ||
      (a.image.id < b.image.id ? -1 : a.image.id > b.image.id ? 1 : 0),
  );
}

/** Every observation's footprint, bottom to top, in the default layer order (see stackOrder). */
export const STACK: readonly Footprint[] = stackOrder(FOOTPRINTS);

/** The catalog's stacks, by layer order, with each footprint's place in it. There are six orders at most. */
const STACKS = new Map<string, { stack: readonly Footprint[]; index: Map<Footprint, number> }>();

function stacked(order: LayerOrder) {
  const key = order.join(',');
  let entry = STACKS.get(key);
  if (!entry) {
    const stack = sameOrder(order, DEFAULT_ORDER) ? STACK : stackOrder(FOOTPRINTS, order);
    entry = { stack, index: new Map(stack.map((footprint, index) => [footprint, index])) };
    STACKS.set(key, entry);
  }
  return entry;
}

/**
 * Every observation's footprint, bottom to top, in this layer order: STACK
 * for the default one. The same array every time for the same order, so
 * pass it to observationAt as often as a frame needs.
 */
export function stackFor(order: LayerOrder): readonly Footprint[] {
  return stacked(order).stack;
}

/**
 * A footprint's place in the stack for this layer order, 0 at the bottom. A
 * footprint outside the catalog counts as the bottom.
 */
export function stackIndex(footprint: Footprint, order: LayerOrder = DEFAULT_ORDER): number {
  return stacked(order).index.get(footprint) ?? 0;
}

/**
 * The share of the viewport's short side that an image of this angular radius
 * (radians) spans, in a view of this field (degrees).
 *
 * The sky is drawn stereographically: an angle θ from the center lands
 * 2·tan(θ/2) out on the projection plane, and the short side spans
 * 4·tan(fov/4). So the share depends on the field alone, never on the
 * viewport's size, and a shared link means the same on any screen.
 */
function shareOfShortSide(radius: number, fov: number): number {
  const halfShort = 2 * Math.tan((Math.min(fov, 359) * Math.PI) / 720);
  return Math.tan(radius / 2) / halfShort;
}

/**
 * The observation a view is in, among those in switched-on layers whose
 * footprint holds the view's center: the topmost, by the stacking rule
 * (stackOrder), that looks large at this field (degrees), with its radius
 * spanning MIN_STACKED_SHARE of the short side. Failing that, the lowest that
 * is more than a speck (MIN_SELECTED_SHARE). So a smaller image drawn over
 * the middle of a larger one does not take the selection until the visitor
 * zooms in on it, and a speck never does. With no field, or a field of zero or
 * less, only the footprint counts and the topmost wins.
 *
 * Like the center, it follows from the camera, the layers and their order
 * alone, all of which a link carries, so restoring a shared link restores the
 * selection. `stack` is bottom to top: the catalog's in the visitor's layer
 * order (stackFor), STACK by default, or a test's own.
 */
export function observationAt(
  center: Vec3,
  fov?: number,
  layers: LayerSet = ALL_LAYERS,
  stack: readonly Footprint[] = STACK,
): Footprint | null {
  const sized = fov !== undefined && fov > 0;
  let lowest: Footprint | null = null;
  for (let i = stack.length - 1; i >= 0; i--) {
    const footprint = stack[i]!;
    if (!layers.has(footprint.image.layer) || !footprint.plane.contains(center)) continue;
    if (!sized) return footprint;
    const share = shareOfShortSide(footprint.radius, fov);
    if (share >= MIN_STACKED_SHARE) return footprint;
    if (share >= MIN_SELECTED_SHARE) lowest = footprint;
  }
  return lowest;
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

/** For each stack, each footprint's holders: larger footprints that hold its center. They never change. */
const HOLDERS = new WeakMap<readonly Footprint[], Map<Footprint, Footprint[]>>();

function holdersOf(footprint: Footprint, stack: readonly Footprint[]): Footprint[] {
  let byFootprint = HOLDERS.get(stack);
  if (!byFootprint) HOLDERS.set(stack, (byFootprint = new Map()));
  let holders = byFootprint.get(footprint);
  if (!holders) {
    holders = stack.filter(
      (other) => other !== footprint && other.area > footprint.area && other.plane.contains(footprint.center),
    );
    byFootprint.set(footprint, holders);
  }
  return holders;
}

/**
 * Whether one of two observations lies inside the other: the smaller one's
 * center is in the larger one's footprint. The smaller one's sky label waits
 * for the larger one's to fade (skyLabel), so the two are never both clear:
 * their prominences add up to 1 at most. `stack` is the catalog's unless a
 * test passes its own.
 */
export function nested(a: Footprint, b: Footprint, stack: readonly Footprint[] = STACK): boolean {
  return holdersOf(a, stack).includes(b) || holdersOf(b, stack).includes(a);
}

/**
 * A field's sky label as the visitor sees it, with layers: labelFade, held
 * back by nesting. A label in a switched-off layer is gone. A label whose
 * center lies inside a larger, switched-on observation waits for that
 * observation's own label to fade, and fades in as it fades out.
 *
 * With 22 observations, most of them inside Roman's six fields, the home view
 * would otherwise stack a dozen names on the galactic center and Orion.
 * Instead it shows Roman's six, and the Hubble and Webb names inside a field
 * appear as the visitor zooms in far enough for that field to speak for
 * itself. `stack` is the catalog's unless a test passes its own.
 */
export function skyLabel(
  footprint: Footprint,
  view: SkyView,
  layers: LayerSet = ALL_LAYERS,
  stack: readonly Footprint[] = STACK,
): { radius: number; prominence: number } {
  const own = labelFade(footprint, view);
  if (!layers.has(footprint.image.layer)) return { radius: own.radius, prominence: 0 };
  let prominence = own.prominence;
  for (const holder of holdersOf(footprint, stack)) {
    if (prominence === 0) break;
    if (layers.has(holder.image.layer)) prominence *= 1 - labelFade(holder, view).prominence;
  }
  return { radius: own.radius, prominence };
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
 * The layer order a flight to `footprint` lands in, so that the view framing
 * it (framingView) selects it: `order` itself when it already does, or else
 * `order` with the footprint's layer moved to the top. A larger image from a
 * layer above, drawn over the middle of the one picked, would otherwise hide
 * it and take the selection, as Webb's Cosmic Cliffs does to nine tenths of
 * Hubble's NGC 3324. Moved to the top, only images of its own layer lie over
 * it, and those are smaller (stackOrder), too small at that field to take it.
 *
 * @param layers The layers drawn, the footprint's own among them.
 */
export function orderShowing(footprint: Footprint, viewport: Viewport, layers: LayerSet, order: LayerOrder): LayerOrder {
  const { fov } = framingView(footprint, viewport);
  if (observationAt(footprint.center, fov, layers, stackFor(order)) === footprint) return order;
  return withLayerAt(order, footprint.image.layer, order.length);
}

/**
 * The opening view: the widest look at the southern Milky Way that still
 * holds all six Roman fields, from the galactic center on the left to Orion
 * on the right, clear of whatever the interface covers.
 *
 * Only the Roman layer counts, so an observation from another telescope,
 * wherever it lies, never moves home. `footprints` is the catalog's unless a
 * test passes its own.
 *
 * It is centered on the galactic plane when the fields fit that way, so the
 * Milky Way runs straight and level through the middle of the screen. It
 * only drops south of the plane on screens too short to reach the fields
 * far below it. The field stays between MIN_HOME_FOV and MAX_FOV, so on a
 * very large screen the fields sit nearer the middle than the insets require.
 */
export function homeView(
  viewport: Viewport,
  insets: Insets = NO_INSETS,
  footprints: readonly Footprint[] = FOOTPRINTS,
): ViewState {
  const { width, height } = viewport;
  const fields = footprints.filter((footprint) => footprint.image.layer === 'roman');
  const probe = new SkyView();
  let best = { lon: 290, lat: 0, scale: 0, score: -Infinity };
  for (let lat = 0; lat >= -20; lat -= 2) {
    for (let lon = 270; lon <= 310; lon += 1) {
      probe.setGalactic(lon, lat);
      // The largest scale at which every field still lands inside the clear area.
      let scale = Infinity;
      for (const { center } of fields) {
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
