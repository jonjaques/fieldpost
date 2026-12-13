import { describe, expect, test } from 'bun:test';
import { FOOTPRINTS, homeView, skyLabel } from '../shared/footprint';
import { ALL_LAYERS } from '../shared/layers';
import { skyLabels, type Box } from '../src/app/sky-labels';
import { SkyView } from '../src/viewer/view';

const fields = FOOTPRINTS.filter(({ image }) => image.layer === 'roman');

function home(width: number, height: number) {
  const view = new SkyView();
  view.resize(width, height);
  view.set(homeView(view, { top: 48, right: 72, bottom: 96, left: width < 640 ? 72 : 384 }));
  return view;
}

// Room for the names in the system font, plus the extra hit area on a phone.
function sizes(touch: boolean, narrow = false) {
  const widths = new Map([
    ['galactic-center', 104],
    ['orion', 92],
    ['carina', 156],
    ['lmc', 154],
    ['fornax-a', 68],
    ['abell-3128', 78],
  ]);
  return new Map(fields.map(({ image }) => {
    const text = widths.get(image.id) ?? 100;
    const width = narrow ? Math.min(text, 112) : text + (touch ? 16 : 0);
    const height = touch ? 44 : text > width ? 36 : 20;
    return [image.id, { width, height }] as const;
  }));
}

function overlaps(a: Box, b: Box) {
  return a.left < b.right && a.right > b.left && a.top < b.bottom && a.bottom > b.top;
}

// The panel, the toolbar, the readout and the credits on a 1280 by 800 screen.
const WIDE_CONTROLS: Box[] = [
  { left: 16, top: 16, right: 328, bottom: 680 },
  { left: 1060, top: 16, right: 1264, bottom: 310 },
  { left: 16, top: 700, right: 192, bottom: 784 },
  { left: 816, top: 730, right: 1264, bottom: 784 },
];

type Markers = ReturnType<typeof skyLabels>;

/** How far each name moved against its own ring's rim between two frames, in CSS pixels. */
function shifts(before: Markers, after: Markers) {
  const moved = new Map<string, number>();
  for (const [id, now] of after) {
    const was = before.get(id);
    if (!was?.tag || !now.tag) continue;
    const dx = now.tag.left - now.x - (was.tag.left - was.x);
    const dy = now.tag.top - now.y - (was.tag.top - was.y);
    // A ring grows as the view zooms in. A name that rides its rim has not moved.
    const grown = (now.diameter - was.diameter) / 2;
    moved.set(id, Math.min(Math.hypot(dx, dy), Math.hypot(dx, dy - grown), Math.hypot(dx, dy + grown)));
  }
  return moved;
}

describe('sky labels at home', () => {
  for (const [width, height, creditsTop, touch] of [
    [390, 844, 700, true],
    [375, 667, 510, true],
    [320, 568, 364, true],
    [320, 568, 364, false],
    [1280, 800, WIDE_CONTROLS[3]!.top, false],
  ] as const) {
    test(`the ${touch ? 'touch' : 'pointer'} targets clear the controls and one another at ${width} by ${height}`, () => {
      const view = home(width, height);
      const phone = width < 640;
      const targets = sizes(touch, width < 360);
      const covers = phone
        ? [
            { left: 12, top: 12, right: width - 88, bottom: 112 },
            { left: width - 80, top: 12, right: width - 12, bottom: 420 },
            { left: 12, top: height - 146, right: 188, bottom: height - 12 },
            { left: 200, top: creditsTop, right: width - 12, bottom: height - 12 },
          ]
        : WIDE_CONTROLS;
      const markers = skyLabels(view, ALL_LAYERS, targets, covers);
      expect(markers.size).toBe(fields.length);
      const occupied = [...covers];
      for (const { x, y, diameter } of markers.values()) {
        const r = diameter / 2;
        occupied.push({ left: x - r, top: y - r, right: x + r, bottom: y + r });
      }
      for (const { image, center } of fields) {
        const { x, y, tag, leader } = markers.get(image.id)!;
        expect([x, y]).toEqual(view.worldToScreen(center)!);
        expect(tag, image.title).not.toBeNull();
        const { left, right, top, bottom } = tag!;
        expect(right - left).toBeCloseTo(targets.get(image.id)!.width);
        expect(bottom - top).toBeCloseTo(targets.get(image.id)!.height);
        expect(Math.min(left, top, width - right, height - bottom), image.title).toBeGreaterThanOrEqual(0);
        expect(occupied.some((box) => overlaps(box, tag!)), image.title).toBe(false);
        if (x < left || x > right) expect(leader, image.title).not.toBeNull();
        occupied.push(tag!);
      }
    });
  }
});

test('a comparison strip moves the targets it covers without changing any centers', () => {
  const view = home(390, 844);
  const targets = sizes(true);
  const before = skyLabels(view, ALL_LAYERS, targets, []);
  const strip = { left: 12, top: 500, right: 378, bottom: 560 };
  const after = skyLabels(view, ALL_LAYERS, targets, [strip]);
  expect([...before.values()].some(({ tag }) => tag && overlaps(strip, tag))).toBe(true);
  for (const [id, { x, y }] of before) {
    const marker = after.get(id)!;
    expect([marker.x, marker.y]).toEqual([x, y]);
    expect(marker.tag).not.toBeNull();
    expect(overlaps(strip, marker.tag!)).toBe(false);
  }
});

test('when there is no room for the name the ring stays put', () => {
  const view = home(390, 844);
  const markers = skyLabels(view, ALL_LAYERS, sizes(true), [{ left: 0, top: 0, right: 390, bottom: 844 }]);
  for (const { image, center } of fields) {
    const { x, y, tag } = markers.get(image.id)!;
    expect([x, y]).toEqual(view.worldToScreen(center)!);
    expect(tag).toBeNull();
  }
});

test('panning away leaves no name pinned to an edge', () => {
  const view = home(390, 844);
  const orion = fields.find(({ image }) => image.id === 'orion')!;
  view.panToKeep(orion.center, view.width + 24, 500);
  expect(view.worldToScreen(orion.center)![0]).toBeGreaterThan(view.width);
  expect(skyLabels(view, ALL_LAYERS, sizes(true), []).get('orion')?.tag ?? null).toBeNull();
});

test('a large ring on a high resolution screen can still have a name right beside its rim', () => {
  const view = home(3840, 2160);
  const orion = fields.find(({ image }) => image.id === 'orion')!;
  view.set({ fov: 10 });
  view.panToKeep(orion.center, 1920, 1080);
  const marker = skyLabels(view, new Set(['roman']), sizes(false), []).get('orion')!;
  expect(marker.diameter).toBeGreaterThan(320);
  expect(marker.tag).not.toBeNull();
});

test('a name with room follows its ring and fades with its field', () => {
  const view = home(1280, 800);
  const orion = fields.find(({ image }) => image.id === 'orion')!;
  view.set({ fov: 10 });
  view.panToKeep(orion.center, 600, 400);
  const layers = new Set(['roman'] as const);
  const { radius, prominence } = skyLabel(orion, view, layers);
  expect(prominence).toBeGreaterThan(0);
  expect(prominence).toBeLessThan(1);
  const marker = skyLabels(view, layers, sizes(false), []).get('orion')!;
  expect(marker.prominence).toBe(prominence);
  expect(marker.diameter).toBeCloseTo(radius * 1.5);
  expect(marker.tag!.top).toBeCloseTo(marker.y + marker.diameter / 2 + 6);
  expect((marker.tag!.left + marker.tag!.right) / 2).toBeCloseTo(marker.x);
  expect(marker.leader).toBeNull();
  expect(skyLabels(view, new Set(), sizes(false), []).size).toBe(0);
});

describe('a name pushed off its place keeps to one side of its ring', () => {
  test('below rather than above, while a pan carries the ring up along the panel', () => {
    const view = home(1280, 800);
    const targets = sizes(false);
    let last: Markers | null = null;
    let aside = 0;
    for (let frame = 0; frame < 76; frame++) {
      view.panToKeep(view.screenToWorld(640, 400), 640, 398);
      const markers = skyLabels(view, ALL_LAYERS, targets, WIDE_CONTROLS);
      const { x, y, tag } = markers.get('galactic-center')!;
      if ((tag!.left + tag!.right) / 2 - x > 2) aside++;
      expect(tag!.top, `frame ${frame}`).toBeGreaterThan(y);
      // Sliding along the panel moves a name by the two pixels the sky moved.
      if (last) expect(shifts(last, markers).get('galactic-center'), `frame ${frame}`).toBeLessThan(6);
      last = markers;
    }
    // The panel really was in the way for most of the pan.
    expect(aside).toBeGreaterThan(40);
  });

  test('right rather than left, while a pan carries the ring between two bars', () => {
    const view = home(1280, 800);
    const targets = sizes(false);
    const orion = fields.find(({ image }) => image.id === 'orion')!;
    // Start with room for the name on either side of the ring.
    view.panToKeep(view.screenToWorld(640, 400), 440, 400);
    let last: Markers | null = null;
    for (let frame = 0; frame < 60; frame++) {
      view.panToKeep(view.screenToWorld(640, 400), 637, 400);
      const [x, y] = view.worldToScreen(orion.center)!;
      // Bars over and under the ring leave a name room only to its left or its right.
      const bars = [
        { left: 0, top: 0, right: 1280, bottom: y - 16 },
        { left: 0, top: y + 16, right: 1280, bottom: 800 },
      ];
      const markers = skyLabels(view, new Set(['roman'] as const), targets, bars);
      expect(markers.get('orion')!.tag!.left, `frame ${frame}`).toBeGreaterThan(x);
      if (last) expect(shifts(last, markers).get('orion'), `frame ${frame}`).toBeLessThan(6);
      last = markers;
    }
  });
});
