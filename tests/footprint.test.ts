import { describe, expect, test } from 'bun:test';
import { CATALOG } from '../shared/catalog';
import {
  FOOTPRINTS,
  footprintOf,
  framingView,
  homeView,
  labelFade,
  observationAt,
  stackIndex,
  type Footprint,
  type Insets,
} from '../shared/footprint';
import { ALL_LAYERS } from '../shared/layers';
import { radecToVec } from '../src/sky/coords';
import { MAX_FOV, SkyView, type ViewState } from '../src/viewer/view';
import { esaImage } from './esa-fixtures';

const SCREENS = [
  [1440, 900],
  [390, 844],
  [360, 640],
  [844, 390],
  [2560, 1440],
  [1024, 1366],
] as const;

function viewAt(state: ViewState, width: number, height: number): SkyView {
  const view = new SkyView();
  view.resize(width, height);
  view.set(state);
  return view;
}

function centerOf(view: SkyView): Footprint | null {
  return observationAt(view.forward, view.fov);
}

/**
 * Whether a view selected this footprint, judged on its own geometry: with
 * nothing else in the stack, so an observation stacked over it cannot hide it.
 */
function selectsAlone(view: SkyView, footprint: Footprint): boolean {
  return observationAt(view.forward, view.fov, ALL_LAYERS, [footprint]) === footprint;
}

/** True when the catalog-wide selection is this footprint, or one stacked over it. */
function itOrAbove(found: Footprint | null, footprint: Footprint): boolean {
  return found === footprint || (found !== null && stackIndex(found) > stackIndex(footprint));
}

/** The field, in degrees, at which a view centered on an observation starts to select it. */
function selectionEdge(footprint: Footprint): number {
  const center = footprint.center;
  let wide = 150;
  let narrow = 0.01;
  for (let i = 0; i < 60; i++) {
    const mid = Math.sqrt(wide * narrow);
    if (observationAt(center, mid, ALL_LAYERS, [footprint]) === footprint) narrow = mid;
    else wide = mid;
  }
  return narrow;
}

describe('footprints', () => {
  test('one per observation, in catalog order, reused by footprintOf', () => {
    expect(FOOTPRINTS.map((footprint) => footprint.image.id)).toEqual(CATALOG.map((image) => image.id));
    for (const image of CATALOG) expect(footprintOf(image)).toBe(FOOTPRINTS.find((f) => f.image === image)!);
  });

  test('every observation is found from its own middle', () => {
    for (const footprint of FOOTPRINTS) {
      const { image, plane } = footprint;
      const middle = plane.pixelToWorld(image.width / 2, image.height / 2);
      const length = Math.hypot(...middle);
      const direction = middle.map((v) => v / length) as typeof middle;
      expect(observationAt(direction, undefined, ALL_LAYERS, [footprint])?.image.id).toBe(image.id);
      // A field of zero or less counts as no field.
      expect(observationAt(direction, 0, ALL_LAYERS, [footprint])?.image.id).toBe(image.id);
      expect(observationAt(direction, -1, ALL_LAYERS, [footprint])?.image.id).toBe(image.id);
      // In the whole catalog, an observation stacked over it may cover its middle.
      expect(itOrAbove(observationAt(direction), footprint)).toBe(true);
    }
  });

  test('a view between the observations is in none of them', () => {
    expect(observationAt(radecToVec(10, 40))).toBeNull();
    expect(observationAt(radecToVec(10, 40), 1)).toBeNull();
  });
});

describe('framing one observation', () => {
  test('a view framed on an observation selects it, on any screen', () => {
    for (const [width, height] of SCREENS) {
      for (const footprint of FOOTPRINTS) {
        const view = viewAt(framingView(footprint, { width, height }), width, height);
        expect(selectsAlone(view, footprint)).toBe(true);
        expect(itOrAbove(centerOf(view), footprint)).toBe(true);
      }
    }
  });

  test('the framing view holds the whole outline, with a margin', () => {
    for (const [width, height] of SCREENS) {
      for (const footprint of FOOTPRINTS) {
        const { image, plane } = footprint;
        const view = viewAt(framingView(footprint, { width, height }), width, height);
        let reachX = 0;
        let reachY = 0;
        // Corners and points along each edge: a straight edge on the image plane bows on the sky.
        for (let t = 0; t <= 1; t += 0.125) {
          for (const [x, y] of [
            [t * image.width, 0],
            [t * image.width, image.height],
            [0, t * image.height],
            [image.width, t * image.height],
          ] as const) {
            const point = plane.pixelToWorld(x, y);
            const length = Math.hypot(...point);
            const at = view.worldToScreen(point.map((v) => v / length) as typeof point)!;
            reachX = Math.max(reachX, Math.abs(at[0] - width / 2) / (width / 2));
            reachY = Math.max(reachY, Math.abs(at[1] - height / 2) / (height / 2));
          }
        }
        // IMAGE_FIT: the tighter axis fills 88% of the viewport, and nothing spills past it.
        expect(Math.max(reachX, reachY)).toBeLessThanOrEqual(0.881);
        expect(Math.max(reachX, reachY)).toBeGreaterThan(0.85);
      }
    }
  });
});

describe('the home view', () => {
  const INSETS: Insets[] = [
    { top: 0, right: 0, bottom: 0, left: 0 },
    { top: 48, right: 72, bottom: 96, left: 72 },
    { top: 48, right: 72, bottom: 96, left: 360 },
  ];

  /** Viewport positions of every Roman field's center in the home view. */
  function fieldsAtHome(width: number, height: number, insets: Insets) {
    const state = homeView({ width, height }, insets);
    const view = viewAt(state, width, height);
    // Only Roman's fields: home fits the Roman layer alone.
    const fields = FOOTPRINTS.filter((footprint) => footprint.image.layer === 'roman');
    return { fov: state.fov, at: fields.map(({ center }) => view.worldToScreen(center)!) };
  }

  test('keeps every field inside the insets, phone portrait included', () => {
    for (const [width, height] of SCREENS) {
      for (const insets of INSETS) {
        // Skip a panel inset wider than half the screen: the viewer drops those too.
        if (insets.left > width / 2) continue;
        const { fov, at } = fieldsAtHome(width, height, insets);
        // Past MAX_FOV the view cannot widen further. See the next test.
        if (fov >= MAX_FOV) continue;
        for (const [x, y] of at) {
          expect(x).toBeGreaterThanOrEqual(insets.left - 0.5);
          expect(x).toBeLessThanOrEqual(width - insets.right + 0.5);
          expect(y).toBeGreaterThanOrEqual(insets.top - 0.5);
          expect(y).toBeLessThanOrEqual(height - insets.bottom + 0.5);
        }
      }
    }
    // Phone portrait with no insets needs about 149°, just inside the limit.
    expect(fieldsAtHome(390, 844, INSETS[0]!).fov).toBeLessThan(MAX_FOV);
  });

  test('on a portrait screen with insets, stops at MAX_FOV with every field still on screen', () => {
    // The six fields span about 150° of sky, so a portrait screen cannot also
    // keep side insets clear: the outermost fields land at its edges instead.
    for (const [width, height] of [[390, 844], [360, 640], [1024, 1366]] as const) {
      const { fov, at } = fieldsAtHome(width, height, INSETS[1]!);
      expect(fov).toBe(MAX_FOV);
      for (const [x, y] of at) {
        expect(x).toBeGreaterThanOrEqual(0);
        expect(x).toBeLessThanOrEqual(width);
        expect(y).toBeGreaterThanOrEqual(0);
        expect(y).toBeLessThanOrEqual(height);
      }
    }
  });

  test('is in no observation, on a phone or a desktop', () => {
    for (const [width, height] of SCREENS) {
      const view = viewAt(homeView({ width, height }, INSETS[1]!), width, height);
      expect(centerOf(view)).toBeNull();
    }
  });

  test('never narrows past the default link field, however large the screen', () => {
    expect(homeView({ width: 5120, height: 2880 }).fov).toBeGreaterThanOrEqual(100);
  });

  test('fits only the Roman layer, so an observation far from its fields never moves it', () => {
    const andromeda = footprintOf(esaImage('hubble', 'andromeda', [10.68, 41.27], [40000, 12000], 0.05));
    for (const [width, height] of SCREENS) {
      for (const insets of INSETS) {
        const viewport = { width, height };
        expect(homeView(viewport, insets, [...FOOTPRINTS, andromeda])).toEqual(homeView(viewport, insets));
      }
    }
    // It fits the Roman fields it is given: on a phone, four of them fit closer than six.
    const phone = { width: 390, height: 844 };
    const four = FOOTPRINTS.filter((footprint) => !['galactic-center', 'orion'].includes(footprint.image.id));
    expect(homeView(phone, INSETS[0], four).fov).toBeLessThan(homeView(phone, INSETS[0]).fov);
  });
});

describe('selection and sky labels', () => {
  test('an observation counts once its radius spans 8% of the short side, on any screen', () => {
    for (const footprint of FOOTPRINTS) {
      const edge = selectionEdge(footprint);
      for (const [width, height] of SCREENS) {
        const view = new SkyView();
        view.resize(width, height);
        view.set({ fov: edge });
        // Aim straight at the observation, so its radius is measured at the center of the view.
        view.panToKeep(footprint.center, width / 2, height / 2);
        const { radius } = labelFade(footprint, view);
        expect(radius / Math.min(width, height)).toBeCloseTo(0.08, 3);
      }
    }
  });

  test('labels start fading where selection starts, and are gone at twice the size', () => {
    for (const footprint of FOOTPRINTS) {
      const edge = selectionEdge(footprint);
      const at = (fov: number) => {
        const view = new SkyView();
        view.resize(1440, 900);
        view.set({ fov });
        view.panToKeep(footprint.center, 720, 450);
        return { selected: selectsAlone(view, footprint), ...labelFade(footprint, view) };
      };
      // Just too small to select: the label is fully shown.
      const before = at(edge * 1.01);
      expect(before.selected).toBe(false);
      expect(before.prominence).toBe(1);
      // Just large enough to select: the label has begun to fade.
      const after = at(edge / 1.01);
      expect(after.selected).toBe(true);
      expect(after.prominence).toBeLessThan(1);
      expect(after.prominence).toBeGreaterThan(0.9);
      // Twice the selecting size, and a little more: the label is gone.
      expect(at(edge / 2.02).prominence).toBe(0);
      expect(at(edge / 1.98).prominence).toBeGreaterThan(0);
    }
  });

  test('a wide view centered on a speck of an observation is not in it', () => {
    const carina = FOOTPRINTS.find((footprint) => footprint.image.id === 'carina')!;
    const roman = new Set(['roman'] as const);
    expect(observationAt(carina.center, 108, roman)).toBeNull();
    expect(observationAt(carina.center, 8, roman)).toBe(carina);
    // The share depends on the field alone, so the same link selects the same observation on any screen.
    expect(observationAt(carina.center, 150, roman)).toBeNull();
  });
});
