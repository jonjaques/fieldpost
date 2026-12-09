import { ABOUT, viewTitle } from '../shared/brand';
import { observationAt } from '../shared/footprint';
import { readLink } from '../shared/link';
import { formatAngle, formatDec, formatRa, radecToVec } from '../src/sky/coords';

/**
 * Titles and descriptions for link previews. Social crawlers run no script,
 * so the Worker writes these into index.html before it goes out. The rules
 * match the client's (src/app/view-address.ts): no coordinates is the home
 * view, and a view in a Roman image (observationAt in shared/footprint.ts) is
 * titled after that image. A link that names no field is checked at the width
 * the client opens it at (readLink in shared/link.ts).
 *
 * Kept free of Worker globals so the tests can run it under Bun.
 */

export interface PageMeta {
  title: string;
  /** For og:description. The search description stays the About text. */
  description: string;
}

export function pageMeta(search: URLSearchParams): PageMeta {
  const { view, named } = readLink(search);
  if (!view) return { title: viewTitle(true, null), description: ABOUT };

  const { ra, dec, fov } = view;
  const image = ra !== undefined && dec !== undefined ? (observationAt(radecToVec(ra, dec), fov)?.image ?? null) : null;
  const where = [
    ra !== undefined && `RA ${formatRa(ra, 0)}`,
    dec !== undefined && `Dec ${formatDec(dec, 0)}`,
    named.fov && fov > 0 && `field ${formatAngle(fov)}`,
  ].filter(Boolean);
  const place = where.length ? `${where.join(', ')}. ` : '';
  return {
    title: viewTitle(false, image?.title ?? null),
    description: place + (image ? image.blurb : ABOUT),
  };
}
