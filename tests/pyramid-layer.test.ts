import { expect, test } from 'bun:test';
import type { Mesh, ShaderMaterial } from 'three';
import { CATALOG } from '../shared/catalog';
import { footprintOf, framingView, stackIndex } from '../shared/footprint';
import { tileDrawOrder } from '../src/viewer/draw-order';
import { createProjectionUniform } from '../src/viewer/projection';
import { PyramidLayer } from '../src/viewer/pyramid-layer';
import { REPEATED_FAILURES } from '../src/viewer/tile-status';
import { SkyView } from '../src/viewer/view';
import { flush, frameInfo, MemoryTiles } from './memory-tiles';

/** A pyramid level from a tile URL, `<image>/<level>/<col>_<row>.<ext>`. */
function levelOf(url: string): number {
  return Number(url.split('/').at(-2));
}

function setup() {
  const view = new SkyView();
  view.resize(1440, 900);
  const image = CATALOG[0]!;
  const fit = framingView(footprintOf(image), view);
  const tiles = new MemoryTiles();
  let changes = 0;
  const layer = new PyramidLayer(image, '/tiles', createProjectionUniform(), () => changes++, tiles);
  let frame = 0;
  const update = (budget = Infinity) => layer.update(view, frameInfo(tiles, ++frame, budget));
  return {
    view,
    fit,
    layer,
    tiles,
    update,
    changes: () => changes,
    /** Drawn meshes of one pyramid level, which tileDrawOrder tells apart. */
    drawn: (level: number) =>
      (layer.group.children as Mesh<never, ShaderMaterial>[]).filter(
        (mesh) => mesh.visible && mesh.renderOrder === tileDrawOrder(stackIndex(footprintOf(image)), level),
      ),
    /**
     * Run frames and land every request as it goes out, except those `hold`
     * keeps in flight, until nothing else is left to land.
     */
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

/** The level a view of a quarter of the image's width ends up asking for. */
async function zoomedTarget(): Promise<number> {
  const probe = setup();
  probe.view.set({ ...probe.fit, fov: probe.fit.fov / 4 });
  await probe.settle();
  return Math.max(...probe.tiles.loads.map((load) => levelOf(load.url)));
}

test('a late coarse tile hidden under finer ones is not left counted as missing', async () => {
  const target = await zoomedTarget();
  const { view, fit, layer, tiles, update, settle } = setup();
  view.set({ ...fit, fov: fit.fov / 4 });
  const late = (url: string) => levelOf(url) === target - 2;
  await settle(late);
  tiles.advance(10_000);
  update();
  const held = tiles.inFlight();
  expect(held.length).toBeGreaterThan(0);
  expect(held.every((load) => late(load.url))).toBe(true);

  for (const load of held) tiles.succeed(load);
  await flush();
  // Run frames for as long as the layer asks for them, as the renderer does.
  // Capped, so a layer that never stops asking fails instead of hanging.
  let frames = 0;
  while (update() && frames < 100) {
    tiles.advance(16);
    frames++;
  }
  expect(frames).toBeLessThan(100);
  expect(layer.progress.pending).toBe(0);
});

test('a tile that lands just after the target level drops by one is drawn', async () => {
  const target = await zoomedTarget();
  const { view, fit, tiles, update, settle, drawn } = setup();
  view.set({ ...fit, fov: fit.fov / 4 });
  const fine = (url: string) => levelOf(url) === target;
  await settle(fine);
  const landing = tiles.inFlight();
  expect(landing.length).toBeGreaterThan(0);
  expect(landing.every((load) => fine(load.url))).toBe(true);
  for (const load of landing) tiles.succeed(load);
  await flush();

  // Zoom out one level. Only every second level below the new target is
  // requested, so the fine tiles no longer are, though they are still the
  // sharpest thing to draw where they lie.
  view.set({ ...fit, fov: fit.fov / 2 });
  const before = tiles.loads.length;
  tiles.advance(1_000);
  update();
  const requested = tiles.loads.slice(before).map((load) => levelOf(load.url));
  expect(Math.max(...requested)).toBe(target - 1);
  expect(drawn(target).length).toBe(landing.length);
});

test('the base tile backs off 1.5, 5 and then 15 s, and counts as failing once failures repeat', async () => {
  const { view, fit, layer, tiles, update, changes, settle } = setup();
  view.set(fit);
  const base = layer.thumbnailUrl;
  // Everything else lands, so the base tile never waits for a free connection.
  await settle((url) => url === base);
  for (const [failures, delay] of [[1, 1500], [2, 5000], [3, 15000], [4, 15000]] as const) {
    tiles.fail(tiles.last(base)!);
    await flush();
    const woken = changes();
    tiles.advance(delay - 1);
    update();
    expect(layer.progress.failing).toBe(failures >= REPEATED_FAILURES ? 1 : 0);
    expect(tiles.last(base)!.settled).toBe(true);
    // The loop is woken 20 ms after the retry is due, without a frame in between.
    tiles.advance(21);
    expect(changes()).toBe(woken + 1);
    update();
    expect(tiles.last(base)!.settled).toBe(false);
  }

  layer.retryNow();
  tiles.fail(tiles.last(base)!);
  await flush();
  layer.retryNow();
  update();
  expect(tiles.last(base)!.settled).toBe(false);
  expect(layer.progress.failing).toBe(0);
});

test('the base tile builds the coverage mask and is never evicted', async () => {
  const { view, fit, layer, tiles, update, settle, drawn } = setup();
  view.set(fit);
  update();
  const base = tiles.last(layer.thumbnailUrl)!;
  // A 16 px base tile: sky inside a black frame 3 px wide.
  const rgba = new Uint8ClampedArray(16 * 16 * 4);
  for (let y = 3; y < 13; y++) rgba.fill(200, (y * 16 + 3) * 4, (y * 16 + 13) * 4);
  tiles.succeed(base, 16, 16, rgba);
  await flush();
  await settle();
  const baseLevel = layer.image.pyramid.minLevel;
  expect(drawn(baseLevel).length).toBe(1);
  const mask = drawn(baseLevel)[0]!.material.uniforms.mask!.value.image as { width: number; data: Uint8Array };
  expect(mask.width).toBe(16);
  expect(mask.data[8 * 16 + 8]).toBe(255);
  expect(mask.data[8 * 16 + 3]).toBe(0);

  // Pan across the image at full zoom until hundreds of tiles have come and gone.
  const width = fit.fov / 64;
  for (let step = 0; step < 60; step++) {
    view.set({ ...fit, ra: fit.ra + (step % 8) * width - 4 * width, dec: fit.dec + Math.floor(step / 8) * width - 4 * width, fov: width });
    await settle();
  }
  view.set(fit);
  update();
  expect(drawn(baseLevel).length).toBe(1);
  expect(tiles.bitmaps.length).toBeGreaterThan(160);
  expect(layer.group.children.length).toBeLessThanOrEqual(160);

  layer.dispose();
  expect(tiles.bitmaps.every((bitmap) => bitmap.closed)).toBe(true);
});
