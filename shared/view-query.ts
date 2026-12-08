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
 * It matches the narrowest home view (MIN_HOME_FOV in src/viewer/engine.ts):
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

/**
 * How large an image must look before a view counts as being in it: its
 * radius has to span this share of the viewport's short side. Smaller than
 * that, it is a speck, and its sky label names it (src/app/SkyLabels.tsx
 * starts fading labels at this same size). The home view centers between
 * fields at over 100°, so it is never "in" whichever speck sits at its middle.
 */
export const MIN_SELECTED_SHARE = 0.08;

/**
 * True when an image of this angular radius (radians), under the center of a
 * view of this field (degrees), is large enough to be the selected one.
 *
 * The sky is drawn stereographically: an angle θ from the center lands
 * 2·tan(θ/2) out on the projection plane, and the short side spans
 * 4·tan(fov/4). So the share depends on the field alone, never on the
 * viewport's size, and a shared link means the same on any screen.
 */
export function largeEnoughToSelect(radius: number, fov: number): boolean {
  const halfShort = 2 * Math.tan((Math.min(fov, 359) * Math.PI) / 720);
  return Math.tan(radius / 2) / halfShort >= MIN_SELECTED_SHARE;
}
