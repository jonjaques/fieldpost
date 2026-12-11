import { expect, test } from 'bun:test';
import type { Mesh } from 'three';
import { CATALOG_BY_ID } from '../shared/catalog';
import { footprintOf, framingView, STACK, stackFor, stackIndex } from '../shared/footprint';
import { ALL_LAYERS, type LayerOrder } from '../shared/layers';
import { FIRST_IMAGE_ORDER, LEVELS_PER_OBSERVATION } from '../src/viewer/draw-order';
import { COMPACT_KEEP_LOADED, KEEP_LOADED, SkyEngine } from '../src/viewer/engine';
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

test('another layer order redraws the tiles already drawn at their new place, and selects by it', async () => {
  const { engine, tiles, update, invalidated } = setup();
  for (let i = 0; i < 4; i++) {
    update();
    for (const load of tiles.inFlight()) tiles.succeed(load);
    await flush();
  }
  update();
  /** Each pyramid's drawn tiles, with the place in the stack their renderOrder gives. */
  const places = () =>
    engine.images.flatMap((pyramid) =>
      (pyramid.group.children as Mesh[])
        .filter((mesh) => mesh.isMesh)
        .map((mesh) => ({
          footprint: footprintOf(pyramid.image),
          place: Math.floor((mesh.renderOrder - FIRST_IMAGE_ORDER) / LEVELS_PER_OBSERVATION),
        })),
    );
  const orion = footprintOf(CATALOG_BY_ID.get('orion')!);
  expect(places().some(({ footprint }) => footprint === orion)).toBe(true);
  for (const { footprint, place } of places()) expect(place).toBe(stackIndex(footprint));

  const romanOnTop: LayerOrder = ['hubble', 'webb', 'roman'];
  const frames = invalidated();
  engine.setOrder(romanOnTop);
  expect(invalidated()).toBe(frames + 1);
  expect(engine.order).toEqual(romanOnTop);
  expect(engine.stack).toBe(stackFor(romanOnTop));
  for (const { footprint, place } of places()) expect(place).toBe(stackIndex(footprint, romanOnTop));
  // Roman's Orion field is the topmost observation the view is in.
  expect(engine.snapshot().activeImageId).toBe('orion');

  // The same order again draws nothing.
  engine.setOrder(['hubble', 'webb', 'roman']);
  expect(invalidated()).toBe(frames + 1);
  await flush();
  engine.dispose();
});

test('progress counts one layer’s observations alone when asked, and everything otherwise', () => {
  const { engine, update } = setup();
  engine.setLayers(['hubble', 'roman']);
  update();
  const roman = engine.progress('roman');
  const hubble = engine.progress('hubble');
  const webb = engine.progress('webb');
  expect(roman.pending).toBeGreaterThan(0);
  expect(hubble.pending).toBeGreaterThan(0);
  // Webb is off, so it lacks nothing.
  expect(webb.pending).toBe(0);
  // Everything adds the backdrop to the layers.
  expect(engine.progress().pending).toBeGreaterThan(roman.pending + hubble.pending);
  engine.dispose();
});

test('a compact engine keeps fewer decoded tiles, and says so', () => {
  const { engine, invalidated } = setup();
  expect(engine.keepLoaded).toBe(KEEP_LOADED);
  engine.setCompact(true);
  expect(engine.keepLoaded).toBe(COMPACT_KEEP_LOADED);
  expect(COMPACT_KEEP_LOADED).toBeLessThan(KEEP_LOADED);
  expect(invalidated()).toBe(1);
  engine.setCompact(false);
  expect(engine.keepLoaded).toBe(KEEP_LOADED);
  engine.dispose();
});

test('after a lost context, every layer asks again for the tiles it had uploaded', async () => {
  const { engine, tiles, update } = setup();
  engine.setLayers(['roman']);
  for (let i = 0; i < 4; i++) {
    update();
    for (const load of tiles.inFlight()) tiles.succeed(load);
    await flush();
  }
  update();
  const meshes = () => {
    let count = 0;
    engine.root.traverse((object) => {
      if ((object as { isMesh?: boolean }).isMesh) count++;
    });
    return count;
  };
  expect(meshes()).toBeGreaterThan(0);
  const uploaded = new Set(tiles.loads.map((load) => load.url));

  engine.contextRestored();
  expect(meshes()).toBe(0);
  const before = tiles.loads.length;
  update();
  const again = tiles.loads.slice(before).map((load) => load.url);
  // The backdrop and Roman's Orion both start over, from the tiles they had.
  expect(again.some((url) => url.startsWith('/tiles/orion/'))).toBe(true);
  expect(again.some((url) => !url.startsWith('/tiles/'))).toBe(true);
  expect(again.every((url) => uploaded.has(url))).toBe(true);
  await flush();
  engine.dispose();
});
