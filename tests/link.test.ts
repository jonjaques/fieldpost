import { describe, expect, test } from 'bun:test';
import { FOOTPRINTS, observationAt } from '../shared/footprint';
import { DEFAULT_BACKDROP_ID, DEFAULT_LINK_FOV, readLink, writeLink, type Link } from '../shared/link';
import { catalogShortcuts } from '../shared/web-app-manifest';
import { radecToVec, vecToRadec } from '../src/sky/coords';
import { surveyById } from '../src/viewer/surveys';
import { MIN_FOV, SkyView, type ViewState } from '../src/viewer/view';
import { pageMeta } from '../worker/meta';

const NONE = { ra: false, dec: false, fov: false };
const ALL = { ra: true, dec: true, fov: true };

describe('reading a link', () => {
  // Every shape of address that works today, and what it opens.
  const shapes: [string, Link][] = [
    ['?ra=83.8186&dec=-5.3897&fov=0.25', { view: { ra: 83.8186, dec: -5.3897, fov: 0.25 }, named: ALL, backdrop: '2mass' }],
    ['?ra=83.8186&dec=-5.3897&fov=0.25&bg=dss2', { view: { ra: 83.8186, dec: -5.3897, fov: 0.25 }, named: ALL, backdrop: 'dss2' }],
    // A center with no field opens from afar.
    ['?ra=83.8186&dec=-5.3897', { view: { ra: 83.8186, dec: -5.3897, fov: 100 }, named: { ra: true, dec: true, fov: false }, backdrop: '2mass' }],
    // A field alone, ra alone or dec alone keeps the rest of the current view.
    ['?fov=2', { view: { fov: 2 }, named: { ra: false, dec: false, fov: true }, backdrop: '2mass' }],
    ['?ra=120', { view: { ra: 120, fov: 100 }, named: { ra: true, dec: false, fov: false }, backdrop: '2mass' }],
    ['?dec=-30', { view: { dec: -30, fov: 100 }, named: { ra: false, dec: true, fov: false }, backdrop: '2mass' }],
    // Blank and non-numeric values count as absent.
    ['?ra=&dec=abc&fov=%20', { view: null, named: NONE, backdrop: '2mass' }],
    ['?ra=10&dec=Infinity&fov=wide', { view: { ra: 10, fov: 100 }, named: { ra: true, dec: false, fov: false }, backdrop: '2mass' }],
    // Out-of-range declinations clamp to the pole.
    ['?ra=10&dec=-95&fov=1', { view: { ra: 10, dec: -90, fov: 1 }, named: ALL, backdrop: '2mass' }],
    ['?ra=10&dec=200&fov=1', { view: { ra: 10, dec: 90, fov: 1 }, named: ALL, backdrop: '2mass' }],
    // Extra parameters are ignored.
    ['?ra=1&dec=2&fov=3&utm_source=x&image=orion', { view: { ra: 1, dec: 2, fov: 3 }, named: ALL, backdrop: '2mass' }],
    // An address with no coordinates is the home view.
    ['', { view: null, named: NONE, backdrop: '2mass' }],
    ['?', { view: null, named: NONE, backdrop: '2mass' }],
    ['?bg=gaia', { view: null, named: NONE, backdrop: 'gaia' }],
    ['?bg=', { view: null, named: NONE, backdrop: '2mass' }],
  ];

  for (const [search, expected] of shapes) {
    test(search || '(empty)', () => {
      expect(readLink(search)).toEqual(expected);
      expect(readLink(new URLSearchParams(search))).toEqual(expected);
    });
  }

  test('a center with no field opens at the default link field', () => {
    expect(readLink('?ra=1&dec=2').view?.fov).toBe(DEFAULT_LINK_FOV);
  });

  test('an unknown backdrop opens on the default one', () => {
    const link = readLink('?bg=hubble');
    expect(link.backdrop).toBe('hubble');
    expect(surveyById(link.backdrop).id).toBe(DEFAULT_BACKDROP_ID);
  });
});

describe('writing a link', () => {
  test('the home address carries at most the backdrop', () => {
    expect(writeLink(null, DEFAULT_BACKDROP_ID)).toBe('');
    expect(writeLink(null, 'dss2')).toBe('?bg=dss2');
    expect(readLink(writeLink(null, 'dss2'))).toEqual({ view: null, named: NONE, backdrop: 'dss2' });
  });

  test('the default backdrop is left out', () => {
    expect(writeLink({ ra: 83.8186, dec: -5.3897, fov: 0.25 }, DEFAULT_BACKDROP_ID)).toBe('?ra=83.8186&dec=-5.3897&fov=0.25');
    expect(writeLink({ ra: 83.8186, dec: -5.3897, fov: 0.25 }, 'dss2')).toBe('?ra=83.8186&dec=-5.3897&fov=0.25&bg=dss2');
  });

  test('positions carry more decimals as the field narrows, without trailing zeros', () => {
    expect(writeLink({ ra: 266.41683, dec: -29.00781, fov: 120 }, '2mass')).toBe('?ra=266.417&dec=-29.008&fov=120');
    expect(writeLink({ ra: 266.4168333, dec: -29.0078111, fov: 0.0275 }, '2mass')).toBe(
      '?ra=266.416833&dec=-29.007811&fov=0.0275',
    );
    expect(writeLink({ ra: 10, dec: 0, fov: 1 }, '2mass')).toBe('?ra=10&dec=0&fov=1');
  });

  test('a written view reads back within half a screen pixel, down to the narrowest field', () => {
    const width = 1440;
    const height = 900;
    const centers = [
      [266.4168, -29.0078],
      [83.8186, -5.3897],
      [159.37, -58.63],
      [52.65, -52.59],
      [0.0001, 0.0001],
      [359.99987654, 45.123456789],
      [123.456789, -71.987654],
    ] as const;
    const fovs = [150, 100, 37.3, 5, 1, 0.31, 0.0275, 0.01, MIN_FOV];
    for (const [ra, dec] of centers) {
      for (const fov of fovs) {
        const original = new SkyView();
        original.resize(width, height);
        original.set({ ra, dec, fov });
        const written: ViewState = original.state;

        const reopened = new SkyView();
        reopened.resize(width, height);
        reopened.set(readLink(writeLink(written, DEFAULT_BACKDROP_ID)).view!);

        // The sky under the center and under every corner lands where it was.
        for (const [x, y] of [[width / 2, height / 2], [0, 0], [width, 0], [0, height], [width, height]] as const) {
          const at = reopened.worldToScreen(original.screenToWorld(x, y))!;
          expect(Math.hypot(at[0] - x, at[1] - y), `${ra},${dec} at ${fov}° from (${x}, ${y})`).toBeLessThan(0.5);
        }
      }
    }
  });
});

describe('shortcuts', () => {
  test('every shortcut opens a view in which its observation is selected', () => {
    const shortcuts = catalogShortcuts();
    expect(shortcuts).toHaveLength(FOOTPRINTS.length);
    shortcuts.forEach((shortcut, i) => {
      const footprint = FOOTPRINTS[i]!;
      expect(shortcut.name).toBe(footprint.image.title);
      expect(shortcut.url.startsWith('/?')).toBe(true);
      const { view, backdrop } = readLink(shortcut.url.slice(1));
      expect(backdrop).toBe(DEFAULT_BACKDROP_ID);
      expect(observationAt(radecToVec(view!.ra!, view!.dec!), view!.fov)).toBe(footprint);
      // The link preview agrees.
      expect(pageMeta(new URLSearchParams(shortcut.url.slice(1))).title).toStartWith(footprint.image.title);
    });
  });
});

describe('the client and the Worker read an address the same way', () => {
  test('a link that names no field is judged at the width the client opens it at', () => {
    // Orion is a speck at DEFAULT_LINK_FOV, so neither calls the view Orion's.
    const orion = FOOTPRINTS.find((footprint) => footprint.image.id === 'orion')!;
    const [ra, dec] = vecToRadec(orion.center);
    const search = `ra=${ra}&dec=${dec}`;
    const view = new SkyView();
    view.resize(1440, 900);
    view.set(readLink(search).view!);
    expect(observationAt(view.forward, view.fov)).toBeNull();
    expect(pageMeta(new URLSearchParams(search)).title).toBe('A sky view · Fieldpost');
  });

  test('the home address is home for both', () => {
    expect(readLink('?bg=gaia').view).toBeNull();
    expect(pageMeta(new URLSearchParams('bg=gaia')).title).toBe('Fieldpost · Roman sky atlas');
  });

  test('a clamped declination is described as clamped', () => {
    expect(pageMeta(new URLSearchParams('ra=0&dec=-95')).description).toStartWith('RA 00h 00m 00s, Dec −90° 00′ 00″. ');
  });
});
