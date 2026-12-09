import { describe, expect, test } from 'bun:test';
import { viewTitle } from '../shared/brand';
import { FOOTPRINTS, homeView, observationAt } from '../shared/footprint';
import { DEFAULT_BACKDROP_ID, DEFAULT_LINK_FOV, readLink, writeLink, type Link } from '../shared/link';
import { catalogShortcuts } from '../shared/web-app-manifest';
import { formatAngle, radecToVec, vecToRadec } from '../src/sky/coords';
import { surveyById } from '../src/viewer/surveys';
import { MAX_FOV, MIN_FOV, SkyView, type ViewState } from '../src/viewer/view';
import { pageMeta } from '../worker/meta';

describe('reading a link', () => {
  // Every shape of address, and what it opens.
  const shapes: [string, Link][] = [
    ['?ra=83.8186&dec=-5.3897&fov=0.25', { view: { ra: 83.8186, dec: -5.3897, fov: 0.25 }, backdrop: '2mass' }],
    ['?ra=83.8186&dec=-5.3897&fov=0.25&bg=dss2', { view: { ra: 83.8186, dec: -5.3897, fov: 0.25 }, backdrop: 'dss2' }],
    // A center with no field opens from afar.
    ['?ra=83.8186&dec=-5.3897', { view: { ra: 83.8186, dec: -5.3897, fov: 100 }, backdrop: '2mass' }],
    // A field alone, ra alone or dec alone names no place, so it is the home view.
    ['?fov=2', { view: null, backdrop: '2mass' }],
    ['?ra=120', { view: null, backdrop: '2mass' }],
    ['?dec=-30', { view: null, backdrop: '2mass' }],
    ['?ra=159.5&fov=1&bg=dss2', { view: null, backdrop: 'dss2' }],
    ['?dec=-58.4&fov=1', { view: null, backdrop: '2mass' }],
    // Blank and non-numeric values count as absent.
    ['?ra=&dec=abc&fov=%20', { view: null, backdrop: '2mass' }],
    ['?ra=10&dec=Infinity&fov=wide', { view: null, backdrop: '2mass' }],
    ['?ra=10&dec=20&fov=wide', { view: { ra: 10, dec: 20, fov: 100 }, backdrop: '2mass' }],
    // Out-of-range declinations clamp to the pole.
    ['?ra=10&dec=-95&fov=1', { view: { ra: 10, dec: -90, fov: 1 }, backdrop: '2mass' }],
    ['?ra=10&dec=200&fov=1', { view: { ra: 10, dec: 90, fov: 1 }, backdrop: '2mass' }],
    // A field no view can show clamps to the nearest one it can.
    ['?ra=10&dec=20&fov=0', { view: { ra: 10, dec: 20, fov: MIN_FOV }, backdrop: '2mass' }],
    ['?ra=10&dec=20&fov=-3', { view: { ra: 10, dec: 20, fov: MIN_FOV }, backdrop: '2mass' }],
    ['?ra=10&dec=20&fov=900', { view: { ra: 10, dec: 20, fov: MAX_FOV }, backdrop: '2mass' }],
    // Extra parameters are ignored.
    ['?ra=1&dec=2&fov=3&utm_source=x&image=orion', { view: { ra: 1, dec: 2, fov: 3 }, backdrop: '2mass' }],
    // An address with no coordinates is the home view.
    ['', { view: null, backdrop: '2mass' }],
    ['?', { view: null, backdrop: '2mass' }],
    ['?bg=gaia', { view: null, backdrop: 'gaia' }],
    ['?bg=', { view: null, backdrop: '2mass' }],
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
    expect(readLink(writeLink(null, 'dss2'))).toEqual({ view: null, backdrop: 'dss2' });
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
      expect(observationAt(radecToVec(view!.ra, view!.dec), view!.fov)).toBe(footprint);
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
    expect(pageMeta(new URLSearchParams('ra=0&dec=-95')).description).toStartWith(
      'RA 00h 00m 00s, Dec −90° 00′ 00″, field 100°. ',
    );
  });

  /** The page a client opens on `search`: the title rule of ViewAddress, on a view set as Viewer sets it. */
  function clientTitle(search: string): string {
    const link = readLink(search);
    const view = new SkyView();
    view.resize(1440, 900);
    view.set(link.view ?? homeView(view));
    return viewTitle(link.view === null, observationAt(view.forward, view.fov)?.image.title ?? null);
  }

  // Carina's center, where a missing coordinate used to be filled in from the engine's starting view.
  const partial = ['fov=2', 'dec=-58.4&fov=1', 'ra=159.5&fov=1', 'ra=159.5', 'dec=-58.4', 'ra=159.5&dec=x&fov=1'];
  for (const search of partial) {
    test(`an address with no center is home for both: ${search}`, () => {
      expect(readLink(search).view).toBeNull();
      expect(clientTitle(search)).toBe('Fieldpost · Roman sky atlas');
      expect(pageMeta(new URLSearchParams(search))).toEqual(pageMeta(new URLSearchParams()));
    });
  }

  test('a field no view can show is judged at the field the client clamps it to', () => {
    // The client opens fov=-1 at MIN_FOV, deep inside Orion. Judged at -1 it would be in nothing.
    const orion = FOOTPRINTS.find((footprint) => footprint.image.id === 'orion')!;
    const [ra, dec] = vecToRadec(orion.center);
    for (const fov of ['-1', '0']) {
      const search = `ra=${ra}&dec=${dec}&fov=${fov}`;
      expect(clientTitle(search)).toBe('Orion Nebula · Fieldpost');
      const meta = pageMeta(new URLSearchParams(search));
      expect(meta.title).toBe('Orion Nebula · Fieldpost');
      expect(meta.description).toContain(`field ${formatAngle(MIN_FOV)}. `);
    }
    // Past the widest field both see the same speck.
    const wide = `ra=${ra}&dec=${dec}&fov=900`;
    expect(clientTitle(wide)).toBe('A sky view · Fieldpost');
    expect(pageMeta(new URLSearchParams(wide)).description).toContain(`field ${formatAngle(MAX_FOV)}. `);
  });
});
