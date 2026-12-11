import { expect, test } from 'bun:test';
import {
  arrivalAnnouncement,
  dateLabel,
  imageCredits,
  layerPlace,
  SOURCE_LINK,
  telescopeAfterTitle,
  viewTitle,
} from '../shared/brand';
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

test('the attribution credits each layer in one sentence, Roman, then Hubble, then Webb, whatever the layer order', () => {
  expect(imageCredits(['roman', 'hubble', 'webb'])).toBe(
    'Roman images: NASA, STScI, Caltech/IPAC. Hubble images: ESA/Hubble (CC BY 4.0). Webb images: ESA/Webb (CC BY 4.0).',
  );
  expect(imageCredits(['webb'])).toBe('Webb images: ESA/Webb (CC BY 4.0).');
  expect(imageCredits([])).toBe('');
});

test('a dragged layer’s place is spoken from the top of the list', () => {
  expect([0, 1, 2].map((place) => layerPlace(place, 3))).toEqual(['on top', 'second from the top', 'at the bottom']);
  expect(layerPlace(0, 1)).toBe('on top');
  expect(layerPlace(2, 5)).toBe('third from the top');
});

test("Roman's source link keeps its wording", () => {
  expect(SOURCE_LINK.roman).toBe('Caption and downloads at NASA');
});

test('the panel groups only the layers that hold observations, Roman first', () => {
  expect(CATALOG_LAYERS[0]).toBe('roman');
  expect(CATALOG_LAYERS).toEqual(LAYER_IDS.filter((layer) => CATALOG.some((image) => image.layer === layer)));
});

const ROMAN_ORION = { title: 'Orion Nebula', layer: 'roman' } as const;
const HUBBLE_ORION = { title: 'Orion Nebula', layer: 'hubble' } as const;

test('a comparison is titled by both sides, left first, wherever the view is', () => {
  const compared = { left: 'hubble', right: 'roman', mode: 'divider', split: 50 } as const;
  expect(viewTitle(false, HUBBLE_ORION, compared)).toBe('Hubble and Roman, Orion Nebula · Fieldpost');
  expect(viewTitle(false, null, compared)).toBe('Hubble and Roman compared · Fieldpost');
  expect(viewTitle(true, null, compared)).toBe('Hubble and Roman compared · Fieldpost');
  expect(viewTitle(false, { title: 'Cosmic Cliffs', layer: 'webb' }, { ...compared, left: 'webb', mode: 'blink' })).toBe(
    'Webb and Roman, Cosmic Cliffs · Fieldpost',
  );
  expect(viewTitle(false, ROMAN_ORION)).toBe('Orion Nebula · Fieldpost');
  expect(viewTitle(true, null)).toBe('Fieldpost · Roman sky atlas');
});

test('a Hubble or Webb observation says whose image it is, since titles repeat across telescopes', () => {
  // Every title two telescopes share would otherwise name two different pages and announcements the same.
  const repeated = CATALOG.filter((image) => CATALOG.some((other) => other !== image && other.title === image.title));
  expect(repeated.length).toBeGreaterThan(0);
  for (const image of repeated) {
    const others = repeated.filter((other) => other !== image && other.title === image.title);
    for (const other of others) {
      expect(viewTitle(false, image)).not.toBe(viewTitle(false, other));
      expect(arrivalAnnouncement(image)).not.toBe(arrivalAnnouncement(other));
    }
  }
  expect(viewTitle(false, HUBBLE_ORION)).toBe('Orion Nebula · Hubble · Fieldpost');
  expect(viewTitle(false, { title: 'Cosmic Cliffs', layer: 'webb' })).toBe('Cosmic Cliffs · Webb · Fieldpost');
  expect(arrivalAnnouncement(HUBBLE_ORION)).toBe('Orion Nebula, Hubble');
  // Roman's stand alone, since the atlas is Roman's.
  expect(arrivalAnnouncement(ROMAN_ORION)).toBe('Orion Nebula');
  expect(telescopeAfterTitle('roman')).toBeNull();
  expect(telescopeAfterTitle('webb')).toBe('Webb');
});
