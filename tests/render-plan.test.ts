import { describe, expect, test } from 'bun:test';
import type { Comparison } from '../shared/compare';
import { ALL_LAYERS } from '../shared/layers';
import { renderPlan } from '../src/viewer/render-plan';

const compare = (mode: Comparison['mode'], split = 50): Comparison => ({ left: 'hubble', right: 'roman', mode, split });

describe('the plain view', () => {
  test('is one pass of the switched-on layers, bottom to top, over the whole canvas', () => {
    expect(renderPlan(null, 'left', ALL_LAYERS, 1440)).toEqual({
      passes: [{ layers: ['roman', 'hubble', 'webb'], columns: null, toFadeBuffer: false }],
      fadeOpacity: 0,
    });
    expect(renderPlan(null, 'right', new Set(['webb', 'roman']), 1440).passes).toEqual([
      { layers: ['roman', 'webb'], columns: null, toFadeBuffer: false },
    ]);
    expect(renderPlan(null, 'left', new Set(), 1440).passes).toEqual([{ layers: [], columns: null, toFadeBuffer: false }]);
  });
});

describe('the divider', () => {
  test('draws the left side left of the split and the right side right of it, one layer each', () => {
    expect(renderPlan(compare('divider', 40), 'left', ALL_LAYERS, 1000)).toEqual({
      passes: [
        { layers: ['hubble'], columns: { x: 0, width: 400 }, toFadeBuffer: false },
        { layers: ['roman'], columns: { x: 400, width: 600 }, toFadeBuffer: false },
      ],
      fadeOpacity: 0,
    });
  });

  test('gives a side the whole canvas when the split leaves the other none', () => {
    expect(renderPlan(compare('divider', 0), 'left', ALL_LAYERS, 1000).passes).toEqual([
      { layers: ['roman'], columns: null, toFadeBuffer: false },
    ]);
    expect(renderPlan(compare('divider', 100), 'left', ALL_LAYERS, 1000).passes).toEqual([
      { layers: ['hubble'], columns: null, toFadeBuffer: false },
    ]);
    // Less than half a pixel of a side is no side at all.
    expect(renderPlan(compare('divider', 0.04), 'left', ALL_LAYERS, 1000).passes).toHaveLength(1);
  });

  test('the two sides meet on a whole pixel with no gap and no overlap, at every width and split', () => {
    for (const width of [1, 2, 319, 390, 780, 1440, 2879, 2880, 3840]) {
      for (let split = 0; split <= 100; split += 0.7) {
        const { passes } = renderPlan(compare('divider', split), 'left', ALL_LAYERS, width);
        let x = 0;
        for (const pass of passes) {
          const columns = pass.columns ?? { x: 0, width };
          expect(Number.isInteger(columns.x) && Number.isInteger(columns.width)).toBe(true);
          expect(columns.x).toBe(x);
          expect(columns.width).toBeGreaterThan(0);
          x += columns.width;
        }
        expect(x).toBe(width);
        // The divider sits within half a pixel of the split.
        if (passes.length === 2) expect(Math.abs(passes[1]!.columns!.x - (split / 100) * width)).toBeLessThanOrEqual(0.5);
      }
    }
  });

  test('ignores the layers the plain view has on, and a split out of range', () => {
    expect(renderPlan(compare('divider', 140), 'left', new Set(['webb']), 1000).passes).toEqual([
      { layers: ['hubble'], columns: null, toFadeBuffer: false },
    ]);
    expect(renderPlan(compare('divider', -5), 'left', new Set(), 1000).passes).toEqual([
      { layers: ['roman'], columns: null, toFadeBuffer: false },
    ]);
  });
});

describe('fade', () => {
  test('draws the left side whole into the fade buffer first, then the right side onto the canvas, laid together at the split', () => {
    expect(renderPlan(compare('fade', 30), 'left', ALL_LAYERS, 1000)).toEqual({
      passes: [
        { layers: ['hubble'], columns: null, toFadeBuffer: true },
        { layers: ['roman'], columns: null, toFadeBuffer: false },
      ],
      fadeOpacity: 0.3,
    });
  });

  test('draws one side straight onto the canvas when the other does not show', () => {
    expect(renderPlan(compare('fade', 0), 'left', ALL_LAYERS, 1000)).toEqual({
      passes: [{ layers: ['roman'], columns: null, toFadeBuffer: false }],
      fadeOpacity: 0,
    });
    expect(renderPlan(compare('fade', 100), 'left', ALL_LAYERS, 1000)).toEqual({
      passes: [{ layers: ['hubble'], columns: null, toFadeBuffer: false }],
      fadeOpacity: 0,
    });
  });
});

describe('blink', () => {
  test('draws only the side showing, over the whole canvas, whatever the split', () => {
    expect(renderPlan(compare('blink', 20), 'left', ALL_LAYERS, 1000).passes).toEqual([
      { layers: ['hubble'], columns: null, toFadeBuffer: false },
    ]);
    expect(renderPlan(compare('blink', 20), 'right', ALL_LAYERS, 1000).passes).toEqual([
      { layers: ['roman'], columns: null, toFadeBuffer: false },
    ]);
  });
});

test('every pass of a comparison draws exactly one layer over the backdrop', () => {
  for (const mode of ['divider', 'fade', 'blink'] as const) {
    for (const split of [0, 1, 33, 50, 99, 100]) {
      for (const showing of ['left', 'right'] as const) {
        for (const pass of renderPlan(compare(mode, split), showing, ALL_LAYERS, 1440).passes) {
          expect(pass.layers).toHaveLength(1);
        }
      }
    }
  }
});
