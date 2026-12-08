import { vecToRadec } from '../src/sky/coords';
import { TanPlane } from '../src/sky/wcs';
import { CATALOG } from './catalog';

/** How much sky around an image its shortcut shows, as a multiple of the image's diameter. */
const SHORTCUT_MARGIN = 1.15;

export interface ManifestShortcut {
  name: string;
  description: string;
  url: string;
  icons: { src: string; sizes: string; type: string }[];
}

/**
 * One app shortcut per Roman image, for the long-press menu of the installed
 * app. Each opens a shared-link view framing that image, so it works like any
 * other link. A launcher has no viewport yet, so the field is sized to hold
 * the image's widest extent on the short side, where the client's own framing
 * (SkyEngine.viewForImage) can fit it tighter.
 */
export function catalogShortcuts(): ManifestShortcut[] {
  return CATALOG.map((image) => {
    const { center, radius } = new TanPlane(image.wcs, image.width, image.height).bounds();
    const [ra, dec] = vecToRadec(center);
    const fov = ((2 * radius * 180) / Math.PI) * SHORTCUT_MARGIN;
    const query = new URLSearchParams({
      ra: ra.toFixed(4),
      dec: dec.toFixed(4),
      fov: Number(fov.toPrecision(3)).toString(),
    });
    return {
      name: image.title,
      description: image.blurb,
      url: `/?${query}`,
      icons: [{ src: '/pwa-192x192.png', sizes: '192x192', type: 'image/png' }],
    };
  });
}
