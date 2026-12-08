/**
 * The camera part of a shared address, `?ra=&dec=&fov=`, in ICRS degrees.
 * Read by the client to restore a view and by the Worker to title its link
 * preview, so both understand an address the same way.
 *
 * The field of view spans the shorter side of the viewport. A link opened on
 * a screen of another shape keeps its center and that short-side width.
 */
export interface ViewParams {
  ra?: number;
  dec?: number;
  fov?: number;
}

export function parseViewParams(params: URLSearchParams): ViewParams {
  const number = (name: string): number | undefined => {
    const raw = params.get(name);
    if (raw === null || raw.trim() === '') return undefined;
    const value = Number(raw);
    return Number.isFinite(value) ? value : undefined;
  };
  const view: ViewParams = {};
  const ra = number('ra');
  const dec = number('dec');
  const fov = number('fov');
  if (ra !== undefined) view.ra = ra;
  if (dec !== undefined) view.dec = dec;
  if (fov !== undefined) view.fov = fov;
  return view;
}

/**
 * The field, in degrees, for an address that names a center but no field.
 * The client opens such a link at this width and the Worker titles its
 * preview as if it had, so the two agree on which image, if any, it is in.
 * It matches the narrowest home view (MIN_HOME_FOV in shared/footprint.ts):
 * a center alone is a place to look from afar, not a close-up.
 */
export const DEFAULT_LINK_FOV = 100;

/** The view a link opens on: its own camera, with DEFAULT_LINK_FOV when it names no field. */
export function linkView(view: ViewParams): ViewParams {
  return view.fov === undefined ? { ...view, fov: DEFAULT_LINK_FOV } : view;
}

/** True when an address names no part of the camera, and so opens on the home view. */
export function isHomeView(view: ViewParams): boolean {
  return view.ra === undefined && view.dec === undefined && view.fov === undefined;
}
