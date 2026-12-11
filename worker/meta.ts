import { ABOUT, viewTitle } from '../shared/brand';
import { comparedLayers } from '../shared/compare';
import { observationAt, stackFor } from '../shared/footprint';
import { readLink } from '../shared/link';
import { formatAngle, formatDec, formatRa, radecToVec } from '../src/sky/coords';

/**
 * Titles and descriptions for link previews. Social crawlers run no script,
 * so the Worker writes these into index.html before it goes out. The rules
 * match the client's (src/app/view-address.ts): an address with no center is
 * the home view, and a view in an observation (observationAt in
 * shared/footprint.ts), among the layers the link has on or the two it
 * compares, stacked in its layer order, is titled after it. A comparison names both sides in the title.
 * The view described is the one the client opens, as readLink in
 * shared/link.ts gives it to both: at the default width when the address
 * names no field, and clamped as a view is.
 *
 * Kept free of Worker globals so the tests can run it under Bun.
 */

export interface PageMeta {
  title: string;
  /** For og:description. The search description stays the About text. */
  description: string;
}

export function pageMeta(search: URLSearchParams): PageMeta {
  const { view, layers, order, compare } = readLink(search);
  if (!view) return { title: viewTitle(true, null, compare), description: ABOUT };

  const { ra, dec, fov } = view;
  const among = compare ? comparedLayers(compare) : layers;
  const image = observationAt(radecToVec(ra, dec), fov, among, stackFor(order))?.image ?? null;
  const place = `RA ${formatRa(ra, 0)}, Dec ${formatDec(dec, 0)}, field ${formatAngle(fov)}. `;
  return {
    title: viewTitle(false, image?.title ?? null, compare),
    description: place + (image ? image.blurb : ABOUT),
  };
}
