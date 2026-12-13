import { afterEach, beforeEach, describe, expect, spyOn, test, type Mock } from 'bun:test';
import { BRAND_NAME } from '../shared/brand';
import type { Comparison } from '../shared/compare';
import { FOOTPRINTS, homeView } from '../shared/footprint';
import { ALL_LAYERS, DEFAULT_ORDER, type LayerOrder, type LayerSet } from '../shared/layers';
import { DEFAULT_BACKDROP_ID, readLink, writeLink } from '../shared/link';
import { vecToRadec } from '../src/sky/coords';
import { SETTLE_MS, ViewAddress, type Timers } from '../src/app/view-address';
import { SkyMotion } from '../src/viewer/motion';
import { SkyView, type ViewState } from '../src/viewer/view';

const FRAME = 16;

// The address waits only on the timers it is given. A read of a global clock or timer fails the test that made it.
let globals: Mock<(...args: never[]) => unknown>[] = [];
beforeEach(() => {
  const trap = () => {
    throw new Error('ViewAddress used a global clock');
  };
  globals = [
    spyOn(performance, 'now').mockImplementation(trap),
    spyOn(Date, 'now').mockImplementation(trap),
    spyOn(globalThis, 'setTimeout').mockImplementation(trap as never),
  ] as never;
});
afterEach(() => {
  for (const spy of globals) spy.mockRestore();
});
const HOME_TITLE = `${BRAND_NAME} · Roman sky atlas`;
const ORION = FOOTPRINTS.find((footprint) => footprint.image.id === 'orion')!;
/** Roman alone, for tests that name Roman's Orion whatever the other layers hold there. */
const ROMAN: LayerSet = new Set(['roman']);

/** Timers that run only when the test moves the clock on. */
class FakeClock implements Timers {
  now = 0;
  private pending: { at: number; callback: () => void }[] = [];

  after(ms: number, callback: () => void): () => void {
    const entry = { at: this.now + ms, callback };
    this.pending.push(entry);
    return () => {
      this.pending = this.pending.filter((other) => other !== entry);
    };
  }

  /** Move the clock on by `ms`, running whatever falls due, in order. */
  advance(ms: number): void {
    const until = this.now + ms;
    for (;;) {
      const next = this.pending.filter((entry) => entry.at <= until).sort((a, b) => a.at - b.at)[0];
      if (!next) break;
      this.pending = this.pending.filter((entry) => entry !== next);
      this.now = next.at;
      next.callback();
    }
    this.now = until;
  }

  get waiting(): number {
    return this.pending.length;
  }
}

/**
 * A page opened on `search`, wired as Viewer wires it: a real SkyView and
 * SkyMotion, the address reporting each frame after the motion ticks, and
 * a record of every write it asks for.
 */
function open(search: string) {
  const link = readLink(search);
  const clock = new FakeClock();
  const view = new SkyView();
  view.resize(1200, 800);
  view.set(link.view ?? homeView(view));
  const motion = new SkyMotion(view, (moved) => {
    if (moved) address.frame();
  });
  const replaced: string[] = [];
  const titles: string[] = [];
  const address = new ViewAddress(
    { home: link.view === null, backdrop: link.backdrop, layers: link.layers, order: link.order, compare: link.compare },
    {
      view,
      motion,
      timers: clock,
      writer: { replace: (query) => replaced.push(query), settle: (title) => titles.push(title) },
    },
  );

  /** Draw one frame, as Viewer does: tick the motion, then report the frame. */
  const frame = () => {
    clock.advance(FRAME);
    motion.tick(clock.now);
    address.frame();
  };
  /** Draw frames until the motion rests. */
  const run = (limit = 1000) => {
    for (let i = 0; i < limit; i++) {
      frame();
      if (!motion.busy) return;
    }
    throw new Error('never came to rest');
  };
  /** Let the address settle and return the last address written. */
  const settled = () => {
    clock.advance(SETTLE_MS);
    return replaced.at(-1);
  };
  /** Refit the home view, as Viewer does on a resize, if the address says to. */
  const refit = () => {
    if (!address.refitsHome) return false;
    view.set(homeView(view));
    return true;
  };

  frame();
  clock.advance(SETTLE_MS);
  return { address, clock, view, motion, replaced, titles, frame, run, settled, refit };
}

/** A view inside the Orion Nebula's footprint, close enough to count as in it. */
function inOrion(): ViewState {
  const [ra, dec] = vecToRadec(ORION.center);
  return { ra, dec, fov: 0.5 };
}

const AWAY = '?ra=150&dec=20&fov=10';

describe('opening a page', () => {
  test('a link with no view opens at home', () => {
    const page = open('');
    expect(page.address.refitsHome).toBe(true);
    expect(page.titles).toEqual([HOME_TITLE]);
  });

  test('a link with a view does not', () => {
    const page = open(AWAY);
    expect(page.address.refitsHome).toBe(false);
    expect(page.titles).toEqual([`A sky view · ${BRAND_NAME}`]);
  });

  test('at home on the default backdrop, nothing is written', () => {
    const page = open('');
    expect(page.replaced).toEqual([]);
  });

  test('at home on another backdrop, the address carries only the backdrop', () => {
    const page = open('?bg=dss2');
    expect(page.replaced).toEqual(['?bg=dss2']);
  });
});

describe('the home view', () => {
  test('a flight that lands on the first frame still shares the observation', () => {
    const page = open('?cmp=hubble,roman');
    page.motion.flyTo(inOrion(), page.clock.now);
    // A background tab can miss every intermediate frame.
    page.clock.advance(4000);
    page.frame();
    expect(page.motion.busy).toBe(false);
    expect(page.address.refitsHome).toBe(false);
    expect(page.settled()).toBe(writeLink({ view: inOrion(), compare: readLink('?cmp=hubble,roman').compare }));
  });

  test('a refit stays at home and its address names no coordinates', () => {
    const page = open('?bg=dss2');
    page.view.resize(600, 900);
    expect(page.refit()).toBe(true);
    page.frame();
    expect(page.address.refitsHome).toBe(true);
    page.settled();
    expect(page.replaced).toEqual(['?bg=dss2']);
    expect(page.titles.at(-1)).toBe(HOME_TITLE);
  });

  test('it is not refitted while motion is busy', () => {
    const page = open('');
    page.motion.press([{ x: 600, y: 400 }]);
    expect(page.address.refitsHome).toBe(false);
  });

  const leavers: [string, (page: ReturnType<typeof open>) => void][] = [
    [
      'a drag',
      ({ motion, clock, frame }) => {
        motion.press([{ x: 600, y: 400 }]);
        motion.drag([{ x: 640, y: 420 }], clock.now);
        frame();
        motion.release([], clock.now + 200);
      },
    ],
    ['a wheel zoom', ({ motion }) => motion.wheel(-0.5, 300, 300)],
    ['a stepped zoom', ({ motion }) => motion.zoomBy(0.5)],
    ['a nudge', ({ motion }) => motion.nudge(0.2, 0)],
    ['a flight to an observation', ({ motion, clock }) => motion.flyTo(inOrion(), clock.now)],
  ];

  for (const [name, move] of leavers) {
    test(`${name} leaves home, and the address names the view`, () => {
      const page = open('');
      move(page);
      page.run();
      expect(page.address.refitsHome).toBe(false);
      // Nor does a later refit bring it back.
      expect(page.refit()).toBe(false);
      expect(page.settled()).toBe(writeLink({ view: page.view.state }));
      expect(page.replaced.at(-1)).toContain('ra=');
    });

    test(`with reduced motion, ${name} can be shared as soon as it ends`, () => {
      const page = open('');
      page.motion.reducedMotion = true;
      move(page);
      expect(page.motion.busy).toBe(false);
      expect(page.refit()).toBe(false);
      page.address.writeNow();
      expect(page.replaced).toEqual([writeLink({ view: page.view.state })]);
      page.frame();
      expect(page.settled()).toBe(writeLink({ view: page.view.state }));
    });
  }
});

describe('flying home', () => {
  test('with reduced motion, landing home immediately drops the coordinates and allows refits', () => {
    const page = open('?layers=roman');
    page.motion.reducedMotion = true;
    page.motion.flyTo(inOrion(), page.clock.now);
    page.frame();
    expect(page.settled()).toBe(writeLink({ view: inOrion(), layers: ROMAN }));
    expect(page.titles.at(-1)).toBe(`Orion Nebula · ${BRAND_NAME}`);

    page.motion.flyTo(homeView(page.view), page.clock.now, { onArrive: page.address.arrivedHome });
    expect(page.address.refitsHome).toBe(true);
    page.address.writeNow();
    expect(page.replaced.at(-1)).toBe('?layers=roman');
    page.frame();
    expect(page.settled()).toBe('?layers=roman');
    expect(page.titles.at(-1)).toBe(HOME_TITLE);
  });

  test('is away while under way, and home on the frame it lands', () => {
    const page = open(AWAY);
    // The address it opened on is written back once, in the spelling writeLink uses.
    expect(page.replaced).toEqual([AWAY]);
    page.motion.flyTo(homeView(page.view), page.clock.now, { onArrive: page.address.arrivedHome });
    page.frame();
    expect(page.motion.busy).toBe(true);
    expect(page.address.refitsHome).toBe(false);
    page.clock.advance(SETTLE_MS * 2);
    expect(page.replaced).toEqual([AWAY]);
    for (let i = 0; i < 1000 && page.motion.busy; i++) page.frame();
    expect(page.motion.busy).toBe(false);
    // That last frame moved the view onto home: it still counts as home.
    expect(page.address.refitsHome).toBe(true);
    expect(page.settled()).toBe('');
    expect(page.titles.at(-1)).toBe(HOME_TITLE);
  });

  test('from a view that left home, the address drops its coordinates on landing', () => {
    const page = open('?bg=dss2');
    page.motion.zoomBy(0.5);
    page.run();
    expect(page.settled()).toContain('ra=');
    page.motion.flyTo(homeView(page.view), page.clock.now, { onArrive: page.address.arrivedHome });
    page.run();
    expect(page.settled()).toBe('?bg=dss2');
  });

  test('a flight home cut short by a grab stays away', () => {
    const page = open(AWAY);
    page.motion.flyTo(homeView(page.view), page.clock.now, { onArrive: page.address.arrivedHome });
    for (let i = 0; i < 10; i++) page.frame();
    page.motion.press([{ x: 600, y: 400 }]);
    page.motion.release([], page.clock.now + 500);
    page.run();
    expect(page.address.refitsHome).toBe(false);
    expect(page.settled()).toContain('ra=');
  });

  test('with a pointer still down, it lands at home all the same', () => {
    const page = open(AWAY);
    // A finger rests on the sky while "Show full sky" is tapped with another.
    page.motion.press([{ x: 600, y: 400 }]);
    page.motion.flyTo(homeView(page.view), page.clock.now, { onArrive: page.address.arrivedHome });
    for (let i = 0; i < 1000 && page.motion.busy; i++) {
      page.motion.drag([{ x: 600 + i, y: 400 }], page.clock.now);
      page.frame();
    }
    expect(page.motion.busy).toBe(false);
    expect(page.address.refitsHome).toBe(true);
    expect(page.settled()).toBe('');
    expect(page.titles.at(-1)).toBe(HOME_TITLE);
    // The finger moves on and lifts: still home, and a resize still refits.
    page.motion.drag([{ x: 100, y: 100 }], page.clock.now);
    page.motion.release([], page.clock.now);
    page.frame();
    expect(page.refit()).toBe(true);
    expect(page.settled()).toBe('');
  });
});

describe('the back button', () => {
  test('to a home address goes home and writes the backdrop it names', () => {
    const page = open(AWAY);
    const before = page.replaced.length;
    page.motion.flyTo(inOrion(), page.clock.now);
    page.frame();
    // As Viewer does: stop, show the address, then report it.
    page.motion.stop();
    page.view.set(homeView(page.view));
    page.address.reopened({ home: true, backdrop: 'dss2', layers: ALL_LAYERS, order: DEFAULT_ORDER, compare: null });
    expect(page.replaced.slice(before)).toEqual(['?bg=dss2']);
    page.frame();
    expect(page.address.refitsHome).toBe(true);
    page.settled();
    expect(page.replaced.at(-1)).toBe('?bg=dss2');
    expect(page.titles.at(-1)).toBe(HOME_TITLE);
  });

  test('to a home address with a pointer still down stays home', () => {
    const page = open(AWAY);
    page.motion.press([{ x: 600, y: 400 }]);
    page.motion.stop();
    page.view.set(homeView(page.view));
    page.address.reopened({ home: true, backdrop: DEFAULT_BACKDROP_ID, layers: ALL_LAYERS, order: DEFAULT_ORDER, compare: null });
    page.frame();
    page.motion.drag([{ x: 640, y: 400 }], page.clock.now);
    page.frame();
    expect(page.address.refitsHome).toBe(true);
    expect(page.settled()).toBe('');
  });

  test('to an address that differs only in its layers retitles the page, though the camera stays put', () => {
    const [ra, dec] = vecToRadec(ORION.center);
    const page = open(`?ra=${ra}&dec=${dec}&fov=0.5&layers=roman`);
    expect(page.titles.at(-1)).toBe(`Orion Nebula · ${BRAND_NAME}`);
    page.address.reopened({ home: false, backdrop: DEFAULT_BACKDROP_ID, layers: new Set(), order: DEFAULT_ORDER, compare: null });
    expect(page.titles.at(-1)).toBe(`A sky view · ${BRAND_NAME}`);
  });

  test('to a view address shows that view, not home', () => {
    const page = open('');
    // Roman alone, so the title is Roman's whatever other layers hold there.
    const next = readLink('?ra=83.8&dec=-5.39&fov=0.5&bg=gaia&layers=roman');
    page.view.set(next.view!);
    page.address.reopened({ home: next.view === null, backdrop: next.backdrop, layers: next.layers, order: next.order, compare: next.compare });
    expect(page.replaced).toEqual([writeLink({ view: page.view.state, backdrop: 'gaia', layers: ROMAN })]);
    page.frame();
    expect(page.address.refitsHome).toBe(false);
    page.settled();
    // Unchanged, so not written twice.
    expect(page.replaced).toHaveLength(1);
    expect(page.titles.at(-1)).toBe(`Orion Nebula · ${BRAND_NAME}`);
  });
});

describe('the settle wait', () => {
  test('nothing is written until SETTLE_MS after the last change', () => {
    const page = open(AWAY);
    const before = page.replaced.length;
    page.view.set({ ra: 151 });
    page.address.frame();
    page.clock.advance(SETTLE_MS - 1);
    page.view.set({ ra: 152 });
    page.address.frame();
    page.clock.advance(SETTLE_MS - 1);
    expect(page.replaced.length).toBe(before);
    page.clock.advance(1);
    expect(page.replaced.slice(before)).toEqual([writeLink({ view: page.view.state })]);
  });

  test('re-arms while motion is busy', () => {
    const page = open(AWAY);
    const before = page.replaced.length;
    page.motion.press([{ x: 600, y: 400 }]);
    page.motion.drag([{ x: 620, y: 400 }], page.clock.now);
    page.address.frame();
    page.clock.advance(SETTLE_MS * 5);
    expect(page.replaced.length).toBe(before);
    expect(page.clock.waiting).toBe(1);
    page.motion.release([], page.clock.now + 1000);
    page.clock.advance(SETTLE_MS);
    expect(page.replaced.length).toBe(before + 1);
  });

  test('a frame that does not change the view does not restart it', () => {
    const page = open(AWAY);
    const before = page.replaced.length;
    page.view.set({ ra: 151 });
    page.address.frame();
    page.clock.advance(SETTLE_MS / 2);
    // Tiles fading in draw frames with the view where it was.
    page.address.frame();
    page.address.frame();
    page.clock.advance(SETTLE_MS / 2);
    expect(page.replaced.length).toBe(before + 1);
    expect(page.clock.waiting).toBe(0);
  });

  test('an unchanged address is not written again', () => {
    const page = open(AWAY);
    const before = page.replaced.length;
    const { ra } = page.view;
    page.view.set({ ra: ra + 1e-12 });
    page.address.frame();
    page.settled();
    page.address.writeNow();
    expect(page.replaced.length).toBe(before);
  });

  test('dispose cancels a pending settle', () => {
    const page = open(AWAY);
    const titles = page.titles.length;
    page.view.set({ ra: 151 });
    page.address.frame();
    page.address.dispose();
    page.clock.advance(SETTLE_MS * 2);
    expect(page.titles.length).toBe(titles);
  });
});

describe('writing at once', () => {
  test('a backdrop change writes without waiting', () => {
    const page = open(AWAY);
    page.view.set({ ra: 151 });
    page.address.frame();
    page.address.setBackdrop('dss2');
    expect(page.replaced.at(-1)).toBe(writeLink({ view: page.view.state, backdrop: 'dss2' }));
  });

  test('at home, a backdrop change carries only the backdrop, and the default none', () => {
    const page = open('');
    page.address.setBackdrop('dss2');
    page.address.setBackdrop(DEFAULT_BACKDROP_ID);
    expect(page.replaced).toEqual(['?bg=dss2', '']);
  });

  test('a share request writes without waiting', () => {
    const page = open(AWAY);
    page.view.set({ ra: 151 });
    page.address.frame();
    page.address.writeNow();
    expect(page.replaced.at(-1)).toBe(writeLink({ view: page.view.state }));
  });

  test('a share request at home writes no coordinates', () => {
    const page = open('');
    page.address.writeNow();
    expect(page.replaced).toEqual([]);
  });
});

describe('the title', () => {
  test('names home, the observation the view is in, or neither', () => {
    const page = open('?layers=roman');
    expect(page.titles.at(-1)).toBe(HOME_TITLE);
    page.motion.flyTo(inOrion(), page.clock.now);
    page.run();
    page.settled();
    expect(page.titles.at(-1)).toBe(`Orion Nebula · ${BRAND_NAME}`);
    page.motion.flyTo({ ra: 150, dec: 20, fov: 10 }, page.clock.now);
    page.run();
    page.settled();
    expect(page.titles.at(-1)).toBe(`A sky view · ${BRAND_NAME}`);
  });
});

describe('layer switches', () => {
  test('write at once, as the backdrop does', () => {
    const page = open(AWAY);
    page.address.setLayers(new Set(['webb', 'roman']));
    expect(page.replaced.at(-1)).toBe(`${AWAY}&layers=roman,webb`);
    page.address.setLayers(new Set());
    expect(page.replaced.at(-1)).toBe(`${AWAY}&layers=none`);
    page.address.setLayers(ALL_LAYERS);
    expect(page.replaced.at(-1)).toBe(AWAY);
  });

  test('at home, carry only the layers, and nothing once every one is back on', () => {
    const page = open('');
    page.address.setLayers(ROMAN);
    page.address.setLayers(ALL_LAYERS);
    expect(page.replaced).toEqual(['?layers=roman', '']);
    expect(page.address.refitsHome).toBe(true);
  });

  test('stay in the address as the view moves on', () => {
    const page = open('?layers=hubble');
    expect(page.replaced).toEqual(['?layers=hubble']);
    page.motion.zoomBy(0.5);
    page.run();
    expect(page.settled()).toBe(writeLink({ view: page.view.state, layers: new Set(['hubble']) }));
  });

  test('retitle the page at once, since the layers decide which observation the view is in', () => {
    const [ra, dec] = vecToRadec(ORION.center);
    const page = open(`?ra=${ra}&dec=${dec}&fov=0.5&layers=roman`);
    expect(page.titles.at(-1)).toBe(`Orion Nebula · ${BRAND_NAME}`);
    page.address.setLayers(new Set());
    expect(page.titles.at(-1)).toBe(`A sky view · ${BRAND_NAME}`);
    page.address.setLayers(ROMAN);
    expect(page.titles.at(-1)).toBe(`Orion Nebula · ${BRAND_NAME}`);
  });

  test('wait for the title while the view is moving', () => {
    const page = open(AWAY);
    const titles = page.titles.length;
    page.motion.flyTo(inOrion(), page.clock.now);
    page.frame();
    page.address.setLayers(ROMAN);
    expect(page.titles.length).toBe(titles);
    page.run();
    page.settled();
    expect(page.titles.at(-1)).toBe(`Orion Nebula · ${BRAND_NAME}`);
  });
});

describe('the layer order', () => {
  const ROMAN_ON_TOP: LayerOrder = ['hubble', 'webb', 'roman'];
  /** Orion's center at a field where Roman's Orion field and an ESA image under it both count. */
  const atOrion = () => {
    const [ra, dec] = vecToRadec(ORION.center);
    return `?ra=${ra}&dec=${dec}&fov=0.2`;
  };

  test('writes at once, and nothing once it is back to the default', () => {
    const page = open(AWAY);
    page.address.setOrder(ROMAN_ON_TOP);
    expect(page.replaced.at(-1)).toBe(`${AWAY}&order=hubble,webb,roman`);
    page.address.setOrder(DEFAULT_ORDER);
    expect(page.replaced.at(-1)).toBe(AWAY);
  });

  test('at home, carries only the order and leaves the page at home', () => {
    const page = open('');
    page.address.setOrder(ROMAN_ON_TOP);
    expect(page.replaced).toEqual(['?order=hubble,webb,roman']);
    expect(page.address.refitsHome).toBe(true);
  });

  test('stays in the address as the view moves on, with the layers and the comparison', () => {
    const page = open('?layers=roman,webb&order=webb,roman,hubble');
    expect(page.replaced).toEqual(['?layers=roman,webb&order=webb,roman,hubble']);
    page.motion.zoomBy(0.5);
    page.run();
    expect(page.settled()).toBe(
      writeLink({ view: page.view.state, layers: new Set(['roman', 'webb']), order: ['webb', 'roman', 'hubble'] }),
    );
  });

  test('retitles the page at once, since the order decides which observation is on top', () => {
    const page = open(atOrion());
    const under = page.titles.at(-1);
    expect(under).not.toBe(`Orion Nebula · ${BRAND_NAME}`);
    page.address.setOrder(ROMAN_ON_TOP);
    expect(page.titles.at(-1)).toBe(`Orion Nebula · ${BRAND_NAME}`);
    page.address.setOrder(DEFAULT_ORDER);
    expect(page.titles.at(-1)).toBe(under);
  });

  test('a link opens titled by its order, and the back button reopens another', () => {
    const page = open(`${atOrion()}&order=hubble,webb,roman`);
    expect(page.titles.at(-1)).toBe(`Orion Nebula · ${BRAND_NAME}`);
    page.address.reopened({ home: false, backdrop: DEFAULT_BACKDROP_ID, layers: ALL_LAYERS, order: DEFAULT_ORDER, compare: null });
    expect(page.titles.at(-1)).not.toBe(`Orion Nebula · ${BRAND_NAME}`);
    expect(page.replaced.at(-1)).not.toContain('order=');
  });
});

describe('comparisons', () => {
  const HUBBLE_ROMAN: Comparison = { left: 'hubble', right: 'roman', mode: 'divider', split: 50 };

  test('a link that compares writes back its comparison and the plain view’s layers, and is titled by both sides', () => {
    const page = open('?layers=roman&cmp=hubble,roman&mode=fade&split=30');
    expect(page.replaced).toEqual(['?layers=roman&cmp=hubble,roman&mode=fade&split=30']);
    expect(page.titles).toEqual([`Hubble and Roman compared · ${BRAND_NAME}`]);
  });

  test('beginning, changing and ending a comparison write at once, keeping the plain view’s layers', () => {
    const page = open(`${AWAY}&layers=roman`);
    page.address.setCompare(HUBBLE_ROMAN);
    expect(page.replaced.at(-1)).toBe(`${AWAY}&layers=roman&cmp=hubble,roman`);
    page.address.setCompare({ ...HUBBLE_ROMAN, mode: 'fade', split: 72.4 });
    expect(page.replaced.at(-1)).toBe(`${AWAY}&layers=roman&cmp=hubble,roman&mode=fade&split=72`);
    page.address.setCompare(null);
    expect(page.replaced.at(-1)).toBe(`${AWAY}&layers=roman`);
  });

  test('stay in the address as the view moves on', () => {
    const page = open('');
    page.address.setCompare(HUBBLE_ROMAN);
    page.motion.zoomBy(0.5);
    page.run();
    expect(page.settled()).toBe(writeLink({ view: page.view.state, compare: HUBBLE_ROMAN }));
  });

  test('retitle the page at once at rest, choosing among the two layers compared', () => {
    const [ra, dec] = vecToRadec(ORION.center);
    // The plain view has only Webb on, which holds nothing at Orion's center at this field.
    const page = open(`?ra=${ra}&dec=${dec}&fov=1.6&layers=webb`);
    expect(page.titles.at(-1)).toBe(`A sky view · ${BRAND_NAME}`);
    page.address.setCompare(HUBBLE_ROMAN);
    expect(page.titles.at(-1)).toBe(`Hubble and Roman, Orion Nebula · ${BRAND_NAME}`);
    page.address.setCompare(null);
    expect(page.titles.at(-1)).toBe(`A sky view · ${BRAND_NAME}`);
  });

  test('wait for the title while the view is moving', () => {
    const page = open(AWAY);
    const titles = page.titles.length;
    page.motion.flyTo(inOrion(), page.clock.now);
    page.frame();
    page.address.setCompare(HUBBLE_ROMAN);
    expect(page.titles.length).toBe(titles);
    page.run();
    page.settled();
    expect(page.titles.at(-1)).toBe(`Hubble and Roman, Orion Nebula · ${BRAND_NAME}`);
  });

  test('the back button reopens a comparison, or the plain view', () => {
    const page = open(AWAY);
    page.address.reopened({ home: false, backdrop: DEFAULT_BACKDROP_ID, layers: ROMAN, order: DEFAULT_ORDER, compare: HUBBLE_ROMAN });
    expect(page.replaced.at(-1)).toBe(`${AWAY}&layers=roman&cmp=hubble,roman`);
    page.address.reopened({ home: false, backdrop: DEFAULT_BACKDROP_ID, layers: ROMAN, order: DEFAULT_ORDER, compare: null });
    expect(page.replaced.at(-1)).toBe(`${AWAY}&layers=roman`);
  });

  test('a refused comparison is never written back', () => {
    const page = open(`${AWAY}&cmp=hubble,chandra&mode=fade`);
    expect(page.replaced).toEqual([AWAY]);
  });
});
