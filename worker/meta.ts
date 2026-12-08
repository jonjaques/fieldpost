import { ABOUT, viewTitle } from '../shared/brand';
import { CATALOG, type CatalogImage } from '../shared/catalog';
import { isHomeView, parseViewParams } from '../shared/view-query';
import { formatAngle, formatDec, formatRa, radecToVec } from '../src/sky/coords';
import { TanPlane } from '../src/sky/wcs';

/**
 * Titles and descriptions for link previews. Social crawlers run no script,
 * so the Worker writes these into index.html before it goes out. The rules
 * match the client's (src/app/viewer.ts): no coordinates is the home view, and
 * a center inside a Roman image titles the view after that image.
 *
 * Kept free of Worker globals so the tests can run it under Bun.
 */

export interface PageMeta {
  title: string;
  /** For og:description. The search description stays the About text. */
  description: string;
}

const FOOTPRINTS = CATALOG.map((image) => ({
  image,
  plane: new TanPlane(image.wcs, image.width, image.height),
}));

/** The Roman image whose footprint holds this position, if any. */
export function imageAt(ra: number, dec: number): CatalogImage | null {
  const direction = radecToVec(ra, dec);
  return FOOTPRINTS.find(({ plane }) => plane.contains(direction))?.image ?? null;
}

export function pageMeta(search: URLSearchParams): PageMeta {
  const view = parseViewParams(search);
  if (isHomeView(view)) return { title: viewTitle(true, null), description: ABOUT };

  const { ra, fov } = view;
  const dec = view.dec === undefined ? undefined : Math.max(-90, Math.min(90, view.dec));
  const image = ra !== undefined && dec !== undefined ? imageAt(ra, dec) : null;
  const where = [
    ra !== undefined && `RA ${formatRa(ra, 0)}`,
    dec !== undefined && `Dec ${formatDec(dec, 0)}`,
    fov !== undefined && fov > 0 && `field ${formatAngle(fov)}`,
  ].filter(Boolean);
  const place = where.length ? `${where.join(', ')}. ` : '';
  return {
    title: viewTitle(false, image?.title ?? null),
    description: place + (image ? image.blurb : ABOUT),
  };
}
