/**
 * A shared link, read and written. The shareable part of the app's state
 * lives in the query string:
 *
 *   ?ra=83.8186&dec=-5.3897&fov=0.25            a place and a zoom
 *   &bg=dss2                                     backdrop, when not the default
 *
 * The place is in equatorial degrees (ICRS), the coordinates every catalog and
 * every other sky viewer understands, even though the view itself is oriented
 * to the galaxy. The field of view spans the viewport's shorter side, so a
 * link opened on a screen of another shape keeps its center and that width.
 *
 * The selected observation is not written: it is whichever image the center
 * falls in (observationAt in shared/footprint.ts), so restoring the camera
 * restores the selection with it.
 *
 * A query string rather than a hash, so the Worker can read it to title link
 * previews (worker/meta.ts). The client, the Worker and the app shortcuts all
 * go through this module, so they read and write an address the same way.
 */

import { clampFov, type ViewState } from '../src/viewer/view';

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

export interface Link {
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
}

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
  return { view, backdrop: params.get('bg') || DEFAULT_BACKDROP_ID };
}

/**
 * The query string for a view, with its leading `?`, or an empty string when
 * there is nothing to say. Pass null for the home view: it is refitted to
 * every viewport, so it has no coordinates of its own and its address names
 * at most a backdrop. The default backdrop is left out.
 *
 * Positions carry enough decimals, by the field, to reopen the view within a
 * fraction of a screen pixel. The field keeps four significant digits.
 */
export function writeLink(view: ViewState | null, backdrop: string): string {
  const params = new URLSearchParams();
  if (view) {
    const decimals = positionDecimals(view.fov);
    params.set('ra', trim(view.ra.toFixed(decimals)));
    params.set('dec', trim(view.dec.toFixed(decimals)));
    params.set('fov', trim(Number(view.fov.toPrecision(4)).toString()));
  }
  if (backdrop !== DEFAULT_BACKDROP_ID) params.set('bg', backdrop);
  const query = params.toString();
  return query ? `?${query}` : '';
}

function positionDecimals(fov: number): number {
  return Math.max(3, Math.min(8, Math.ceil(3.5 - Math.log10(fov))));
}

function trim(value: string): string {
  return value.includes('.') ? value.replace(/0+$/, '').replace(/\.$/, '') : value;
}
