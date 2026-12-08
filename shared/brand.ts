/**
 * Fieldpost's approved copy, from the brand kit (docs/brand.md). Shared by the
 * client, which retitles the page as the view changes, and the Worker, which
 * writes the same titles into link previews for crawlers that run no script.
 */

export const BRAND_NAME = 'Fieldpost';

/** Use verbatim: in About and on the brand-level share card. */
export const DESCRIPTOR = 'A sky atlas for the Nancy Grace Roman Space Telescope';

/** The About and search description. */
export const ABOUT =
  'Explore images from the Nancy Grace Roman Space Telescope in the context of the full sky. Zoom in and share a link to the exact view.';

/** The collection shown under the lockup. */
export const COLLECTION = 'Roman · First images';

export const RELEASE_DATE = '7 December 2026';

/** Required by PRODUCT.md: Fieldpost never presents itself as an official product. */
export const INDEPENDENCE = 'Fieldpost is an independent project, not affiliated with NASA or STScI.';

/**
 * The page title for a view.
 *
 * @param home True for the opening overview, whose address has no coordinates.
 * @param observation The Roman image the view is centered inside, if any.
 */
export function viewTitle(home: boolean, observation: string | null): string {
  if (home) return `${BRAND_NAME} · Roman sky atlas`;
  if (observation) return `${observation} · ${BRAND_NAME}`;
  return `A sky view · ${BRAND_NAME}`;
}
