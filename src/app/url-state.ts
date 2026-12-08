import { DEFAULT_SURVEY_ID } from '../viewer/surveys';
import type { ViewState } from '../viewer/view';

/**
 * The shareable part of the app's state lives in the query string:
 *
 *   ?ra=83.8186&dec=-5.3897&fov=0.25            a place and a zoom
 *   &bg=dss2                                     backdrop, when not the default
 *
 * The place is in equatorial degrees (ICRS), the coordinates every catalog and
 * every other sky viewer understands, even though the view itself is oriented
 * to the galaxy.
 *
 * A query string rather than a hash, so the Worker can see it later (for link
 * previews, say) without the format changing.
 */
export interface UrlState {
  view: Partial<ViewState>;
  surveyId: string | null;
}

export function parseUrl(search: string): UrlState {
  const params = new URLSearchParams(search);
  const number = (name: string): number | undefined => {
    const raw = params.get(name);
    if (raw === null || raw.trim() === '') return undefined;
    const value = Number(raw);
    return Number.isFinite(value) ? value : undefined;
  };
  const view: Partial<ViewState> = {};
  const ra = number('ra');
  const dec = number('dec');
  const fov = number('fov');
  if (ra !== undefined) view.ra = ra;
  if (dec !== undefined) view.dec = dec;
  if (fov !== undefined) view.fov = fov;
  return { view, surveyId: params.get('bg') };
}

/** Enough decimal places that the link reproduces the view to a fraction of a screen pixel. */
function positionDecimals(fov: number): number {
  return Math.max(3, Math.min(8, Math.ceil(3.5 - Math.log10(fov))));
}

/**
 * The query string for a view, or an empty string when there is nothing to
 * say. Pass null for the home view: it is refitted to every viewport, so it
 * has no coordinates of its own and its address names at most a backdrop.
 */
export function formatUrl(view: ViewState | null, surveyId: string): string {
  const params = new URLSearchParams();
  if (view) {
    const decimals = positionDecimals(view.fov);
    params.set('ra', trim(view.ra.toFixed(decimals)));
    params.set('dec', trim(view.dec.toFixed(decimals)));
    params.set('fov', trim(Number(view.fov.toPrecision(4)).toString()));
  }
  if (surveyId !== DEFAULT_SURVEY_ID) params.set('bg', surveyId);
  const query = params.toString();
  return query ? `?${query}` : '';
}

function trim(value: string): string {
  return value.includes('.') ? value.replace(/0+$/, '').replace(/\.$/, '') : value;
}
