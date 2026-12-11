import { describe, expect, test } from 'bun:test';
import { viewTitle } from '../shared/brand';
import { CATALOG_LAYERS } from '../shared/catalog';
import { comparedLayers, COMPARE_MODES, type Comparison } from '../shared/compare';
import { FOOTPRINTS, homeView, observationAt, stackFor, stackIndex } from '../shared/footprint';
import { ALL_LAYERS, DEFAULT_ORDER, LAYER_IDS, type LayerId, type LayerOrder, type LayerSet } from '../shared/layers';
import { DEFAULT_BACKDROP_ID, DEFAULT_LINK_FOV, readLink, writeLink, type Link } from '../shared/link';
import { catalogShortcuts } from '../shared/web-app-manifest';
import { formatAngle, radecToVec, vecToRadec } from '../src/sky/coords';
import { surveyById } from '../src/viewer/surveys';
import { MAX_FOV, MIN_FOV, SkyView, type ViewState } from '../src/viewer/view';
import { pageMeta } from '../worker/meta';

const ALL = ALL_LAYERS;
const on = (...layers: LayerId[]): LayerSet => new Set(layers);

/** What a link from before compare opens: the plain view, with nothing refused. */
function plain(link: Omit<Link, 'order' | 'compare' | 'compareRefused'> & { order?: LayerOrder }): Link {
  return { order: DEFAULT_ORDER, ...link, compare: null, compareRefused: false };
}

describe('reading a link', () => {
  // Every shape of address, and what it opens. None of them compares.
  const shapes: [string, Parameters<typeof plain>[0]][] = [
    ['?ra=83.8186&dec=-5.3897&fov=0.25', { view: { ra: 83.8186, dec: -5.3897, fov: 0.25 }, backdrop: '2mass', layers: ALL }],
    ['?ra=83.8186&dec=-5.3897&fov=0.25&bg=dss2', { view: { ra: 83.8186, dec: -5.3897, fov: 0.25 }, backdrop: 'dss2', layers: ALL }],
    // A center with no field opens from afar.
    ['?ra=83.8186&dec=-5.3897', { view: { ra: 83.8186, dec: -5.3897, fov: 100 }, backdrop: '2mass', layers: ALL }],
    // A field alone, ra alone or dec alone names no place, so it is the home view.
    ['?fov=2', { view: null, backdrop: '2mass', layers: ALL }],
    ['?ra=120', { view: null, backdrop: '2mass', layers: ALL }],
    ['?dec=-30', { view: null, backdrop: '2mass', layers: ALL }],
    ['?ra=159.5&fov=1&bg=dss2', { view: null, backdrop: 'dss2', layers: ALL }],
    ['?dec=-58.4&fov=1', { view: null, backdrop: '2mass', layers: ALL }],
    // Blank and non-numeric values count as absent.
    ['?ra=&dec=abc&fov=%20', { view: null, backdrop: '2mass', layers: ALL }],
    ['?ra=10&dec=Infinity&fov=wide', { view: null, backdrop: '2mass', layers: ALL }],
    ['?ra=10&dec=20&fov=wide', { view: { ra: 10, dec: 20, fov: 100 }, backdrop: '2mass', layers: ALL }],
    // Out-of-range declinations clamp to the pole.
    ['?ra=10&dec=-95&fov=1', { view: { ra: 10, dec: -90, fov: 1 }, backdrop: '2mass', layers: ALL }],
    ['?ra=10&dec=200&fov=1', { view: { ra: 10, dec: 90, fov: 1 }, backdrop: '2mass', layers: ALL }],
    // A field no view can show clamps to the nearest one it can.
    ['?ra=10&dec=20&fov=0', { view: { ra: 10, dec: 20, fov: MIN_FOV }, backdrop: '2mass', layers: ALL }],
    ['?ra=10&dec=20&fov=-3', { view: { ra: 10, dec: 20, fov: MIN_FOV }, backdrop: '2mass', layers: ALL }],
    ['?ra=10&dec=20&fov=900', { view: { ra: 10, dec: 20, fov: MAX_FOV }, backdrop: '2mass', layers: ALL }],
    // Extra parameters are ignored.
    ['?ra=1&dec=2&fov=3&utm_source=x&image=orion', { view: { ra: 1, dec: 2, fov: 3 }, backdrop: '2mass', layers: ALL }],
    // An address with no coordinates is the home view.
    ['', { view: null, backdrop: '2mass', layers: ALL }],
    ['?', { view: null, backdrop: '2mass', layers: ALL }],
    ['?bg=gaia', { view: null, backdrop: 'gaia', layers: ALL }],
    ['?bg=', { view: null, backdrop: '2mass', layers: ALL }],
  ];

  for (const [search, expected] of shapes) {
    test(search || '(empty)', () => {
      expect(readLink(search)).toEqual(plain(expected));
      expect(readLink(new URLSearchParams(search))).toEqual(plain(expected));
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
    expect(writeLink()).toBe('');
    expect(writeLink({ backdrop: 'dss2' })).toBe('?bg=dss2');
    expect(readLink(writeLink({ backdrop: 'dss2' }))).toEqual(plain({ view: null, backdrop: 'dss2', layers: ALL }));
  });

  test('the default backdrop is left out', () => {
    expect(writeLink({ view: { ra: 83.8186, dec: -5.3897, fov: 0.25 } })).toBe('?ra=83.8186&dec=-5.3897&fov=0.25');
    expect(writeLink({ view: { ra: 83.8186, dec: -5.3897, fov: 0.25 }, backdrop: 'dss2' })).toBe('?ra=83.8186&dec=-5.3897&fov=0.25&bg=dss2');
  });

  test('positions carry more decimals as the field narrows, without trailing zeros', () => {
    expect(writeLink({ view: { ra: 266.41683, dec: -29.00781, fov: 120 }, backdrop: '2mass' })).toBe('?ra=266.417&dec=-29.008&fov=120');
    expect(writeLink({ view: { ra: 266.4168333, dec: -29.0078111, fov: 0.0275 }, backdrop: '2mass' })).toBe(
      '?ra=266.416833&dec=-29.007811&fov=0.0275',
    );
    expect(writeLink({ view: { ra: 10, dec: 0, fov: 1 }, backdrop: '2mass' })).toBe('?ra=10&dec=0&fov=1');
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
        reopened.set(readLink(writeLink({ view: written })).view!);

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
  test('one per Roman observation, each opening a view in which it is selected', () => {
    const shortcuts = catalogShortcuts();
    const roman = FOOTPRINTS.filter((footprint) => footprint.image.layer === 'roman');
    expect(shortcuts).toHaveLength(roman.length);
    shortcuts.forEach((shortcut, i) => {
      const footprint = roman[i]!;
      expect(shortcut.name).toBe(footprint.image.title);
      expect(shortcut.url.startsWith('/?')).toBe(true);
      const { view, backdrop } = readLink(shortcut.url.slice(1));
      expect(backdrop).toBe(DEFAULT_BACKDROP_ID);
      const center = radecToVec(view!.ra, view!.dec);
      // With Roman alone it is the one selected. With every layer on, a Hubble or Webb image over it may be.
      expect(observationAt(center, view!.fov, new Set(['roman']))).toBe(footprint);
      const selected = observationAt(center, view!.fov)!;
      expect(selected === footprint || stackIndex(selected) > stackIndex(footprint)).toBe(true);
      // The link preview agrees.
      expect(pageMeta(new URLSearchParams(shortcut.url.slice(1))).title).toStartWith(selected.image.title);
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
    const shown = link.compare ? comparedLayers(link.compare) : link.layers;
    const observation = observationAt(view.forward, view.fov, shown, stackFor(link.order))?.image.title ?? null;
    return viewTitle(link.view === null, observation, link.compare);
  }

  test('they title a view the same under every combination of layers and comparisons', () => {
    const states = [
      '',
      '&layers=roman',
      '&layers=hubble,webb',
      '&layers=webb',
      '&layers=none',
      '&cmp=hubble,roman',
      '&cmp=roman,webb&mode=fade&split=30',
      '&cmp=webb,hubble&mode=blink',
      '&cmp=webb,roman&layers=hubble',
      '&cmp=hubble,chandra&layers=roman',
      '&order=hubble,webb,roman',
      '&order=roman,webb,hubble',
      '&order=webb,roman&layers=roman,webb',
      '&order=hubble,webb,roman&cmp=webb,roman',
    ];
    for (const { center } of FOOTPRINTS) {
      const [ra, dec] = vecToRadec(center);
      for (const fov of [0.05, 0.5, 5, 100]) {
        for (const state of states) {
          const search = `ra=${ra}&dec=${dec}&fov=${fov}${state}`;
          expect(pageMeta(new URLSearchParams(search)).title).toBe(clientTitle(search));
        }
      }
    }
    for (const state of states) expect(pageMeta(new URLSearchParams(state)).title).toBe(clientTitle(state));
  });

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
      // Roman alone, so no image from another layer deep inside Orion can take the title.
      const search = `ra=${ra}&dec=${dec}&fov=${fov}&layers=roman`;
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

describe('layers in a link', () => {

  const reads: [string, LayerSet][] = [
    // Every link from before layers names none, and opens with all of them on.
    ['', ALL],
    ['?ra=83.8&dec=-5.39&fov=0.5', ALL],
    ['?layers=roman,webb', on('roman', 'webb')],
    ['?layers=webb,roman', on('roman', 'webb')],
    ['?layers=hubble', on('hubble')],
    ['?layers=roman,hubble,webb', ALL],
    ['?layers=none', on()],
    // Unknown ids are ignored, and case and spaces do not matter.
    ['?layers=roman,chandra', on('roman')],
    ['?layers=%20Webb%20,%20ROMAN', on('roman', 'webb')],
    ['?layers=roman,roman', on('roman')],
    ['?layers=roman%2Cwebb', on('roman', 'webb')],
    // "none" counts only alone.
    ['?layers=none,hubble', on('hubble')],
    // A value that names no known layer shows every layer rather than an empty sky.
    ['?layers=', ALL],
    ['?layers=chandra', ALL],
    ['?layers=,', ALL],
  ];
  for (const [search, layers] of reads) {
    test(`reads ${search || '(empty)'}`, () => {
      expect(readLink(search).layers).toEqual(layers);
    });
  }

  test('are left out when every one is on, so old links write as they always did', () => {
    const view = { ra: 83.8186, dec: -5.3897, fov: 0.25 };
    expect(writeLink({ view })).toBe('?ra=83.8186&dec=-5.3897&fov=0.25');
    expect(writeLink({ view, layers: on('webb', 'hubble', 'roman') })).toBe('?ra=83.8186&dec=-5.3897&fov=0.25');
    expect(writeLink({ backdrop: 'dss2' })).toBe('?bg=dss2');
  });

  test('are written bottom to top with plain commas, or as none', () => {
    const view = { ra: 83.8186, dec: -5.3897, fov: 0.25 };
    expect(writeLink({ view, backdrop: 'dss2', layers: on('webb', 'roman') })).toBe('?ra=83.8186&dec=-5.3897&fov=0.25&bg=dss2&layers=roman,webb');
    expect(writeLink({ layers: on('roman') })).toBe('?layers=roman');
    expect(writeLink({ layers: on() })).toBe('?layers=none');
  });

  test('every combination reads back as written, with the view and backdrop intact', () => {
    const view = { ra: 159.37, dec: -58.63, fov: 1.5 };
    for (let mask = 0; mask < 2 ** LAYER_IDS.length; mask++) {
      const layers = on(...LAYER_IDS.filter((_, i) => mask & (1 << i)));
      for (const shown of [view, null]) {
        const read = readLink(writeLink({ view: shown, backdrop: 'gaia', layers }));
        expect(read.layers).toEqual(layers);
        expect(read.backdrop).toBe('gaia');
        expect(read.view).toEqual(shown);
      }
    }
  });

  test("the link preview chooses among the link's layers, as the client does", () => {
    const orion = FOOTPRINTS.find((footprint) => footprint.image.id === 'orion')!;
    const [ra, dec] = vecToRadec(orion.center);
    const place = `ra=${ra}&dec=${dec}&fov=0.5`;
    expect(pageMeta(new URLSearchParams(`${place}&layers=roman`)).title).toBe('Orion Nebula · Fieldpost');
    expect(pageMeta(new URLSearchParams(`${place}&layers=roman`)).description).toContain(orion.image.blurb);
    // With Roman switched off, Roman's Orion is never named, whatever lies over it.
    for (const layers of ['hubble,webb', 'hubble', 'webb', 'none']) {
      expect(pageMeta(new URLSearchParams(`${place}&layers=${layers}`)).description).not.toContain(orion.image.blurb);
    }
    expect(pageMeta(new URLSearchParams(`${place}&layers=none`)).title).toBe('A sky view · Fieldpost');
  });
});

describe('the layer order in a link', () => {
  const view = { ra: 83.8186, dec: -5.3897, fov: 0.25 };
  const place = '?ra=83.8186&dec=-5.3897&fov=0.25';
  const reads: [string, LayerOrder][] = [
    // Every link from before the order could change names none, and opens in the default order.
    ['', DEFAULT_ORDER],
    ['?layers=webb,roman', DEFAULT_ORDER],
    ['?order=hubble,webb,roman', ['hubble', 'webb', 'roman']],
    ['?order=roman,hubble,webb', DEFAULT_ORDER],
    // Layers it leaves out go under the ones it names.
    ['?order=webb,roman', ['hubble', 'webb', 'roman']],
    // Unknown ids and repeats are ignored, and case and spaces do not matter.
    ['?order=%20Webb%20,ROMAN,chandra,HUBBLE', ['webb', 'roman', 'hubble']],
    ['?order=roman,roman,hubble', ['webb', 'roman', 'hubble']],
    ['?order=', DEFAULT_ORDER],
    ['?order=chandra', DEFAULT_ORDER],
  ];
  for (const [search, order] of reads) {
    test(`reads ${search || '(empty)'}`, () => {
      expect(readLink(search).order).toEqual(order);
    });
  }

  test('is left out in the default order, so every other link writes as it did', () => {
    expect(writeLink({ view, order: DEFAULT_ORDER })).toBe(place);
    expect(writeLink({ view, order: ['roman', 'hubble', 'webb'] })).toBe(place);
  });

  test('is written bottom to top, every layer named, after the layers on', () => {
    expect(writeLink({ view, order: ['hubble', 'webb', 'roman'] })).toBe(`${place}&order=hubble,webb,roman`);
    expect(writeLink({ layers: on('roman', 'webb'), order: ['webb', 'roman', 'hubble'] })).toBe(
      '?layers=roman,webb&order=webb,roman,hubble',
    );
  });

  test('keeps the place of a switched-off layer, so it returns there when switched back on', () => {
    const read = readLink(writeLink({ layers: on('roman'), order: ['roman', 'webb', 'hubble'] }));
    expect(read.layers).toEqual(on('roman'));
    expect(read.order).toEqual(['roman', 'webb', 'hubble']);
  });

  test('every order reads back as written, with the layers, the comparison and the view intact', () => {
    const orders: LayerOrder[] = [
      ['roman', 'hubble', 'webb'],
      ['roman', 'webb', 'hubble'],
      ['hubble', 'roman', 'webb'],
      ['hubble', 'webb', 'roman'],
      ['webb', 'roman', 'hubble'],
      ['webb', 'hubble', 'roman'],
    ];
    const compared: Comparison = { left: 'webb', right: 'roman', mode: 'fade', split: 30 };
    for (const order of orders) {
      for (const compare of [null, compared]) {
        const read = readLink(writeLink({ view, backdrop: 'dss2', layers: on('hubble', 'roman'), order, compare }));
        expect(read.order).toEqual(order);
        expect(read.layers).toEqual(on('hubble', 'roman'));
        expect(read.compare).toEqual(compare);
        expect(read.view).toEqual(view);
      }
    }
  });

  test('the link preview names the observation the order puts on top, as the client does', () => {
    const orion = FOOTPRINTS.find((footprint) => footprint.image.id === 'orion')!;
    const [ra, dec] = vecToRadec(orion.center);
    // Wide enough that only Roman's Orion field looks large, yet an ESA image lies under the center.
    const search = `ra=${ra}&dec=${dec}`;
    const topmost = (order: string) => pageMeta(new URLSearchParams(`${search}&fov=0.2&order=${order}`)).title;
    expect(topmost('hubble,webb,roman')).toBe('Orion Nebula · Fieldpost');
    const under = observationAt(orion.center, 0.2, ALL, stackFor(DEFAULT_ORDER))!;
    expect(under.image.id).not.toBe('orion');
    expect(topmost('roman,hubble,webb')).toBe(`${under.image.title} · Fieldpost`);
  });
});

describe('comparisons in a link', () => {
  const view = { ra: 83.8186, dec: -5.3897, fov: 0.25 };
  const place = '?ra=83.8186&dec=-5.3897&fov=0.25';
  const compare = (left: LayerId, right: LayerId, mode: Comparison['mode'] = 'divider', split = 50): Comparison => ({
    left,
    right,
    mode,
    split,
  });

  const reads: [string, Comparison | null][] = [
    // Links from before compare name none, and open the plain view.
    ['', null],
    [place, null],
    [`${place}&layers=roman,webb`, null],
    // Left then right, with the divider at 50 unless the link says otherwise.
    ['?cmp=hubble,roman', compare('hubble', 'roman')],
    ['?cmp=roman,hubble', compare('roman', 'hubble')],
    ['?cmp=webb,hubble', compare('webb', 'hubble')],
    ['?cmp=%20Webb%20,ROMAN', compare('webb', 'roman')],
    ['?cmp=hubble%2Croman', compare('hubble', 'roman')],
    ['?cmp=hubble,roman&mode=fade', compare('hubble', 'roman', 'fade')],
    ['?cmp=hubble,roman&mode=BLINK', compare('hubble', 'roman', 'blink')],
    ['?cmp=hubble,roman&mode=divider', compare('hubble', 'roman')],
    // A mode from a later version still compares, with the divider.
    ['?cmp=hubble,roman&mode=wipe', compare('hubble', 'roman')],
    ['?cmp=hubble,roman&split=40', compare('hubble', 'roman', 'divider', 40)],
    ['?cmp=hubble,roman&mode=fade&split=0', compare('hubble', 'roman', 'fade', 0)],
    // The split is a whole percent, from 0 to 100.
    ['?cmp=hubble,roman&split=33.6', compare('hubble', 'roman', 'divider', 34)],
    ['?cmp=hubble,roman&split=-20', compare('hubble', 'roman', 'divider', 0)],
    ['?cmp=hubble,roman&split=250', compare('hubble', 'roman', 'divider', 100)],
    ['?cmp=hubble,roman&split=half', compare('hubble', 'roman')],
    ['?cmp=hubble,roman&split=', compare('hubble', 'roman')],
    // A mode or a split with nothing to compare says nothing.
    ['?mode=fade&split=30', null],
    ['?cmp=&mode=fade', null],
  ];
  for (const [search, expected] of reads) {
    test(`reads ${search || '(empty)'}`, () => {
      const link = readLink(search);
      expect(link.compare).toEqual(expected);
      expect(link.compareRefused).toBe(false);
    });
  }

  // Each of these asks for a comparison, and none can be shown.
  const refused = [
    '?cmp=hubble,chandra',
    '?cmp=chandra,roman',
    '?cmp=chandra,spitzer&mode=fade',
    '?cmp=hubble',
    '?cmp=hubble,hubble',
    '?cmp=hubble,roman,webb',
    '?cmp=hubble,',
    '?cmp=,',
  ];
  for (const search of refused) {
    test(`refuses ${search}, and opens the plain view with the rest of the link intact`, () => {
      const link = readLink(`${place}&bg=dss2&layers=roman,webb&${search.slice(1)}`);
      expect(link.compare).toBeNull();
      expect(link.compareRefused).toBe(true);
      expect(link.view).toEqual(view);
      expect(link.backdrop).toBe('dss2');
      expect(link.layers).toEqual(new Set(['roman', 'webb']));
    });
  }

  test('only layers that hold observations can be compared', () => {
    for (const layer of LAYER_IDS) {
      const other = LAYER_IDS.find((id) => id !== layer)!;
      expect(readLink(`?cmp=${layer},${other}`).compareRefused).toBe(!CATALOG_LAYERS.includes(layer));
    }
  });

  test('the divider, the split at 50 and blink’s unused split are left out', () => {
    expect(writeLink({ view, compare: compare('hubble', 'roman') })).toBe(`${place}&cmp=hubble,roman`);
    expect(writeLink({ view, compare: compare('hubble', 'roman', 'fade') })).toBe(
      `${place}&cmp=hubble,roman&mode=fade`,
    );
    expect(writeLink({ view, compare: compare('roman', 'webb', 'divider', 40) })).toBe(
      `${place}&cmp=roman,webb&split=40`,
    );
    expect(writeLink({ view, compare: compare('hubble', 'roman', 'blink', 40) })).toBe(
      `${place}&cmp=hubble,roman&mode=blink`,
    );
    expect(writeLink({ compare: compare('hubble', 'roman') })).toBe('?cmp=hubble,roman');
  });

  test('a split from a drag is written as the whole percent it rounds to', () => {
    expect(writeLink({ compare: compare('hubble', 'roman', 'divider', 37.4) })).toBe(
      '?cmp=hubble,roman&split=37',
    );
    expect(writeLink({ compare: compare('hubble', 'roman', 'fade', 49.6) })).toBe(
      '?cmp=hubble,roman&mode=fade',
    );
  });

  test('without a comparison, a link writes exactly as it did before compare', () => {
    expect(writeLink({ view, backdrop: 'dss2', layers: new Set(['roman']), compare: null })).toBe(
      writeLink({ view, backdrop: 'dss2', layers: new Set(['roman']) }),
    );
    expect(writeLink({ view, backdrop: 'dss2', layers: new Set(['roman']) })).toBe(`${place}&bg=dss2&layers=roman`);
  });

  test('every comparison reads back as written, with the view, backdrop and layers intact', () => {
    for (const left of CATALOG_LAYERS) {
      for (const right of CATALOG_LAYERS) {
        if (left === right) continue;
        for (const mode of COMPARE_MODES) {
          for (const split of [0, 5, 37, 50, 63, 100]) {
            for (const shown of [view, null]) {
              const written = compare(left, right, mode, split);
              const read = readLink(writeLink({ view: shown, backdrop: 'gaia', layers: new Set(['hubble']), compare: written }));
              // Blink does not use the split, so it does not keep it.
              expect(read.compare).toEqual(mode === 'blink' ? { ...written, split: 50 } : written);
              expect(read.view).toEqual(shown);
              expect(read.backdrop).toBe('gaia');
              expect(read.layers).toEqual(new Set(['hubble']));
            }
          }
        }
      }
    }
  });
});

describe('the preview of a compare link', () => {
  const at = (id: string, fov: number) => {
    const footprint = FOOTPRINTS.find((candidate) => candidate.image.id === id)!;
    const [ra, dec] = vecToRadec(footprint.center);
    return `ra=${ra}&dec=${dec}&fov=${fov}`;
  };

  test('names both sides, left first, and the observation the view is in', () => {
    expect(pageMeta(new URLSearchParams(`${at('orion', 1.6)}&cmp=hubble,roman`)).title).toBe(
      'Hubble and Roman, Orion Nebula · Fieldpost',
    );
    expect(pageMeta(new URLSearchParams(`${at('orion', 1.6)}&cmp=roman,hubble&mode=fade`)).title).toBe(
      'Roman and Hubble, Orion Nebula · Fieldpost',
    );
    // Zoomed in on Webb's Cosmic Cliffs, it is the observation the view is in.
    expect(pageMeta(new URLSearchParams(`${at('webb-weic2205a', 0.15)}&cmp=webb,roman`)).title).toBe(
      'Webb and Roman, Cosmic Cliffs · Fieldpost',
    );
  });

  test('chooses among the two layers compared, whatever the plain view has on', () => {
    // With only Hubble on in the plain view, the comparison still lets Roman's Orion take the title.
    const search = `${at('orion', 1.6)}&layers=hubble&cmp=webb,roman`;
    expect(pageMeta(new URLSearchParams(search)).title).toBe('Webb and Roman, Orion Nebula · Fieldpost');
    expect(pageMeta(new URLSearchParams(search)).description).toContain(
      FOOTPRINTS.find((footprint) => footprint.image.id === 'orion')!.image.blurb,
    );
  });

  test('outside every observation, and at home, says what is compared', () => {
    expect(pageMeta(new URLSearchParams('ra=150&dec=20&fov=10&cmp=hubble,roman')).title).toBe(
      'Hubble and Roman compared · Fieldpost',
    );
    expect(pageMeta(new URLSearchParams('cmp=hubble,roman&mode=blink')).title).toBe('Hubble and Roman compared · Fieldpost');
  });

  test('a refused comparison is titled as the plain view', () => {
    expect(pageMeta(new URLSearchParams(`${at('orion', 1.6)}&layers=roman&cmp=hubble,chandra`)).title).toBe(
      'Orion Nebula · Fieldpost',
    );
  });
});
