import { describe, expect, test } from 'bun:test';
import { ESA_EDITS, SOURCE_LINK } from '../shared/brand';
import { CATALOG, CATALOG_BY_ID, esaObservation, singleTileLevel, type CatalogImage, type EsaRecord } from '../shared/catalog';
import records from '../shared/esa-observations.json';
import { isLayerId, layerRank } from '../shared/layers';
import { TanPlane } from '../src/sky/wcs';
import { esaImage, esaRecord } from './esa-fixtures';

const ROMAN_IDS = ['galactic-center', 'orion', 'carina', 'lmc', 'fornax-a', 'abell-3128'];

/** Every way a record can be malformed, as a list of complaints. Empty when it is well formed. */
function problems(image: CatalogImage): string[] {
  const found: string[] = [];
  const check = (ok: boolean, complaint: string) => ok || found.push(complaint);
  check(isLayerId(image.layer), `unknown layer ${image.layer}`);
  check(image.layer === 'roman' || image.id.startsWith(`${image.layer}-`), 'id lacks its layer prefix');
  check(/^[a-z0-9]+(-[a-z0-9]+)*$/.test(image.id), 'id is not lowercase words joined by hyphens');
  for (const field of ['title', 'blurb', 'instrument', 'credit'] as const) {
    check(image[field].trim().length > 0, `${field} is empty`);
  }
  check(image.filters.length > 0 && image.filters.every((filter) => filter.trim().length > 0), 'filters are missing');
  check(/^\d{4}-\d{2}-\d{2}$/.test(image.released) && !Number.isNaN(Date.parse(image.released)), 'released is not an ISO date');
  check(image.source.href.startsWith('https://'), 'source page is not an https link');
  check(image.source.label === SOURCE_LINK[image.layer], 'source link wording is not the layer’s');
  check(image.license.name.trim().length > 0, 'license is unnamed');

  const { width, height, pyramid } = image;
  check(Number.isInteger(width) && width > 0 && Number.isInteger(height) && height > 0, 'size is not whole pixels');
  check(pyramid.maxLevel === Math.ceil(Math.log2(Math.max(width, height))), 'maxLevel does not match the size');
  check(pyramid.minLevel === singleTileLevel(pyramid.tileSize), 'minLevel does not match the tile size');
  check(pyramid.minLevel <= pyramid.maxLevel, 'minLevel is above maxLevel');
  // The tile route reads at most two digits of level (shared/tile-address.ts).
  check(pyramid.maxLevel < 100, 'maxLevel needs three digits');

  const [ra, dec] = image.wcs.crval;
  check(ra >= 0 && ra < 360 && dec >= -90 && dec <= 90, 'reference position is off the sky');
  // From Webb's finest camera (0.031") to Roman's coarsest mosaic, with room either side.
  const arcsec = (new TanPlane(image.wcs, width, height).pixelScale * 180 * 3600) / Math.PI;
  check(arcsec > 0.01 && arcsec < 1, `pixel scale ${arcsec}" is not a telescope's`);

  if (image.layer === 'roman') {
    check(image.license.href === null && image.edits === null, 'a Roman record names a license or edits');
  } else {
    check(image.license.href !== null, `license ${image.license.name} has no known text to link`);
    check(image.edits === ESA_EDITS, 'an ESA record does not say what Fieldpost changed');
    check(image.observed === null, 'an ESA record claims exposure dates');
    check(!image.mirrorsUpstream, 'an ESA record claims a NASA upstream');
  }
  return found;
}

describe('the catalog', () => {
  test('every record is well formed', () => {
    for (const image of CATALOG) expect([image.id, problems(image)]).toEqual([image.id, []]);
  });

  test('a record built from an ESA entry is well formed', () => {
    const image = esaImage('webb', 'weic2205a', [159.2, -58.6], [14575, 8441], 0.031);
    expect(problems(image)).toEqual([]);
    expect(image.license.href).toBe('https://creativecommons.org/licenses/by/4.0/');
    expect(image.source).toEqual({ href: 'https://esawebb.org/images/weic2205a/', label: 'Caption and downloads at ESA/Webb' });
    expect(image.astrometry).toEqual({ source: "ESA's published coordinates", note: null });
    // A misnamed pyramid is caught.
    const record = esaRecord('hubble', 'heic0601a', [83.8, -5.4], [18000, 18000], 0.05);
    expect(problems(esaObservation({ ...record, pyramid: { ...record.pyramid, maxLevel: 14 } }))).toEqual([
      'maxLevel does not match the size',
    ]);
  });

  test('ids are unique', () => {
    expect(new Set(CATALOG.map((image) => image.id)).size).toBe(CATALOG.length);
    expect(CATALOG_BY_ID.size).toBe(CATALOG.length);
  });

  test("Roman's six come first and keep the ids their tiles and links were made with", () => {
    expect(CATALOG.slice(0, 6).map((image) => image.id)).toEqual(ROMAN_IDS);
    expect(CATALOG.filter((image) => image.layer === 'roman')).toHaveLength(6);
    // The rest follow in stacking order: Hubble, then Webb.
    const ranks = CATALOG.map((image) => layerRank(image.layer));
    expect(ranks).toEqual([...ranks].sort((a, b) => a - b));
  });

  test('every ESA entry is named for its layer and its archive id, and links to its own page', () => {
    for (const record of records as EsaRecord[]) {
      expect(record.id).toBe(`${record.layer}-${record.archiveId}`);
      expect(record.href).toContain(`/images/${record.archiveId}/`);
      expect(CATALOG_BY_ID.get(record.id)?.credit).toBe(record.credit);
    }
  });
});
