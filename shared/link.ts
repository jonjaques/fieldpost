/**
 * A shared link, read and written. The shareable part of the app's state
 * lives in the query string:
 *
 *   ?ra=83.8186&dec=-5.3897&fov=0.25            a place and a zoom
 *   &bg=dss2                                     backdrop, when not the default
 *   &layers=roman,webb                           the layers on, when not all of them
 *   &order=hubble,webb,roman                     the layer order, bottom to top, when not the default
 *   &cmp=hubble,roman                            the two layers compared, left then right
 *   &mode=fade                                   how they are compared, when not with the divider
 *   &split=40                                    the divider's place or the fade's amount, when not 50
 *
 * The place is in equatorial degrees (ICRS), the coordinates every catalog and
 * every other sky viewer understands, even though the view itself is oriented
 * to the galaxy. The field of view spans the viewport's shorter side, so a
 * link opened on a screen of another shape keeps its center and that width.
 *
 * The selected observation is not written: it follows from the center, the
 * field, the layer order and the switched-on layers, or the two compared
 * (observationAt in shared/footprint.ts), so restoring the camera and the
 * layers restores the selection with them.
 *
 * The order is a parameter of its own rather than the order `layers` lists
 * them in, so it keeps the place of a layer that is switched off, and every
 * `layers` written before layers could be reordered still reads as it did.
 *
 * A query string rather than a hash, so the Worker can read it to title link
 * previews (worker/meta.ts). The client, the Worker and the app shortcuts all
 * go through this module, so they read and write an address the same way.
 */

import { clampFov, type ViewState } from '../src/viewer/view';
import { CATALOG_LAYERS } from './catalog';
import { clampSplit, DEFAULT_SPLIT, isCompareMode, type Comparison } from './compare';
import {
  ALL_LAYERS,
  allLayersOn,
  DEFAULT_ORDER,
  isLayerId,
  LAYER_IDS,
  layerOrder,
  sameOrder,
  type LayerId,
  type LayerOrder,
  type LayerSet,
} from './layers';

/** The backdrop a link opens on when it names none. Never written into a link. */
export const DEFAULT_BACKDROP_ID = '2mass';

/**
 * The field, in degrees, for an address that names a center but no field.
 * The client opens such a link at this width and the Worker titles its
 * preview as if it had, so the two agree on which image, if any, it is in.
 * It matches the narrowest home view (MIN_HOME_FOV in shared/footprint.ts):
 * a center alone is a place to look from afar, not a close-up.
 */
export const DEFAULT_LINK_FOV = 100;

/** What a link says about a view. writeLink writes one and readLink reads it back. */
export interface LinkState {
  /**
   * The view to open, or null for the home view. An address names a view when
   * it names a center, both ra and dec. The field is DEFAULT_LINK_FOV when
   * the address names none. dec and fov are already within what a SkyView
   * shows, so the client and the Worker judge the same view.
   */
  view: ViewState | null;
  /**
   * The backdrop's id, DEFAULT_BACKDROP_ID when the address names none. An
   * unknown id is passed through: the client's survey list decides what it
   * falls back to.
   */
  backdrop: string;
  /**
   * The layers switched on. Every layer when the address names none, as every
   * link did before layers. While comparing, these are the layers the plain
   * view goes back to once the comparison ends.
   */
  layers: LayerSet;
  /**
   * The layer order, bottom to top, with every layer in it. DEFAULT_ORDER
   * when the address names none, as every link did before the order could
   * change. While comparing, it is the plain view's, as `layers` is.
   */
  order: LayerOrder;
  /** The comparison to open, or null for the plain view. Every link from before compare names none. */
  compare: Comparison | null;
}

/** A link as read from an address. */
export interface Link extends LinkState {
  /**
   * True when the address asks for a comparison that cannot be shown: one
   * that names a layer the catalog does not have, or does not name two
   * different layers. `compare` is then null, and the page opens the plain
   * view and says why.
   */
  compareRefused: boolean;
}

/** How a link writes "every layer off", since leaving the parameter out means every layer on. */
const NO_LAYERS = 'none';

/**
 * Read an address's query string. Blank and non-numeric values count as
 * absent, and other parameters are ignored. A center takes both ra and dec.
 * One without the other, or a field alone, names no place to open, so that
 * address is the home view's: nothing the reader lacks is filled in from
 * whatever view happens to be current. dec is clamped to ±90° and the field
 * to the widest and narrowest a view goes. Any address reads without error.
 */
export function readLink(search: string | URLSearchParams): Link {
  const params = new URLSearchParams(search);
  const number = (name: string): number | undefined => {
    const raw = params.get(name);
    if (raw === null || raw.trim() === '') return undefined;
    const value = Number(raw);
    return Number.isFinite(value) ? value : undefined;
  };
  const ra = number('ra');
  const dec = number('dec');
  const fov = number('fov');

  let view: ViewState | null = null;
  if (ra !== undefined && dec !== undefined) {
    view = { ra, dec: Math.max(-90, Math.min(90, dec)), fov: clampFov(fov ?? DEFAULT_LINK_FOV) };
  }
  const { compare, refused } = readComparison(params, number('split'));
  return {
    view,
    backdrop: params.get('bg') || DEFAULT_BACKDROP_ID,
    layers: readLayers(params.get('layers')),
    order: readOrder(params.get('order')),
    compare,
    compareRefused: refused,
  };
}

/**
 * The comparison an address asks for. `cmp` names two different layers from
 * the catalog, left then right, comma-separated and read without regard to
 * case or spaces. Anything else in `cmp` is refused rather than guessed at.
 * A blank or missing `cmp` asks for nothing, and so do `mode` and `split`
 * without it. An unknown `mode` reads as the divider, so a mode from a later
 * version still compares. `split` is rounded to a whole percent and kept
 * within 0 to 100, and is 50 when missing.
 */
function readComparison(
  params: URLSearchParams,
  split: number | undefined,
): { compare: Comparison | null; refused: boolean } {
  const raw = params.get('cmp');
  if (raw === null || raw.trim() === '') return { compare: null, refused: false };
  const words = raw.split(',').map((word) => word.trim().toLowerCase());
  const [left = '', right = ''] = words;
  if (words.length !== 2 || !isCatalogLayer(left) || !isCatalogLayer(right) || left === right) {
    return { compare: null, refused: true };
  }
  const mode = params.get('mode')?.trim().toLowerCase() ?? '';
  return {
    compare: {
      left,
      right,
      mode: isCompareMode(mode) ? mode : 'divider',
      split: split === undefined ? DEFAULT_SPLIT : clampSplit(Math.round(split)),
    },
    refused: false,
  };
}

/** True when `value` names a layer that holds observations. A link may compare only those. */
function isCatalogLayer(value: string): value is LayerId {
  return isLayerId(value) && CATALOG_LAYERS.includes(value);
}

/**
 * The layers a `layers` value switches on. Ids are comma-separated and read
 * without regard to case or spaces, and unknown ones are ignored. "none"
 * alone switches every layer off. Anything that names no known layer, a blank
 * value included, reads as every layer on: a link from a later version that
 * names only layers this one lacks should still show the sky, not an empty one.
 */
function readLayers(raw: string | null): LayerSet {
  if (raw === null) return ALL_LAYERS;
  const words = raw.split(',').map((word) => word.trim().toLowerCase());
  if (words.length === 1 && words[0] === NO_LAYERS) return new Set();
  const ids = words.filter(isLayerId);
  return ids.length > 0 ? new Set<LayerId>(ids) : ALL_LAYERS;
}

/**
 * The layer order an `order` value names, bottom to top, comma-separated and
 * read without regard to case or spaces (layerOrder). Unknown ids are
 * ignored, and layers it leaves out go under the ones it names. A missing or
 * blank value is the default order.
 */
function readOrder(raw: string | null): LayerOrder {
  if (raw === null) return DEFAULT_ORDER;
  return layerOrder(raw.split(',').map((word) => word.trim().toLowerCase()));
}

/**
 * The query string for a view, with its leading `?`, or an empty string when
 * there is nothing to say. Anything left out of `state` takes the value a
 * link that names nothing opens with. A null `view` is the home view: it is
 * refitted to every viewport, so it has no coordinates of its own and its
 * address names at most a backdrop, layers and a comparison. The default
 * backdrop is left out, and so are the layers when every one is on, and the
 * order when it is the default.
 *
 * Positions carry enough decimals, by the field, to reopen the view within a
 * fraction of a screen pixel. The field keeps four significant digits. Layers
 * are written in the default order, joined by plain commas, or as "none".
 * The order is written bottom to top, every layer named.
 *
 * A comparison writes its two layers left then right. Its mode is left out
 * for the divider, and its split, rounded to a whole percent, is left out at
 * 50 and in blink, which does not use it. Nothing says whether blink was
 * playing: a link never opens playing.
 */
export function writeLink(state: Partial<LinkState> = {}): string {
  const {
    view = null,
    backdrop = DEFAULT_BACKDROP_ID,
    layers = ALL_LAYERS,
    order = DEFAULT_ORDER,
    compare = null,
  } = state;
  const params = new URLSearchParams();
  if (view) {
    const decimals = positionDecimals(view.fov);
    params.set('ra', trim(view.ra.toFixed(decimals)));
    params.set('dec', trim(view.dec.toFixed(decimals)));
    params.set('fov', trim(Number(view.fov.toPrecision(4)).toString()));
  }
  if (backdrop !== DEFAULT_BACKDROP_ID) params.set('bg', backdrop);
  if (!allLayersOn(layers)) {
    params.set('layers', layers.size > 0 ? LAYER_IDS.filter((id) => layers.has(id)).join(',') : NO_LAYERS);
  }
  if (!sameOrder(order, DEFAULT_ORDER)) params.set('order', order.join(','));
  if (compare) {
    params.set('cmp', `${compare.left},${compare.right}`);
    if (compare.mode !== 'divider') params.set('mode', compare.mode);
    const split = clampSplit(Math.round(compare.split));
    if (compare.mode !== 'blink' && split !== DEFAULT_SPLIT) params.set('split', String(split));
  }
  // URLSearchParams escapes the commas, which a query string may carry as they are.
  const query = params.toString().replaceAll('%2C', ',');
  return query ? `?${query}` : '';
}

function positionDecimals(fov: number): number {
  return Math.max(3, Math.min(8, Math.ceil(3.5 - Math.log10(fov))));
}

function trim(value: string): string {
  return value.includes('.') ? value.replace(/0+$/, '').replace(/\.$/, '') : value;
}
