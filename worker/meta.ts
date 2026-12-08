import { ABOUT, viewTitle } from '../shared/brand';
import { observationAt } from '../shared/footprint';
import { isHomeView, linkView, parseViewParams } from '../shared/view-query';
import { formatAngle, formatDec, formatRa, radecToVec } from '../src/sky/coords';

/**
 * Titles and descriptions for link previews. Social crawlers run no script,
 * so the Worker writes these into index.html before it goes out. The rules
 * match the client's (src/app/viewer.ts): no coordinates is the home view, and
 * a view in a Roman image (observationAt in shared/footprint.ts) is titled
 * after that image. Links pass through linkView first, so one that names no
 * field is checked at the width the client opens it at.
 *
 * Kept free of Worker globals so the tests can run it under Bun.
 */

export interface PageMeta {
  title: string;
  /** For og:description. The search description stays the About text. */
  description: string;
}

export function pageMeta(search: URLSearchParams): PageMeta {
  const view = parseViewParams(search);
  if (isHomeView(view)) return { title: viewTitle(true, null), description: ABOUT };

  const { ra, fov } = view;
  const dec = view.dec === undefined ? undefined : Math.max(-90, Math.min(90, view.dec));
  const image =
    ra !== undefined && dec !== undefined ? (observationAt(radecToVec(ra, dec), linkView(view).fov)?.image ?? null) : null;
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
