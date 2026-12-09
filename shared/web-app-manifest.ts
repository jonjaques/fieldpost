import { FOOTPRINTS, shortcutView } from './footprint';
import { DEFAULT_BACKDROP_ID, writeLink } from './link';

export interface ManifestShortcut {
  name: string;
  description: string;
  url: string;
  icons: { src: string; sizes: string; type: string }[];
}

/**
 * One app shortcut per Roman image, for the long-press menu of the installed
 * app. Each opens a shared-link view framing that image, so it works like any
 * other link, written the same way (see shortcutView in shared/footprint.ts).
 * Hubble and Webb images get none: launchers show only a handful, and Roman
 * is what Fieldpost is for. A shortcut names no layers, so it opens with all on.
 */
export function catalogShortcuts(): ManifestShortcut[] {
  return FOOTPRINTS.filter((footprint) => footprint.image.layer === 'roman').map((footprint) => {
    const { image } = footprint;
    return {
      name: image.title,
      description: image.blurb,
      url: `/${writeLink(shortcutView(footprint), DEFAULT_BACKDROP_ID)}`,
      icons: [{ src: '/pwa-192x192.png', sizes: '192x192', type: 'image/png' }],
    };
  });
}
