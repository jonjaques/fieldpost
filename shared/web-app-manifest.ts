import { FOOTPRINTS, shortcutView } from './footprint';

export interface ManifestShortcut {
  name: string;
  description: string;
  url: string;
  icons: { src: string; sizes: string; type: string }[];
}

/**
 * One app shortcut per Roman image, for the long-press menu of the installed
 * app. Each opens a shared-link view framing that image, so it works like any
 * other link (see shortcutView in shared/footprint.ts).
 */
export function catalogShortcuts(): ManifestShortcut[] {
  return FOOTPRINTS.map((footprint) => {
    const { image } = footprint;
    const { ra, dec, fov } = shortcutView(footprint);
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
