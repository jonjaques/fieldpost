import { expect, test } from 'bun:test';
import { dateLabel, imageCredits, SOURCE_LINK } from '../shared/brand';
import { CATALOG, CATALOG_LAYERS } from '../shared/catalog';
import { LAYER_IDS } from '../shared/layers';

test('an observation shows when it was taken, or else the year it was released, never mistaking one for the other', () => {
  expect(dateLabel('8 October 2026', '2026-12-07')).toBe('8 October 2026');
  expect(dateLabel(null, '2006-01-11')).toBe('Released 2006');
  for (const image of CATALOG) {
    const label = dateLabel(image.observed, image.released);
    expect(label.startsWith('Released')).toBe(image.observed === null);
  }
});

test('the attribution credits each layer in one sentence, in stacking order', () => {
  expect(imageCredits(['roman', 'hubble', 'webb'])).toBe(
    'Roman images: NASA, STScI, Caltech/IPAC. Hubble images: ESA/Hubble (CC BY 4.0). Webb images: ESA/Webb (CC BY 4.0).',
  );
  expect(imageCredits(['webb'])).toBe('Webb images: ESA/Webb (CC BY 4.0).');
  expect(imageCredits([])).toBe('');
});

test("Roman's source link keeps its wording", () => {
  expect(SOURCE_LINK.roman).toBe('Caption and downloads at NASA');
});

test('the panel groups only the layers that hold observations, Roman first', () => {
  expect(CATALOG_LAYERS[0]).toBe('roman');
  expect(CATALOG_LAYERS).toEqual(LAYER_IDS.filter((layer) => CATALOG.some((image) => image.layer === layer)));
});
