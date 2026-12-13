import { describe, expect, test } from 'bun:test';
import { CATALOG } from '../shared/catalog';
import {
  FOOTPRINTS,
  footprintOf,
  framingView,
  homeView,
  labelFade,
  nested,
  observationAt,
  skyLabel,
  stackFor,
  orderShowing,
  stackIndex,
  stackOrder,
  STACK,
} from '../shared/footprint';
import { ALL_LAYERS, DEFAULT_ORDER, LAYER_IDS, type LayerId, type LayerOrder } from '../shared/layers';
import { radecToVec, vecToRadec } from '../src/sky/coords';
import { FIRST_IMAGE_ORDER, LEVELS_PER_OBSERVATION, tileDrawOrder } from '../src/viewer/draw-order';
import { SURVEYS } from '../src/viewer/surveys';
import { SkyView } from '../src/viewer/view';
import { esaImage } from './esa-fixtures';

const orion = FOOTPRINTS.find((footprint) => footprint.image.id === 'orion')!;
const [ra, dec] = vecToRadec(orion.center);

// Made-up observations centered on Roman's Orion field, as the real ESA ones are.
/** Hubble's wide mosaic: 0.25° across. */
const hubbleWide = footprintOf(esaImage('hubble', 'wide', [ra, dec], [18000, 18000], 0.05));
/** A small Hubble frame inside it: 0.07° across. */
const hubbleSmall = footprintOf(esaImage('hubble', 'small', [ra, dec], [5000, 5000], 0.05));
/** A Webb frame larger than the small Hubble one, but smaller than the wide one: 0.13° across. */
const webb = footprintOf(esaImage('webb', 'frame', [ra, dec], [14575, 8441], 0.031));
/** A Webb frame beside the center, holding none of it. */
const webbAside = footprintOf(esaImage('webb', 'aside', [ra + 0.5, dec], [4000, 4000], 0.031));

/** Roman's six, which these tests stack the made-up images over, whatever the real ESA records hold. */
const roman = FOOTPRINTS.filter((footprint) => footprint.image.layer === 'roman');
const stack = stackOrder([webbAside, webb, hubbleSmall, ...roman, hubbleWide]);
const center = orion.center;
const on = (...layers: LayerId[]) => new Set(layers);

describe('the stacking rule', () => {
  test('layer first, then the larger footprint under the smaller', () => {
    const ids = stack.map((footprint) => footprint.image.id);
    // Roman's six by size, largest first.
    expect(ids.slice(0, 6)).toEqual(['galactic-center', 'orion', 'lmc', 'carina', 'abell-3128', 'fornax-a']);
    // Webb over Hubble even where the Webb frame is larger than a Hubble one.
    expect(ids.slice(6)).toEqual(['hubble-wide', 'hubble-small', 'webb-frame', 'webb-aside']);
    expect(webb.area).toBeGreaterThan(hubbleSmall.area);
  });

  test('does not depend on the order it is given', () => {
    expect(stackOrder([...stack].reverse())).toEqual(stack);
  });

  test('follows the layer order the visitor picks, with size still deciding within a layer', () => {
    const romanOnTop: LayerOrder = ['hubble', 'webb', 'roman'];
    const ids = stackOrder(stack, romanOnTop).map((footprint) => footprint.image.id);
    expect(ids.slice(0, 4)).toEqual(['hubble-wide', 'hubble-small', 'webb-frame', 'webb-aside']);
    expect(ids.slice(4)).toEqual(['galactic-center', 'orion', 'lmc', 'carina', 'abell-3128', 'fornax-a']);
    // Hubble over Webb, the other way round from the default.
    const hubbleOnTop = stackOrder(stack, ['roman', 'webb', 'hubble']).map((footprint) => footprint.image.id);
    expect(hubbleOnTop.slice(6)).toEqual(['webb-frame', 'webb-aside', 'hubble-wide', 'hubble-small']);
  });

  test("the catalog's stack for an order is the same array each time, and STACK for the default", () => {
    expect(stackFor(DEFAULT_ORDER)).toBe(STACK);
    expect(stackFor(['webb', 'roman', 'hubble'])).toBe(stackFor(['webb', 'roman', 'hubble']));
    expect(stackFor(['webb', 'roman', 'hubble'])).toEqual(stackOrder(FOOTPRINTS, ['webb', 'roman', 'hubble']));
  });

  test("a footprint's place follows the order it is asked about", () => {
    const order: LayerOrder = ['hubble', 'webb', 'roman'];
    for (const footprint of FOOTPRINTS) {
      expect(stackFor(order)[stackIndex(footprint, order)]).toBe(footprint);
      expect(STACK[stackIndex(footprint)]).toBe(footprint);
    }
    // Roman's fields move from the bottom of the stack to the top.
    const orionNow = stackIndex(orion, order);
    expect(orionNow).toBeGreaterThan(stackIndex(orion));
    expect(stackFor(order).slice(orionNow + 1).every((footprint) => footprint.image.layer === 'roman')).toBe(true);
  });

  test("the catalog's stack holds every observation once, Roman at the bottom", () => {
    expect(new Set(STACK)).toEqual(new Set(FOOTPRINTS));
    expect(STACK.length).toBe(CATALOG.length);
    const firstOther = STACK.findIndex((footprint) => footprint.image.layer !== 'roman');
    if (firstOther >= 0) expect(STACK.slice(firstOther).every((footprint) => footprint.image.layer !== 'roman')).toBe(true);
  });
});

describe('the draw order', () => {
  test('every tile of a higher observation is drawn over every tile of a lower one', () => {
    for (let i = 1; i < stack.length; i++) {
      const below = stack[i - 1]!.image.pyramid;
      expect(tileDrawOrder(i, 0)).toBeGreaterThan(tileDrawOrder(i - 1, below.maxLevel));
    }
  });

  test('within one observation, finer levels are drawn over coarser ones', () => {
    for (let level = 1; level < LEVELS_PER_OBSERVATION; level++) {
      expect(tileDrawOrder(3, level)).toBeGreaterThan(tileDrawOrder(3, level - 1));
    }
  });

  test('every observation is drawn over every backdrop tile', () => {
    // A HiPS tile is ordered by its HEALPix order (src/viewer/hips-layer.ts).
    for (const survey of SURVEYS) expect(survey.maxOrder).toBeLessThan(FIRST_IMAGE_ORDER);
    expect(tileDrawOrder(0, 0)).toBe(FIRST_IMAGE_ORDER);
  });

  test("every catalog pyramid's levels fit in its share of orders", () => {
    for (const image of CATALOG) expect(image.pyramid.maxLevel).toBeLessThan(LEVELS_PER_OBSERVATION);
  });
});

describe('the selected observation', () => {
  test('is the topmost one under the center', () => {
    expect(observationAt(center, 0.05, ALL_LAYERS, stack)).toBe(webb);
    expect(observationAt(center, undefined, ALL_LAYERS, stack)).toBe(webb);
  });

  test('follows the layer order: a layer moved to the top takes the selection where it is large', () => {
    const romanOnTop = stackOrder(stack, ['hubble', 'webb', 'roman']);
    // Roman on top: its Orion field covers the images inside it.
    expect(observationAt(center, 0.05, ALL_LAYERS, romanOnTop)).toBe(orion);
    expect(observationAt(center, undefined, ALL_LAYERS, romanOnTop)).toBe(orion);
    // Hubble over Webb: Hubble's small frame is the topmost under the center.
    expect(observationAt(center, undefined, ALL_LAYERS, stackOrder(stack, ['roman', 'webb', 'hubble']))).toBe(hubbleSmall);
  });

  test('is never in a switched-off layer', () => {
    expect(observationAt(center, 0.05, on('roman', 'hubble'), stack)).toBe(hubbleSmall);
    expect(observationAt(center, 0.05, on('roman', 'webb'), stack)).toBe(webb);
    expect(observationAt(center, 0.05, on('roman'), stack)).toBe(orion);
    expect(observationAt(center, 0.05, on('hubble'), stack)).toBe(hubbleSmall);
    expect(observationAt(center, 0.05, on(), stack)).toBeNull();
  });

  test('a hidden layer is never selected, anywhere around the field', () => {
    for (const layers of [on('roman'), on('roman', 'hubble'), on('hubble'), on('webb'), on()]) {
      for (let x = -1; x <= 1; x += 0.05) {
        for (let y = -1; y <= 1; y += 0.05) {
          for (const fov of [undefined, 0.02, 0.3, 3]) {
            const found = observationAt(radecToVec(ra + x, dec + y), fov, layers, stack);
            if (found) expect(layers.has(found.image.layer)).toBe(true);
          }
        }
      }
    }
  });

  test('a smaller image drawn over a larger one takes the selection only once it looks large', () => {
    // At 4° only Roman's field is more than a speck.
    expect(observationAt(center, 4, ALL_LAYERS, stack)).toBe(orion);
    // At 1.2° the wide Hubble mosaic is more than a speck, but small beside Roman's field under it.
    expect(observationAt(center, 1.2, ALL_LAYERS, stack)).toBe(orion);
    // At 0.5° it fills most of the screen, and the Webb frame drawn over it does not yet.
    expect(observationAt(center, 0.5, ALL_LAYERS, stack)).toBe(hubbleWide);
    // With nothing larger under it, an image that is more than a speck holds the selection.
    expect(observationAt(center, 1.2, on('hubble', 'webb'), stack)).toBe(hubbleWide);
  });

  const viewports = [
    { width: 1440, height: 900 },
    { width: 390, height: 844 },
    { width: 2560, height: 1080 },
  ];

  test("picking a catalog observation selects it, unless a larger one is drawn over it", () => {
    // The panel flies to framingView. Roman's Orion field has Hubble's mosaic over its middle,
    // and that mosaic has a smaller Hubble frame over its own: neither may steal the pick.
    // Webb's Cosmic Cliffs is drawn over Hubble's NGC 3324 and is larger, so it does show there,
    // until the pick raises Hubble over Webb (orderShowing, below).
    for (const footprint of STACK) {
      for (const viewport of viewports) {
        const view = framingView(footprint, viewport);
        const found = observationAt(radecToVec(view.ra, view.dec), view.fov);
        const largerOnTop = found !== null && stackIndex(found) > stackIndex(footprint) && found.radius >= footprint.radius;
        expect(found === footprint || largerOnTop).toBe(true);
      }
    }
  });

  test('picking any catalog observation selects it, in every layer order, once a larger one over it is moved under', () => {
    const orders = LAYER_IDS.flatMap((a) =>
      LAYER_IDS.flatMap((b) => LAYER_IDS.filter((c) => c !== a && c !== b && a !== b).map((c): LayerOrder => [a, b, c])),
    );
    expect(orders.length).toBe(6);
    for (const order of orders) {
      for (const footprint of FOOTPRINTS) {
        for (const viewport of viewports) {
          const flownIn = orderShowing(footprint, viewport, ALL_LAYERS, order);
          const view = framingView(footprint, viewport);
          expect(observationAt(radecToVec(view.ra, view.dec), view.fov, ALL_LAYERS, stackFor(flownIn))).toBe(footprint);
          // The order changes only when it has to.
          if (observationAt(footprint.center, view.fov, ALL_LAYERS, stackFor(order)) === footprint) expect(flownIn).toBe(order);
        }
      }
    }
  });

  test('a pick raises its layer only over a larger image that would hide it', () => {
    const ngc3324 = FOOTPRINTS.find((footprint) => footprint.image.id === 'hubble-opo0834a')!;
    const viewport = { width: 1440, height: 900 };
    // Webb's Cosmic Cliffs is larger and covers most of it, so Hubble goes over Webb.
    expect(orderShowing(ngc3324, viewport, ALL_LAYERS, DEFAULT_ORDER)).toEqual(['roman', 'webb', 'hubble']);
    // With Webb switched off, nothing hides it.
    expect(orderShowing(ngc3324, viewport, on('roman', 'hubble'), DEFAULT_ORDER)).toBe(DEFAULT_ORDER);
    // Roman's Orion field is never hidden by the smaller images over its middle.
    expect(orderShowing(orion, viewport, ALL_LAYERS, DEFAULT_ORDER)).toBe(DEFAULT_ORDER);
    // With Roman on top, a pick inside a Roman field brings its own layer up.
    const orionBar = FOOTPRINTS.find((footprint) => footprint.image.id === 'webb-weic2315b')!;
    expect(orderShowing(orionBar, viewport, ALL_LAYERS, ['hubble', 'webb', 'roman'])).toEqual(['hubble', 'roman', 'webb']);
  });

  test('a footprint that does not hold the center is passed over', () => {
    expect(webbAside.plane.contains(center)).toBe(false);
    expect(observationAt(webbAside.center, 0.05, ALL_LAYERS, stack)).toBe(webbAside);
  });
});

describe('sky labels', () => {
  const view = new SkyView();
  view.resize(1440, 900);
  const prominence = (footprint: typeof orion, layers = ALL_LAYERS) => skyLabel(footprint, view, layers, stack).prominence;

  test('at home only Roman fields are named, not the images inside them', () => {
    view.set(homeView(view));
    for (const footprint of stack.filter((footprint) => footprint.image.layer === 'roman')) {
      expect(prominence(footprint)).toBe(labelFade(footprint, view).prominence);
    }
    expect(prominence(orion)).toBe(1);
    for (const inside of [hubbleWide, hubbleSmall, webb]) expect(prominence(inside)).toBe(0);
  });

  test("an image inside a field is named once the field's own label has faded, and only the outermost", () => {
    view.set({ ra, dec, fov: 3 });
    // Roman's Orion now fills the screen and the wide Hubble mosaic is still a speck.
    expect(labelFade(orion, view).prominence).toBe(0);
    expect(labelFade(hubbleWide, view).prominence).toBe(1);
    expect(prominence(hubbleWide)).toBe(1);
    expect(prominence(hubbleSmall)).toBe(0);
    expect(prominence(webb)).toBe(0);
  });

  test('fades in as the label holding it back fades out', () => {
    // Halfway through Roman's Orion fading, an image inside shows at half strength.
    let fov = 3;
    for (let i = 0; i < 60; i++) {
      view.set({ ra, dec, fov });
      const holder = labelFade(orion, view).prominence;
      expect(prominence(hubbleWide)).toBeCloseTo(labelFade(hubbleWide, view).prominence * (1 - holder), 9);
      fov *= 1.05;
    }
  });

  test('a switched-off layer is never named, and never holds back a name', () => {
    view.set({ ra, dec, fov: 3 });
    expect(prominence(hubbleWide, on('roman', 'webb'))).toBe(0);
    // With the wide Hubble mosaic off, the Webb frame inside it is named at once.
    expect(prominence(webb, on('roman', 'webb'))).toBe(1);
    view.set(homeView(view));
    expect(prominence(orion, on('hubble', 'webb'))).toBe(0);
    expect(prominence(hubbleWide, on('hubble', 'webb'))).toBe(1);
  });

  test('two observations are nested when the smaller one lies inside the larger, whichever is asked first', () => {
    expect(nested(orion, hubbleWide, stack)).toBe(true);
    expect(nested(hubbleWide, orion, stack)).toBe(true);
    // Two levels down counts too.
    expect(nested(hubbleSmall, orion, stack)).toBe(true);
    // The Webb frame beside the center is inside Roman's field but not inside Hubble's mosaic.
    expect(nested(webbAside, orion, stack)).toBe(true);
    expect(nested(webbAside, hubbleWide, stack)).toBe(false);
    expect(nested(orion, orion, stack)).toBe(false);
  });

  test('the labels of two nested observations are never both clear', () => {
    for (let fov = 40; fov > 0.05; fov *= 0.9) {
      view.set({ ra, dec, fov });
      for (const a of stack) {
        for (const b of stack) {
          if (nested(a, b, stack)) expect(prominence(a) + prominence(b)).toBeLessThanOrEqual(1 + 1e-9);
        }
      }
    }
  });
});
