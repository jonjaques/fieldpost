import { DEFAULT_BACKDROP_ID } from '../../shared/link';
import type { HipsSurvey } from './hips-layer';

/**
 * All-sky backdrops, streamed as HiPS tiles from the CDS in Strasbourg, which
 * serves them with open CORS headers. All three are in the equatorial frame.
 *
 * 2MASS is the default. It is uniform over the whole sky with no plate seams,
 * it resolves to about an arcsecond, it is in the public domain, and it was
 * taken in the same near-infrared bands Roman observes in, so the Roman
 * mosaics sit on it without a jump in what the sky looks like.
 */
export const SURVEYS: HipsSurvey[] = [
  {
    id: '2mass',
    label: 'Infrared',
    hint: '2MASS, 1.2 to 2.2 µm. Closest to what Roman sees.',
    baseUrl: 'https://alasky.cds.unistra.fr/2MASS/Color',
    maxOrder: 9,
    tileWidth: 512,
    extension: 'jpg',
    attribution: '2MASS: UMass, IPAC/Caltech, NASA, NSF',
  },
  {
    id: 'dss2',
    label: 'Visible',
    hint: 'Digitized Sky Survey 2. Photographic plates in visible light.',
    baseUrl: 'https://alasky.cds.unistra.fr/DSS/DSSColor',
    maxOrder: 9,
    tileWidth: 512,
    extension: 'jpg',
    attribution: 'DSS2: STScI, Caltech, AAO, ROE. Color by CDS',
  },
  {
    id: 'gaia',
    label: 'Gaia',
    hint: 'Gaia DR3. 1.8 billion stars measured from space.',
    baseUrl: 'https://alasky.cds.unistra.fr/ancillary/GaiaDR3/color-Rp-G-Bp-flux-map',
    maxOrder: 7,
    tileWidth: 512,
    extension: 'jpg',
    attribution: 'Gaia DR3: ESA/Gaia/DPAC',
  },
];

/** Links leave this backdrop out, so its id lives with them (shared/link.ts). */
export const DEFAULT_SURVEY_ID = DEFAULT_BACKDROP_ID;

export function surveyById(id: string | null | undefined): HipsSurvey {
  return SURVEYS.find((survey) => survey.id === id) ?? SURVEYS[0]!;
}
