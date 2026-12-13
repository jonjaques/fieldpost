import { describe, expect, test } from 'bun:test';
import { dateLabel, sideDate, splitValue } from '../shared/brand';
import type { Comparison } from '../shared/compare';
import { FOOTPRINTS, framingView, stackFor, type Footprint } from '../shared/footprint';
import {
  comparisonShowing,
  forScreen,
  compareBand,
  controlLayout,
  handleCenter,
  handleTrack,
  labelPlaces,
  modesFor,
  openingComparison,
  sideImage,
  splitAfterKey,
  SPLIT_STEP,
  swapSides,
  wholeViewFor,
  withSideLayer,
} from '../src/app/compare';
import { SkyView } from '../src/viewer/view';

const HUBBLE_ROMAN: Comparison = { left: 'hubble', right: 'roman', mode: 'divider', split: 50 };
const field = (id: string): Footprint => FOOTPRINTS.find((footprint) => footprint.image.id === id)!;
/** The field of a view framing `footprint` on a screen of this size. */
const framed = (footprint: Footprint, width = 1440, height = 900): number => {
  const view = new SkyView();
  view.resize(width, height);
  return framingView(footprint, view).fov;
};

describe('opening the compare view', () => {
  test('puts Roman on the right, and on the left the other layer the visitor is looking at', () => {
    for (const [width, height] of [[1440, 900], [390, 844]] as const) {
      // Roman's Orion field: Hubble's wide mosaic, not the Webb frame too small to see at its center.
      expect(openingComparison(field('orion').center, framed(field('orion'), width, height))).toEqual(HUBBLE_ROMAN);
      const cliffs = field('webb-weic2205a');
      expect(openingComparison(cliffs.center, framed(cliffs, width, height))).toEqual({ ...HUBBLE_ROMAN, left: 'webb' });
    }
  });

  test('takes the topmost other image under the center when none looks large, and Hubble when there is none', () => {
    // From afar, the Webb frame at Orion's center is the topmost image under it.
    expect(openingComparison(field('orion').center, 60).left).toBe('webb');
    // Nothing but Roman lies under Abell 3128's center.
    expect(openingComparison(field('abell-3128').center, framed(field('abell-3128')))).toEqual(HUBBLE_ROMAN);
  });

  test('takes the topmost in the visitor’s layer order', () => {
    // With Hubble moved over Webb, Hubble's Orion mosaic is the topmost image under its center from afar.
    expect(openingComparison(field('orion').center, 60, stackFor(['roman', 'webb', 'hubble'])).left).toBe('hubble');
  });
});

describe('picking the layer on a side', () => {
  test('puts the picked layer on that side and keeps the other side, the mode and the split', () => {
    const fade: Comparison = { ...HUBBLE_ROMAN, mode: 'fade', split: 30 };
    expect(withSideLayer(fade, 'left', 'webb')).toEqual({ ...fade, left: 'webb' });
    expect(withSideLayer(fade, 'right', 'webb')).toEqual({ ...fade, right: 'webb' });
  });

  test('swaps the sides when the picked layer is on the other one, since a side never shows the same layer twice', () => {
    expect(withSideLayer(HUBBLE_ROMAN, 'left', 'roman')).toEqual(swapSides(HUBBLE_ROMAN));
    expect(withSideLayer(HUBBLE_ROMAN, 'right', 'hubble')).toEqual(swapSides(HUBBLE_ROMAN));
  });

  test('changes nothing when the side already shows it', () => {
    expect(withSideLayer(HUBBLE_ROMAN, 'left', 'hubble')).toBe(HUBBLE_ROMAN);
    expect(withSideLayer(HUBBLE_ROMAN, 'right', 'roman')).toBe(HUBBLE_ROMAN);
  });
});

describe('the divider’s keys', () => {
  test('the arrows move it to the next step of 5 percent, right and up toward the left side', () => {
    expect(splitAfterKey(50, 'ArrowRight')).toBe(55);
    expect(splitAfterKey(50, 'ArrowUp')).toBe(55);
    expect(splitAfterKey(50, 'ArrowLeft')).toBe(45);
    expect(splitAfterKey(50, 'ArrowDown')).toBe(45);
    // After a drag, the first step lands on the grid.
    expect(splitAfterKey(47.3, 'ArrowRight')).toBe(50);
    expect(splitAfterKey(47.3, 'ArrowLeft')).toBe(45);
    expect(splitAfterKey(45.0000001, 'ArrowLeft')).toBe(40);
    expect(splitAfterKey(100, 'ArrowRight')).toBe(100);
    expect(splitAfterKey(0, 'ArrowLeft')).toBe(0);
    expect(splitAfterKey(98, 'ArrowRight')).toBe(100);
    expect(splitAfterKey(3, 'ArrowLeft')).toBe(0);
  });

  test('crosses the whole width in steps of 5', () => {
    let split = 0;
    const visited = [split];
    while (split < 100) visited.push((split = splitAfterKey(split, 'ArrowRight')!));
    expect(visited).toHaveLength(100 / SPLIT_STEP + 1);
    while (split > 0) split = splitAfterKey(split, 'ArrowLeft')!;
    expect(split).toBe(0);
  });

  test('Home and End send it to either edge', () => {
    expect(splitAfterKey(37, 'Home')).toBe(0);
    expect(splitAfterKey(37, 'End')).toBe(100);
  });

  test('leaves every other key alone, so it reaches the page', () => {
    for (const key of ['Enter', ' ', 'Tab', 'PageUp', '+', '-', 'a', 'Escape']) expect(splitAfterKey(50, key)).toBeNull();
  });

  test('its spoken value names both sides and their shares, left first', () => {
    expect(splitValue({ ...HUBBLE_ROMAN, split: 40 })).toBe('Hubble 40 percent, Roman 60 percent');
    expect(splitValue({ ...HUBBLE_ROMAN, left: 'roman', right: 'webb', split: 100 })).toBe('Roman 100 percent, Webb 0 percent');
    expect(splitValue({ ...HUBBLE_ROMAN, split: 33.4 })).toBe('Hubble 33 percent, Roman 67 percent');
  });
});

describe('a tap on a side’s label', () => {
  test('gives that side the whole view, without dragging', () => {
    expect(wholeViewFor({ ...HUBBLE_ROMAN, split: 40 }, 'left').split).toBe(100);
    expect(wholeViewFor({ ...HUBBLE_ROMAN, split: 40 }, 'right').split).toBe(0);
    expect(wholeViewFor({ ...HUBBLE_ROMAN, mode: 'fade', split: 40 }, 'left')).toEqual({ ...HUBBLE_ROMAN, mode: 'fade', split: 100 });
  });

  test('leaves blink’s split alone, since blink shows that side instead', () => {
    const blink: Comparison = { ...HUBBLE_ROMAN, mode: 'blink', split: 40 };
    expect(wholeViewFor(blink, 'right')).toBe(blink);
  });
});

describe('the mode switch', () => {
  test('offers all three modes, and only the divider and fade on a phone', () => {
    expect(modesFor(false)).toEqual(['divider', 'fade', 'blink']);
    expect(modesFor(true)).toEqual(['divider', 'fade']);
  });

  test('a phone shows blink with the divider, and keeps every other comparison as it is', () => {
    const blink: Comparison = { ...HUBBLE_ROMAN, mode: 'blink', split: 30 };
    expect(forScreen(blink, true)).toEqual({ ...blink, mode: 'divider' });
    expect(forScreen(blink, false)).toBe(blink);
    const fade: Comparison = { ...HUBBLE_ROMAN, mode: 'fade' };
    expect(forScreen(fade, true)).toBe(fade);
  });

  test('swapping sides trades the layers and leaves the divider where it is', () => {
    expect(swapSides({ ...HUBBLE_ROMAN, split: 30 })).toEqual({ ...HUBBLE_ROMAN, left: 'roman', right: 'hubble', split: 30 });
  });
});

describe('picking an observation while comparing', () => {
  test('changes nothing when its layer is already on a side', () => {
    expect(comparisonShowing(HUBBLE_ROMAN, 'hubble')).toBe(HUBBLE_ROMAN);
    expect(comparisonShowing(HUBBLE_ROMAN, 'roman')).toBe(HUBBLE_ROMAN);
  });

  test('puts any other layer on the side that is not Roman, or on the left when neither is', () => {
    expect(comparisonShowing(HUBBLE_ROMAN, 'webb')).toEqual({ ...HUBBLE_ROMAN, left: 'webb' });
    expect(comparisonShowing({ ...HUBBLE_ROMAN, left: 'roman', right: 'hubble' }, 'webb')).toEqual({
      ...HUBBLE_ROMAN,
      left: 'roman',
      right: 'webb',
    });
    expect(comparisonShowing({ ...HUBBLE_ROMAN, left: 'webb', right: 'hubble' }, 'roman')).toEqual({
      ...HUBBLE_ROMAN,
      left: 'roman',
      right: 'hubble',
    });
  });
});

describe('a side’s label', () => {
  test('names the image its layer has under the view, with a date that keeps releases apart from exposures', () => {
    const orion = field('orion');
    const fov = framed(orion);
    const hubble = sideImage(HUBBLE_ROMAN, 'left', orion.center, fov)!;
    const roman = sideImage(HUBBLE_ROMAN, 'right', orion.center, fov)!;
    expect(hubble.id).toBe('hubble-heic0601a');
    expect(dateLabel(hubble.observed, hubble.released)).toBe('Released 2006');
    expect(roman.id).toBe('orion');
    expect(dateLabel(roman.observed, roman.released)).toBe('8 October 2026');
    expect(sideDate(hubble)).toBe('Released 2006');
    expect(sideDate(roman)).toBe('8 October 2026');
  });

  test('names a field still small on screen rather than calling the side empty', () => {
    expect(sideImage(HUBBLE_ROMAN, 'right', field('orion').center, 20)?.id).toBe('orion');
  });

  test('names nothing where its layer has no image under the center', () => {
    const abell = field('abell-3128');
    expect(sideImage(HUBBLE_ROMAN, 'left', abell.center, framed(abell))).toBeNull();
    expect(sideImage(HUBBLE_ROMAN, 'right', abell.center, framed(abell))?.id).toBe('abell-3128');
    expect(sideDate(null)).toBe('No image here');
  });
});

describe('the divider’s handle', () => {
  const screen = { start: 0, end: 1440 };

  test('sits on the line', () => {
    expect(handleCenter(720, screen)).toBe(720);
  });

  test('the divider uses the whole sky, including the margins beside its row', () => {
    const sky = { start: -8, end: 659 };
    const track = handleTrack('divider', sky, { start: 98, end: 553 });
    expect(track).toEqual(sky);
    expect((track.start + track.end) / 2 + 8).toBe(667 / 2);
  });

  test('every fade step moves the handle between the labels, including the first and last', () => {
    const band = { start: 98, end: 553 };
    const { start, end } = handleTrack('fade', { start: -8, end: 659 }, band);
    expect(start).toBe(handleCenter(0, band));
    expect(end).toBe(handleCenter(667, band));
    let previous = start;
    for (let percent = 5; percent <= 100; percent += 5) {
      const x = handleCenter(start + (end - start) * percent / 100, band);
      expect(x).toBeGreaterThan(previous);
      previous = x;
    }
  });

  test('stays whole in the band at either end, so it can be taken back', () => {
    expect(handleCenter(0, screen)).toBe(34);
    expect(handleCenter(1440, screen)).toBe(1406);
    // Where the line runs under the panel, the handle waits beside it.
    expect(handleCenter(100, { start: 328, end: 1440 })).toBe(362);
  });
});

describe('the side labels', () => {
  const screen = { start: 0, end: 1440 };

  test('flank the divider’s line', () => {
    expect(labelPlaces(720, screen, 110, 120)).toEqual({ leftEnd: 714, rightStart: 726 });
  });

  test('stay inside the band and clear of each other at either edge, so both stay in reach', () => {
    for (const band of [screen, { start: 328, end: 1250 }]) {
      for (const x of [0, 5, 60, 400, 1300, 1380, 1440]) {
        const { leftEnd, rightStart } = labelPlaces(x, band, 110, 120);
        expect(leftEnd - 110).toBeGreaterThanOrEqual(band.start + 12);
        expect(rightStart + 120).toBeLessThanOrEqual(band.end - 12);
        expect(rightStart - leftEnd).toBeGreaterThanOrEqual(8);
      }
    }
    expect(labelPlaces(0, screen, 110, 120)).toEqual({ leftEnd: 122, rightStart: 130 });
    expect(labelPlaces(1440, screen, 110, 120)).toEqual({ leftEnd: 1300, rightStart: 1308 });
  });

  test('fit side by side on a phone', () => {
    const { leftEnd, rightStart } = labelPlaces(195, { start: 0, end: 390 }, 100, 110);
    expect(leftEnd).toBe(189);
    expect(rightStart).toBe(201);
    expect(rightStart + 110).toBeLessThanOrEqual(378);
  });
});

describe('the band for the handle and labels', () => {
  test('reserves a row for the handle and side labels in the compact layout, with the labels below under 520px', () => {
    expect(controlLayout(true, 320)).toBe('stacked');
    expect(controlLayout(true, 390)).toBe('stacked');
    expect(controlLayout(true, 519)).toBe('stacked');
    expect(controlLayout(true, 520)).toBe('inline');
    expect(controlLayout(true, 768)).toBe('inline');
    // A short window is compact however wide it is.
    expect(controlLayout(true, 1366)).toBe('inline');
    expect(controlLayout(false, 960)).toBe('floating');
    expect(controlLayout(false, 1280)).toBe('floating');
  });

  test('takes compact from the page, never from a width of its own', () => {
    // The wide layout floats before the page is measured, and at any width measured since.
    expect(controlLayout(false, 0)).toBe('floating');
    expect(controlLayout(false, 195)).toBe('floating');
    // A page that is compact never floats, though it is 960px wide or more.
    expect(controlLayout(true, 960)).toBe('inline');
  });

  const labels = { left: 146, right: 161 };
  const panel = { edge: 'left' as const, start: 16, end: 328 };
  const toolbar = { edge: 'right' as const, start: 1256, end: 1424 };

  test('floating, is the whole width with nothing in the way', () => {
    expect(compareBand('floating', 1440, labels, [])).toEqual({ start: 0, end: 1440 });
  });

  test('floating, keeps clear of the panel on the left and the toolbar on the right', () => {
    expect(compareBand('floating', 1440, labels, [panel, toolbar])).toEqual({ start: 328, end: 1256 });
  });

  test('floating, goes back to the whole width where what is left could not hold both labels', () => {
    const between = (gap: number) =>
      compareBand('floating', 1000, labels, [
        { edge: 'left', start: 0, end: 300 },
        { edge: 'right', start: 300 + gap, end: 1000 },
      ]);
    // Both labels, 12px at each end and 8px between them: 146 + 161 + 24 + 8.
    expect(between(339)).toEqual({ start: 300, end: 639 });
    expect(between(338)).toEqual({ start: 0, end: 1000 });
  });

  test('inline, lies between the side labels at the ends of the row, so the handle never covers one', () => {
    const band = compareBand('inline', 568, labels, []);
    expect(band).toEqual({ start: 146, end: 407 });
    expect(handleCenter(0, band) - 22).toBeGreaterThan(146);
    expect(handleCenter(568, band) + 22).toBeLessThan(407);
    expect(handleCenter(284, band)).toBe(284);
  });

  test('inline, takes the whole row where the 44px handle would not fit between the labels', () => {
    const row = (between: number) => compareBand('inline', 146 + between + 161, labels, []);
    // The handle, 12px at each end and 8px to move in: 44 + 24 + 8.
    expect(row(76)).toEqual({ start: 146, end: 222 });
    expect(row(75)).toEqual({ start: 0, end: 382 });
  });

  test('stacked, is the whole row, since the labels sit below the handle', () => {
    expect(compareBand('stacked', 374, labels, [])).toEqual({ start: 0, end: 374 });
  });

  test('only the floating layout keeps clear of the panel and the toolbar', () => {
    expect(compareBand('inline', 944, labels, [panel, toolbar])).toEqual({ start: 146, end: 783 });
    expect(compareBand('stacked', 374, { left: 60, right: 60 }, [{ edge: 'left', start: 0, end: 100 }])).toEqual({
      start: 0,
      end: 374,
    });
  });
});
