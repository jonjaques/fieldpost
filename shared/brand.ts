/**
 * Fieldpost's approved copy, from the brand kit (docs/brand.md). Shared by the
 * client, which retitles the page as the view changes, and the Worker, which
 * writes the same titles into link previews for crawlers that run no script.
 */

import type { Comparison, CompareMode, Side } from './compare';
import type { LayerId } from './layers';

export const BRAND_NAME = 'Fieldpost';

/** Use verbatim: in About and on the brand-level share card. */
export const DESCRIPTOR = 'A sky atlas for the Nancy Grace Roman Space Telescope';

/** The About and search description. */
export const ABOUT =
  'Explore images from the Nancy Grace Roman Space Telescope in the context of the full sky. Zoom in and share a link to the exact view.';

/** The collection shown under the lockup. */
export const COLLECTION = 'Roman · First images';

export const RELEASE_DATE = '7 December 2026';

/**
 * Required by PRODUCT.md: Fieldpost never presents itself as an official
 * product. ESA's license also asks that nothing suggest its endorsement.
 */
export const INDEPENDENCE = 'Fieldpost is an independent project, not affiliated with NASA, STScI or ESA.';

/** What the panel, the sky labels and the attribution call each layer. */
export const LAYER_NAME: Record<LayerId, string> = {
  roman: 'Roman',
  hubble: 'Hubble',
  webb: 'Webb',
};

/** The link from an observation's details to its source page, by layer. */
export const SOURCE_LINK: Record<LayerId, string> = {
  roman: 'Caption and downloads at NASA',
  hubble: 'Caption and downloads at ESA/Hubble',
  webb: 'Caption and downloads at ESA/Webb',
};

/** A whole layer's credit, for the attribution line. Each observation still shows its own full credit. */
export const LAYER_CREDIT: Record<LayerId, string> = {
  roman: 'NASA, STScI, Caltech/IPAC',
  hubble: 'ESA/Hubble (CC BY 4.0)',
  webb: 'ESA/Webb (CC BY 4.0)',
};

/**
 * The image credits in the attribution line, one sentence per layer:
 * "Roman images: NASA, STScI, Caltech/IPAC. Hubble images: ESA/Hubble (CC BY 4.0)."
 */
export function imageCredits(layers: readonly LayerId[]): string {
  return layers.map((layer) => `${LAYER_NAME[layer]} images: ${LAYER_CREDIT[layer]}.`).join(' ');
}

/** Before the license link in an ESA observation's details: "Licensed under CC BY 4.0". */
export const LICENSED_UNDER = 'Licensed under';

/** What Fieldpost did to an ESA image, shown with it. ESA's license asks that changes be indicated. */
export const ESA_EDITS =
  'Fieldpost re-cut these tiles from ESA’s full-size original and placed them by ESA’s published coordinates.';

/**
 * The date shown with an observation: when it was taken, if the source says,
 * or else the year it was released, worded so the two are never confused.
 *
 * @param observed Exposure dates as published, or null.
 * @param released ISO date of the release.
 */
export function dateLabel(observed: string | null, released: string): string {
  return observed ?? `Released ${released.slice(0, 4)}`;
}

/** What titles and announcements need to know of an observation. A CatalogImage is one. */
export interface NamedObservation {
  title: string;
  layer: LayerId;
}

/**
 * The telescope to name after an observation's title wherever the title
 * stands alone, or null for Roman's. Titles repeat across telescopes, as
 * "Orion Nebula" does for Roman and Hubble, so a Hubble or Webb observation
 * says whose image it is: on its sky label, in the page title and when the
 * view arrives at it. Roman's need no name, since the atlas is Roman's.
 */
export function telescopeAfterTitle(layer: LayerId): string | null {
  return layer === 'roman' ? null : LAYER_NAME[layer];
}

/**
 * What assistive tech hears when a flight arrives in an observation: its
 * title, and its telescope after a comma when telescopeAfterTitle names one,
 * "Orion Nebula, Hubble".
 */
export function arrivalAnnouncement(observation: NamedObservation): string {
  const telescope = telescopeAfterTitle(observation.layer);
  return telescope ? `${observation.title}, ${telescope}` : observation.title;
}

/**
 * The page title for a view. Inside an observation it is the observation's,
 * with its telescope when telescopeAfterTitle names one: "Orion Nebula ·
 * Fieldpost" for Roman's, "Orion Nebula · Hubble · Fieldpost" for Hubble's.
 * A comparison names both sides, left first, which says whose images they
 * are: "Hubble and Roman, Orion Nebula · Fieldpost" inside an observation,
 * and "Hubble and Roman compared · Fieldpost" anywhere else, the home view
 * included, since a link to it still opens comparing.
 *
 * @param home True for the opening overview, whose address has no coordinates.
 * @param observation The observation the view is in, if any (observationAt in shared/footprint.ts).
 * @param compared The comparison shown, or null for the plain view.
 */
export function viewTitle(
  home: boolean,
  observation: NamedObservation | null,
  compared: Comparison | null = null,
): string {
  if (compared) {
    const sides = `${LAYER_NAME[compared.left]} and ${LAYER_NAME[compared.right]}`;
    return !home && observation ? `${sides}, ${observation.title} · ${BRAND_NAME}` : `${sides} compared · ${BRAND_NAME}`;
  }
  if (home) return `${BRAND_NAME} · Roman sky atlas`;
  if (observation) {
    const telescope = telescopeAfterTitle(observation.layer);
    return telescope ? `${observation.title} · ${telescope} · ${BRAND_NAME}` : `${observation.title} · ${BRAND_NAME}`;
  }
  return `A sky view · ${BRAND_NAME}`;
}

/** The toolbar's switch into the compare view and out of it. */
export const COMPARE_CONTROL = 'Compare';

/** The tooltip on the compare switch. */
export const COMPARE_HINT = 'Compare two telescopes’ images of this view';

/** The button that trades the compare view's sides. */
export const SWAP_SIDES = 'Swap sides';
/** SWAP_SIDES on a phone, under its icon, where the whole label does not fit. */
export const SWAP_SIDES_SHORT = 'Swap';

/** The name of the compare view's mode switch, for assistive tech. */
export const COMPARE_MODE_LABEL = 'Compare mode';

/** Blink's play button while it is paused, saying what a press does. */
export const BLINK_PLAY = 'Play blink';
/** Blink's play button while it plays, saying what a press does. */
export const BLINK_PAUSE = 'Pause blink';

/** What a tap on a side's label does on the divider or the fade, for its tooltip and for assistive tech. */
export const WHOLE_VIEW_HINT = 'Show this side across the whole view';

/** The compare view's mode switch. */
export const COMPARE_MODE_NAME: Record<CompareMode, string> = {
  divider: 'Divider',
  fade: 'Fade',
  blink: 'Blink',
};

/** A side's label when its layer has no image under the view's center. */
export const NO_IMAGE_HERE = 'No image here';

/**
 * The date on a side's label: the date of its image under the view, worded
 * as dateLabel words it so a release is never read as an exposure, or
 * NO_IMAGE_HERE where it has none.
 */
export function sideDate(image: { observed: string | null; released: string } | null): string {
  return image ? dateLabel(image.observed, image.released) : NO_IMAGE_HERE;
}

/**
 * Shown while comparing, so visitors do not read the telescopes' differences
 * as mistakes, and so a small offset at the divider is expected.
 */
export const COMPARE_CAPTION =
  'Each telescope draws diffraction spikes, star sizes and saturation its own way, by design. Hubble and Webb images sit where ESA’s published coordinates put them, so a small offset at the divider is possible.';

/** When a link asks for a comparison that cannot be shown (Link.compareRefused). */
export const COMPARE_REFUSED = 'Fieldpost can’t show the comparison this link asks for, so the view opens without comparing.';

/** The heading of the panel's layer list. */
export const LAYERS_HEADING = 'Layers';

/** Under the heading in the plain view: what the list's order means, and how to change it. */
export const LAYER_ORDER_HINT = 'The top layer draws over the ones below it. Drag to reorder.';

/** A layer's drag handle, for its tooltip and for assistive tech. */
export function moveLayerLabel(layer: LayerId): string {
  return `Move ${LAYER_NAME[layer]}`;
}

/** How assistive tech is told to move a layer from the keyboard. */
export const MOVE_LAYER_INSTRUCTIONS =
  'Press space or enter to pick up the layer, the up and down arrows to move it, and space or enter again to drop it, or escape to put it back.';

/**
 * Where a layer sits in the panel's list, as the drag announcements say it.
 *
 * @param place Its place counted from the top, 0 on top.
 * @param count How many layers the list holds.
 */
export function layerPlace(place: number, count: number): string {
  if (place <= 0) return 'on top';
  if (place >= count - 1) return 'at the bottom';
  const ordinals = ['second', 'third', 'fourth', 'fifth'];
  return `${ordinals[place - 1] ?? `number ${place + 1}`} from the top`;
}

/** What assistive tech says as a layer is dragged, at each step. */
export const LAYER_DRAG_SPOKEN = {
  pickedUp: (layer: LayerId, place: string) => `Picked up ${LAYER_NAME[layer]}, ${place}.`,
  moved: (layer: LayerId, place: string) => `${LAYER_NAME[layer]} is now ${place}.`,
  dropped: (layer: LayerId, place: string) => `Dropped ${LAYER_NAME[layer]}, ${place}.`,
  putBack: (layer: LayerId, place: string) => `${LAYER_NAME[layer]} put back, ${place}.`,
};

/** Under the heading while comparing, over the side pickers. */
export const SIDE_PICKER_HINT = 'Pick the telescope on each side.';

/** A side picker's visible label. */
export const SIDE_NAME: Record<Side, string> = { left: 'Left', right: 'Right' };
/** A side picker's name for assistive tech. */
export const SIDE_PICKER_LABEL: Record<Side, string> = { left: 'Left side', right: 'Right side' };

/**
 * What assistive tech says for the divider or the fade: each side's layer and
 * its share, left first, as "Hubble 40 percent, Roman 60 percent".
 */
export function splitValue(comparison: Comparison): string {
  const left = Math.round(Math.max(0, Math.min(100, comparison.split)));
  return `${LAYER_NAME[comparison.left]} ${left} percent, ${LAYER_NAME[comparison.right]} ${100 - left} percent`;
}
