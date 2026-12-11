import { describe, expect, test } from 'bun:test';
import { sideLayer, type Comparison, type Side } from '../shared/compare';
import { LAYER_IDS, type LayerId } from '../shared/layers';
import { swapSides, withSideLayer } from '../src/app/compare';
import { Blink, BLINK_INTERVAL_MS, MAX_CUTS_PER_SECOND, MIN_CUT_GAP_MS, type BlinkPress } from '../src/viewer/blink';

const TOGGLE: BlinkPress = { kind: 'toggle' };
const show = (side: Side): BlinkPress => ({ kind: 'show', side });
const HUBBLE_ROMAN: Comparison = { left: 'hubble', right: 'roman', mode: 'blink', split: 50 };

/**
 * A page that drives a Blink as Viewer does, and every cut it shows, with the
 * time it showed it: each time the layer on screen changes, whatever changed it.
 */
function watch(blink: Blink, start: Comparison = HUBBLE_ROMAN) {
  let comparison = start;
  const cuts: number[] = [];
  const onScreen = () => sideLayer(blink.drawn(comparison), blink.showing);
  const seeing = (now: number, change: () => void) => {
    const before = onScreen();
    change();
    if (onScreen() !== before) cuts.push(now);
  };
  const compare = (next: Comparison, now: number) =>
    seeing(now, () => {
      blink.compared(comparison, next, now);
      comparison = next;
    });
  return {
    cuts,
    onScreen,
    tick(now: number, ready = true) {
      seeing(now, () => blink.tick(now, ready));
    },
    press(press: BlinkPress, now: number, repeat = false) {
      seeing(now, () => blink.press(press, now, repeat));
    },
    /** A side picker: `layer` on `side`. */
    pick(side: Side, layer: LayerId, now: number) {
      compare(withSideLayer(comparison, side, layer), now);
    },
    swap(now: number) {
      compare(swapSides(comparison), now);
    },
  };
}

/** No one-second window, its ends included, holds more than the cap, and no two cuts come closer than the gap. */
function expectWithinCap(cuts: readonly number[]) {
  for (let i = 1; i < cuts.length; i++) {
    expect(cuts[i]! - cuts[i - 1]!).toBeGreaterThanOrEqual(MIN_CUT_GAP_MS);
  }
  for (let i = 0; i + MAX_CUTS_PER_SECOND < cuts.length; i++) {
    expect(cuts[i + MAX_CUTS_PER_SECOND]! - cuts[i]!).toBeGreaterThan(1000);
  }
}

describe('blink', () => {
  test('opens paused on the left side, with nothing due', () => {
    const blink = new Blink();
    expect(blink.playing).toBe(false);
    expect(blink.showing).toBe('left');
    expect(blink.dueAt()).toBeNull();
    expect(blink.tick(10_000, true)).toBe(false);
  });

  test('a press on play cuts at once, then once every interval while both sides are ready', () => {
    const blink = new Blink();
    const page = watch(blink);
    page.press(TOGGLE, 1000);
    expect(blink.playing).toBe(true);
    for (let now = 1000; now <= 4200; now += 16) page.tick(now);
    expect(page.cuts[0]).toBe(1000);
    expect(page.cuts.length).toBe(5);
    for (let i = 1; i < page.cuts.length; i++) {
      expect(page.cuts[i]! - page.cuts[i - 1]!).toBeGreaterThanOrEqual(BLINK_INTERVAL_MS);
      expect(page.cuts[i]! - page.cuts[i - 1]!).toBeLessThan(BLINK_INTERVAL_MS + 16);
    }
    page.press(TOGGLE, 4300);
    for (let now = 4300; now <= 9000; now += 16) page.tick(now);
    expect(page.cuts.length).toBe(5);
    expect(blink.dueAt()).toBeNull();
  });

  test('waits for both sides’ tiles before each cut it makes on its own', () => {
    const blink = new Blink();
    const page = watch(blink);
    page.press(TOGGLE, 0);
    page.tick(0, false);
    expect(page.cuts).toEqual([]);
    expect(blink.dueAt()).toBe(0);
    // Waiting on tiles, not on the clock: their arrival draws the frame, so there is no time to wake for.
    expect(blink.dueAt(false)).toBeNull();
    page.tick(2500, false);
    expect(page.cuts).toEqual([]);
    // The tiles land: the frame they draw cuts.
    page.tick(2600, true);
    expect(page.cuts).toEqual([2600]);
    expect(blink.dueAt()).toBe(2600 + BLINK_INTERVAL_MS);
  });

  test('a press on a side shows it and stops playing', () => {
    const blink = new Blink();
    const page = watch(blink);
    page.press(TOGGLE, 0);
    page.tick(0);
    expect(blink.showing).toBe('right');
    page.press(show('left'), 2000);
    expect(blink.playing).toBe(false);
    expect(blink.showing).toBe('left');
    // Already showing: nothing to cut.
    expect(blink.press(show('left'), 3000)).toBe(false);
    expect(page.cuts).toEqual([0, 2000]);
  });

  test('a press on the side already showing stops playing, and says it changed something', () => {
    const blink = new Blink();
    const page = watch(blink);
    page.press(TOGGLE, 0);
    page.tick(0);
    expect(blink.showing).toBe('right');
    // The page republishes only when a press reports a change, and the button must turn back to Play.
    expect(blink.press(show('right'), 500)).toBe(true);
    expect(blink.playing).toBe(false);
    expect(blink.dueAt()).toBeNull();
    expect(page.cuts).toEqual([0]);
  });

  test('a press that comes too soon waits for the cap rather than flashing', () => {
    const blink = new Blink();
    const page = watch(blink);
    page.press(show('right'), 0);
    page.press(show('left'), 10);
    expect(blink.showing).toBe('right');
    expect(blink.dueAt()).toBeCloseTo(MIN_CUT_GAP_MS);
    page.tick(MIN_CUT_GAP_MS);
    expect(blink.showing).toBe('left');
    // Asking for the side already showing drops the cut still waiting.
    page.press(show('right'), MIN_CUT_GAP_MS + 10);
    page.press(show('left'), MIN_CUT_GAP_MS + 20);
    expect(blink.dueAt()).toBeNull();
    expectWithinCap(page.cuts);
  });

  test('a held key does not repeat', () => {
    const blink = new Blink();
    const page = watch(blink);
    expect(blink.press(TOGGLE, 0, true)).toBe(false);
    expect(blink.playing).toBe(false);
    page.press(show('right'), 0);
    for (let now = 500; now < 5000; now += 33) {
      expect(blink.press(show(now % 66 === 0 ? 'left' : 'right'), now, true)).toBe(false);
      expect(blink.press(TOGGLE, now, true)).toBe(false);
      page.tick(now);
    }
    expect(page.cuts).toEqual([0]);
    expect(blink.playing).toBe(false);
  });

  test('swapping sides keeps the same layer showing', () => {
    const blink = new Blink();
    const page = watch(blink);
    page.press(show('right'), 0);
    page.swap(10);
    expect(blink.showing).toBe('left');
    expect(page.onScreen()).toBe('roman');
    expect(blink.dueAt()).toBeNull();
    expect(page.cuts).toEqual([0]);
  });

  test('a cut waiting when the sides swap goes to the layer it was asked for', () => {
    const blink = new Blink();
    const page = watch(blink);
    page.press(show('right'), 0);
    page.press(show('left'), 10);
    page.swap(20);
    expect(blink.showing).toBe('left');
    page.tick(MIN_CUT_GAP_MS);
    expect(blink.showing).toBe('right');
    expect(page.onScreen()).toBe('hubble');
  });

  test('a new layer on the side showing is a cut, and the screen keeps the old one until the cap allows it', () => {
    const blink = new Blink();
    const page = watch(blink);
    page.pick('left', 'webb', 0);
    expect(page.onScreen()).toBe('webb');
    expect(blink.held).toBeNull();
    page.pick('left', 'hubble', 10);
    // Too soon after the last cut: Webb stays on screen, and the engine must keep drawing it.
    expect(page.onScreen()).toBe('webb');
    expect(blink.held).toBe('webb');
    expect(blink.drawn({ ...HUBBLE_ROMAN, left: 'hubble' }).left).toBe('webb');
    expect(blink.dueAt()).toBe(MIN_CUT_GAP_MS);
    page.tick(MIN_CUT_GAP_MS - 1);
    expect(page.onScreen()).toBe('webb');
    page.tick(MIN_CUT_GAP_MS);
    expect(page.onScreen()).toBe('hubble');
    expect(blink.held).toBeNull();
    expect(page.cuts).toEqual([0, MIN_CUT_GAP_MS]);
    expect(blink.dueAt()).toBeNull();
  });

  test('picking back the layer still on screen drops the cut waiting for it', () => {
    const blink = new Blink();
    const page = watch(blink);
    page.pick('left', 'webb', 0);
    page.pick('left', 'hubble', 10);
    page.pick('left', 'webb', 20);
    expect(blink.held).toBeNull();
    expect(blink.dueAt()).toBeNull();
    page.tick(5000);
    expect(page.cuts).toEqual([0]);
  });

  test('a new layer on the side out of sight is no cut', () => {
    const blink = new Blink();
    const page = watch(blink);
    page.press(show('right'), 0);
    page.pick('left', 'webb', 10);
    expect(page.onScreen()).toBe('roman');
    expect(blink.held).toBeNull();
    expect(page.cuts).toEqual([0]);
  });

  test('a cut to the other side drops the layer a side was holding', () => {
    const blink = new Blink();
    const page = watch(blink);
    page.press(show('right'), 0);
    page.pick('right', 'webb', 10);
    expect(blink.held).toBe('roman');
    page.press(show('left'), 20);
    page.tick(MIN_CUT_GAP_MS);
    expect(page.onScreen()).toBe('hubble');
    expect(blink.held).toBeNull();
    page.press(show('right'), 2 * MIN_CUT_GAP_MS);
    expect(page.onScreen()).toBe('webb');
  });

  test('a visitor flipping the showing side’s telescope as fast as they can still sees at most three cuts a second', () => {
    const blink = new Blink();
    const page = watch(blink);
    for (let now = 0; now < 10_000; now += 5) {
      page.pick('left', (now / 5) % 2 === 0 ? 'webb' : 'hubble', now);
      page.tick(now);
    }
    expectWithinCap(page.cuts);
    expect(page.cuts.length).toBeGreaterThan(20);
  });

  test('plays well under the cap', () => {
    expect(BLINK_INTERVAL_MS).toBeGreaterThanOrEqual(MIN_CUT_GAP_MS);
    expect(1000 / BLINK_INTERVAL_MS).toBeLessThanOrEqual(MAX_CUTS_PER_SECOND);
  });

  test('no schedule of presses, picks, swaps, ticks and tiles cuts more than three times in any second', () => {
    // A small seeded generator, so a failure can be replayed.
    let seed = 7;
    const random = () => {
      seed = (seed * 1103515245 + 12345) % 2 ** 31;
      return seed / 2 ** 31;
    };
    for (let run = 0; run < 200; run++) {
      const blink = new Blink();
      const page = watch(blink);
      let now = 0;
      for (let step = 0; step < 300; step++) {
        now += random() < 0.3 ? 0 : Math.floor(random() * 120);
        const roll = random();
        if (roll < 0.1) page.press(TOGGLE, now);
        else if (roll < 0.35) page.press(show(random() < 0.5 ? 'left' : 'right'), now);
        else if (roll < 0.4) page.press(show('left'), now, true);
        else if (roll < 0.5) page.pick(random() < 0.5 ? 'left' : 'right', LAYER_IDS[Math.floor(random() * LAYER_IDS.length)]!, now);
        else if (roll < 0.55) page.swap(now);
        else page.tick(now, random() < 0.8);
        const due = blink.dueAt();
        // The page wakes at the time blink asks for, as Viewer does.
        if (due !== null && random() < 0.5) page.tick(Math.max(now, due), true);
      }
      expectWithinCap(page.cuts);
    }
  });

  test('a visitor hammering both sides as fast as they can still sees at most three cuts a second', () => {
    const blink = new Blink();
    const page = watch(blink);
    for (let now = 0; now < 10_000; now += 5) {
      page.press(show((now / 5) % 2 === 0 ? 'right' : 'left'), now);
      page.tick(now);
    }
    expectWithinCap(page.cuts);
    expect(page.cuts.length).toBeGreaterThan(20);
  });
});
