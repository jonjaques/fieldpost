import { describe, expect, test } from 'bun:test';
import {
  DEFAULT_ORDER,
  LAYER_IDS,
  layerOrder,
  layerRank,
  sameOrder,
  topFirst,
  withLayerAt,
  withLayerFromTop,
} from '../shared/layers';

describe('the layer order', () => {
  test('is Roman, Hubble, Webb from the bottom until the visitor changes it', () => {
    expect(DEFAULT_ORDER).toEqual(['roman', 'hubble', 'webb']);
    expect(LAYER_IDS.map((layer) => layerRank(layer))).toEqual([0, 1, 2]);
    expect(layerRank('roman', ['hubble', 'webb', 'roman'])).toBe(2);
  });

  test('read from a list keeps what it names, in its order, with the rest underneath', () => {
    expect(layerOrder(['webb', 'hubble', 'roman'])).toEqual(['webb', 'hubble', 'roman']);
    // A layer the list leaves out goes under the ones it names.
    expect(layerOrder(['webb', 'roman'])).toEqual(['hubble', 'webb', 'roman']);
    expect(layerOrder(['roman'])).toEqual(['hubble', 'webb', 'roman']);
    // Unknown ids and repeats are dropped.
    expect(layerOrder(['spitzer', 'roman', 'roman', 'hubble'])).toEqual(['webb', 'roman', 'hubble']);
    expect(layerOrder([])).toEqual(DEFAULT_ORDER);
  });

  test('always holds every layer once', () => {
    for (const ids of [[], ['webb'], ['webb', 'webb'], ['x', 'hubble'], [...LAYER_IDS].reverse()]) {
      const order = layerOrder(ids);
      expect([...order].sort()).toEqual([...LAYER_IDS].sort());
    }
  });

  test('moving a layer closes the others up around it', () => {
    // To the top, from the bottom.
    expect(withLayerAt(DEFAULT_ORDER, 'roman', 2)).toEqual(['hubble', 'webb', 'roman']);
    // To the bottom, from the top.
    expect(withLayerAt(DEFAULT_ORDER, 'webb', 0)).toEqual(['webb', 'roman', 'hubble']);
    // One step.
    expect(withLayerAt(DEFAULT_ORDER, 'hubble', 2)).toEqual(['roman', 'webb', 'hubble']);
    expect(withLayerAt(DEFAULT_ORDER, 'hubble', 1)).toEqual(DEFAULT_ORDER);
    // Past either end is that end.
    expect(withLayerAt(DEFAULT_ORDER, 'roman', 9)).toEqual(['hubble', 'webb', 'roman']);
    expect(withLayerAt(DEFAULT_ORDER, 'webb', -3)).toEqual(['webb', 'roman', 'hubble']);
  });

  test('two orders are the same when they stack every layer alike', () => {
    expect(sameOrder(DEFAULT_ORDER, ['roman', 'hubble', 'webb'])).toBe(true);
    expect(sameOrder(DEFAULT_ORDER, ['hubble', 'roman', 'webb'])).toBe(false);
  });
});

describe('the panel’s layer list', () => {
  test('lists the layer drawn over the others first', () => {
    expect(topFirst(DEFAULT_ORDER)).toEqual(['webb', 'hubble', 'roman']);
    expect(topFirst(['webb', 'roman', 'hubble'])).toEqual(['hubble', 'roman', 'webb']);
    // A copy, so a list sorted in place never reorders the stack.
    expect(topFirst(DEFAULT_ORDER)).not.toBe(DEFAULT_ORDER);
  });

  test('a layer dragged to a place in the list lands at that place, counted from the top', () => {
    for (const order of [DEFAULT_ORDER, ['hubble', 'webb', 'roman'] as const]) {
      for (const layer of LAYER_IDS) {
        for (let place = 0; place < LAYER_IDS.length; place++) {
          const next = withLayerFromTop(order, layer, place);
          expect(topFirst(next).indexOf(layer)).toBe(place);
          // The others keep their order around it.
          const others = (list: readonly string[]) => list.filter((id) => id !== layer);
          expect(others(next)).toEqual(others(order));
        }
      }
    }
    // Roman, at the bottom of the default order, dragged to the top of the list.
    expect(withLayerFromTop(DEFAULT_ORDER, 'roman', 0)).toEqual(['hubble', 'webb', 'roman']);
  });
});
