import { expect, test } from 'bun:test';
import type { Mesh, ShaderMaterial } from 'three';
import { separation } from '../src/sky/coords';
import { tileBounds, tileFromIndex } from '../src/sky/healpix';
import { HipsLayer } from '../src/viewer/hips-layer';
import { createProjectionUniform } from '../src/viewer/projection';
import { DEFAULT_SURVEY_ID, surveyById } from '../src/viewer/surveys';
import { REPEATED_FAILURES } from '../src/viewer/tile-status';
import { SkyView } from '../src/viewer/view';
import { flush, frameInfo, MemoryTiles } from './memory-tiles';

/** HiPS order and pixel index from a tile URL, `.../Norder<k>/Dir<d>/Npix<i>.<ext>`. */
function parse(url: string): { order: number; ipix: number } {
  const match = /Norder(\d+)\/Dir\d+\/Npix(\d+)\./.exec(url)!;
  return { order: Number(match[1]), ipix: Number(match[2]) };
}

function setup() {
  const view = new SkyView();
  view.resize(1440, 900);
  view.set({ ra: 83.8, dec: -5.4, fov: 60 });
  const tiles = new MemoryTiles();
  let changes = 0;
  const layer = new HipsLayer(surveyById(DEFAULT_SURVEY_ID), createProjectionUniform(), () => changes++, tiles);
  let frame = 0;
  const update = (budget = Infinity) => layer.update(view, frameInfo(tiles, ++frame, budget));
  /** True when the tile behind a URL overlaps the view cone. */
  const onScreen = (url: string) => {
    const { order, ipix } = parse(url);
    const bounds = tileBounds(tileFromIndex(order, ipix));
    return separation(view.forward, bounds.center) < view.radius + bounds.radius;
  };
  return {
    view,
    layer,
    tiles,
    update,
    onScreen,
    changes: () => changes,
    /** Meshes of one order, drawn or not. Meshes are ordered by HiPS order. */
    meshes: (order: number) =>
      (layer.group.children as Mesh<never, ShaderMaterial>[]).filter((mesh) => mesh.renderOrder === order),
    /** As in the pyramid tests: land every request except those `hold` keeps in flight. */
    async settle(hold: (url: string) => boolean = () => false) {
      for (let rounds = 0; rounds < 200; rounds++) {
        update();
        const ready = tiles.inFlight().filter((load) => !hold(load.url));
        if (!ready.length) return;
        for (const load of ready) tiles.succeed(load);
        await flush();
      }
      throw new Error('never settled');
    },
  };
}

test('base tiles behind the viewer load, but only tiles on screen count as missing', async () => {
  const { layer, tiles, update, settle, onScreen } = setup();
  const behind = (url: string) => parse(url).order === 0 && !onScreen(url);
  await settle(behind);
  update();
  const waiting = tiles.inFlight();
  expect(waiting.length).toBeGreaterThan(0);
  expect(waiting.every((load) => behind(load.url))).toBe(true);
  expect(layer.progress.pending).toBe(0);
  const base = new Set(tiles.loads.filter((load) => parse(load.url).order === 0).map((load) => load.url));
  expect(base.size).toBe(12);
});

test('a tile fades in over 260 ms from when it arrives', async () => {
  const { tiles, update, meshes, onScreen } = setup();
  update();
  const load = tiles.inFlight().find((candidate) => parse(candidate.url).order === 0 && onScreen(candidate.url))!;
  tiles.succeed(load);
  await flush();
  tiles.advance(130);
  expect(update()).toBe(true);
  const [mesh] = meshes(0);
  expect(mesh!.material.uniforms.opacity!.value).toBeCloseTo(0.5);
  tiles.advance(130);
  update();
  expect(mesh!.material.uniforms.opacity!.value).toBe(1);
});

test('a tile that arrives too fine for the view waits decoded, uncounted, until it shows', async () => {
  const probe = setup();
  probe.view.set({ fov: 1 });
  await probe.settle();
  const target = Math.max(...probe.tiles.loads.map((load) => parse(load.url).order));

  const { view, layer, tiles, update, settle, meshes } = setup();
  view.set({ fov: 1 });
  const fine = (url: string) => parse(url).order === target;
  await settle(fine);
  const landing = tiles.inFlight();
  expect(landing.length).toBeGreaterThan(0);
  for (const load of landing) tiles.succeed(load);
  await flush();

  view.set({ fov: 8 });
  await settle();
  expect(meshes(target).length).toBe(0);
  let frames = 0;
  while (update() && frames < 100) {
    tiles.advance(16);
    frames++;
  }
  expect(frames).toBeLessThan(100);
  expect(layer.progress.pending).toBe(0);
  const arrived = new Set(landing.map((load) => load.url));
  const before = tiles.loads.length;

  view.set({ fov: 1 });
  tiles.advance(1_000);
  update();
  expect(meshes(target).filter((mesh) => mesh.visible).length).toBe(arrived.size);
  expect(tiles.loads.slice(before).some((load) => arrived.has(load.url))).toBe(false);
});

test('a base tile backs off 2 s, doubling up to 30 s, and counts as failing once failures repeat', async () => {
  const { layer, tiles, update, settle, onScreen, changes } = setup();
  update();
  const url = tiles.inFlight().find((load) => parse(load.url).order === 0 && onScreen(load.url))!.url;
  await settle((candidate) => candidate === url);
  const delays = [2000, 4000, 8000, 16000, 30000, 30000];
  for (const [i, delay] of delays.entries()) {
    tiles.fail(tiles.last(url)!);
    await flush();
    const woken = changes();
    tiles.advance(delay - 1);
    update();
    expect(layer.progress.failing).toBe(i + 1 >= REPEATED_FAILURES ? 1 : 0);
    expect(tiles.last(url)!.settled).toBe(true);
    tiles.advance(21);
    expect(changes()).toBe(woken + 1);
    update();
    expect(tiles.last(url)!.settled).toBe(false);
  }

  tiles.fail(tiles.last(url)!);
  await flush();
  layer.retryNow();
  update();
  expect(tiles.last(url)!.settled).toBe(false);
  expect(layer.progress.failing).toBe(0);
});

test('eviction never frees the 12 base tiles', async () => {
  const { view, layer, tiles, settle } = setup();
  const baseLoads = () => tiles.loads.filter((load) => parse(load.url).order === 0).length;
  await settle();
  expect(baseLoads()).toBe(12);
  for (let step = 0; step < 40; step++) {
    view.set({ ra: step * 9, dec: (step % 5) * 30 - 60, fov: 2 });
    await settle();
  }
  expect(tiles.bitmaps.length).toBeGreaterThan(300);
  // Always wanted, so one that had been evicted would have been asked for again.
  expect(baseLoads()).toBe(12);

  layer.dispose();
  expect(layer.group.children.length).toBe(0);
  expect(tiles.bitmaps.every((bitmap) => bitmap.closed)).toBe(true);
});
