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

import type { ViewState } from '../src/viewer/view';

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

/**
 * The view a link opens on. The field is always there, DEFAULT_LINK_FOV when
 * the link names none. A missing ra or dec keeps that part of whatever view
 * is current, as SkyView.set does.
 */
export interface LinkView {
  ra?: number;
  dec?: number;
  fov: number;
}

export interface Link {
  /** The view to open, or null for the home view: the address names none of ra, dec and fov. */
  view: LinkView | null;
  /** Which parts of the camera the address named. The Worker describes only these. */
  named: { ra: boolean; dec: boolean; fov: boolean };
  /**
   * The backdrop's id, DEFAULT_BACKDROP_ID when the address names none. An
   * unknown id is passed through: the client's survey list decides what it
   * falls back to.
   */
  backdrop: string;
}

/**
 * Read an address's query string. Blank and non-numeric coordinates count as
 * absent, other parameters are ignored, and dec is clamped to ±90°. Any
 * address reads without error.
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
  const rawDec = number('dec');
  const fov = number('fov');
  const dec = rawDec === undefined ? undefined : Math.max(-90, Math.min(90, rawDec));
  const named = { ra: ra !== undefined, dec: dec !== undefined, fov: fov !== undefined };

  let view: LinkView | null = null;
  if (named.ra || named.dec || named.fov) {
    view = { fov: fov ?? DEFAULT_LINK_FOV };
    if (ra !== undefined) view.ra = ra;
    if (dec !== undefined) view.dec = dec;
  }
  return { view, named, backdrop: params.get('bg') || DEFAULT_BACKDROP_ID };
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
