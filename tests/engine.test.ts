import { expect, test } from 'bun:test';
import { CATALOG_BY_ID } from '../shared/catalog';
import { footprintOf, framingView, STACK } from '../shared/footprint';
import { ALL_LAYERS } from '../shared/layers';
import { SkyEngine } from '../src/viewer/engine';
import { SURVEYS } from '../src/viewer/surveys';
import { flush, frameInfo, MemoryTiles } from './memory-tiles';

/** An engine on in-memory tiles, framed on Roman's Orion field. */
function setup() {
  const tiles = new MemoryTiles();
  const engine = new SkyEngine(SURVEYS[0]!, '/tiles', tiles);
  engine.resize(1440, 900);
  engine.view.set(framingView(footprintOf(CATALOG_BY_ID.get('orion')!), engine.view));
  let invalidated = 0;
  engine.onInvalidate = () => invalidated++;
  let frame = 0;
  const update = () => engine.update(tiles.time, 1, frameInfo(tiles, ++frame).upload);
  /** Observation tiles still in flight. */
  const observationLoads = () => tiles.inFlight().filter((load) => load.url.startsWith('/tiles/'));
  return { tiles, engine, update, observationLoads, invalidated: () => invalidated };
}

test('every layer is on at first, and the pyramids follow the stack', () => {
  const { engine } = setup();
  expect(engine.layers).toEqual(ALL_LAYERS);
  expect(engine.images.map((layer) => layer.image)).toEqual(STACK.map((footprint) => footprint.image));
  for (const layer of engine.images) {
    expect(engine.layerGroups.get(layer.image.layer)!.children).toContain(layer.group);
  }
});

test('a switched-off layer draws nothing and requests no tiles', async () => {
  const { engine, tiles, update, observationLoads } = setup();
  update();
  const orion = observationLoads().filter((load) => load.url.startsWith('/tiles/orion/'));
  expect(orion.length).toBeGreaterThan(0);
  // Roman's Orion, or a Hubble or Webb image stacked over its middle.
  expect(engine.snapshot().activeImageId).not.toBeNull();

  const romanIds = new Set(engine.images.filter((layer) => layer.image.layer === 'roman').map((layer) => layer.image.id));
  const isRoman = (url: string) => romanIds.has(url.split('/')[2]!);
  const settle = () => {
    for (let i = 0; i < 5; i++) {
      tiles.advance(2_000);
      update();
    }
  };

  engine.setLayers([]);
  update();
  // What was in flight is aborted, and nothing new goes out.
  expect(orion.every((load) => load.signal.aborted)).toBe(true);
  let before = tiles.loads.length;
  settle();
  expect(tiles.loads.slice(before).filter((load) => load.url.startsWith('/tiles/'))).toEqual([]);
  expect([...engine.layerGroups.values()].every((group) => !group.visible)).toBe(true);
  expect(engine.images.every((layer) => layer.progress.pending === 0)).toBe(true);
  expect(engine.snapshot().activeImageId).toBeNull();

  // With the other two on, Roman stays dark and is never the one the view is in.
  engine.setLayers(['hubble', 'webb']);
  before = tiles.loads.length;
  settle();
  expect(tiles.loads.slice(before).filter((load) => isRoman(load.url))).toEqual([]);
  expect(engine.layerGroups.get('roman')!.visible).toBe(false);
  expect(engine.layerGroups.get('hubble')!.visible).toBe(true);
  expect(romanIds.has(engine.snapshot().activeImageId ?? '')).toBe(false);

  engine.setLayers(['roman']);
  update();
  expect(engine.layerGroups.get('roman')!.visible).toBe(true);
  expect(observationLoads().some((load) => load.url.startsWith('/tiles/orion/'))).toBe(true);
  expect(engine.snapshot().activeImageId).toBe('orion');
  await flush();
  engine.dispose();
});

test('setting the layers already on changes nothing and draws no frame', () => {
  const { engine, invalidated } = setup();
  engine.setLayers(['webb', 'roman', 'hubble']);
  expect(invalidated()).toBe(0);
  engine.setLayers(['roman']);
  expect(invalidated()).toBe(1);
  expect(engine.layers).toEqual(new Set(['roman']));
});
