import { afterAll, beforeAll, expect, test } from 'bun:test';
import { SkyEngine } from '../src/viewer/engine';
import { DEFAULT_SURVEY_ID, surveyById } from '../src/viewer/surveys';

interface TileInternals {
  key: string;
  level: number;
  lastUsed: number;
  mesh: { visible: boolean } | null;
}

/** The private parts of PyramidLayer these tests drive by hand. */
interface LayerInternals {
  tiles: Map<string, TileInternals>;
  maskSize: { width: number; height: number } | null;
  onTileLoaded(key: string, bitmap: ImageBitmap): void;
}

// Tiles are delivered by hand, so no request ever settles.
const realFetch = globalThis.fetch;
beforeAll(() => {
  globalThis.fetch = (() => new Promise(() => {})) as unknown as typeof fetch;
});
afterAll(() => {
  globalThis.fetch = realFetch;
});

function setup() {
  const engine = new SkyEngine(surveyById(DEFAULT_SURVEY_ID));
  engine.resize(1440, 900);
  const layer = engine.images[0]!;
  const fit = engine.viewForImage(layer.image.id)!;
  const internals = layer as unknown as LayerInternals;
  // Building the coverage mask needs a DOM canvas.
  internals.maskSize = { width: 1, height: 1 };
  let frame = 0;
  return {
    engine,
    layer,
    fit,
    tiles: () => [...internals.tiles.values()],
    frame: () => frame,
    deliver: (tiles: TileInternals[]) => {
      for (const tile of tiles) {
        internals.onTileLoaded(tile.key, { width: 512, height: 512, close() {} } as unknown as ImageBitmap);
      }
    },
    // Frame times are offsets from the present, because a tile's fade runs from when it arrives.
    update: (ms: number) =>
      layer.update(engine.view, { frame: ++frame, now: performance.now() + ms, dpr: 1, upload: () => true }),
  };
}

test('a late coarse tile hidden under finer ones is not left counted as missing', () => {
  const { engine, layer, fit, tiles, deliver, update } = setup();
  engine.view.set({ ...fit, fov: fit.fov / 4 });
  update(0);
  const all = tiles();
  const target = Math.max(...all.map((tile) => tile.level));
  const late = all.filter((tile) => tile.level === target - 2);
  expect(late.length).toBeGreaterThan(0);
  deliver(all.filter((tile) => !late.includes(tile)));
  update(0);
  update(10_000);

  deliver(late);
  // Run frames for as long as the layer asks for them, as the renderer does.
  // Capped, so a layer that never stops asking fails instead of hanging.
  let frames = 0;
  for (let ms = 20_000; update(ms) && frames < 100; ms += 16) frames++;
  expect(frames).toBeLessThan(100);
  expect(layer.progress.pending).toBe(0);
});

test('a tile that lands just after the target level drops by one is drawn', () => {
  const { engine, fit, tiles, frame, deliver, update } = setup();
  engine.view.set({ ...fit, fov: fit.fov / 4 });
  update(0);
  const target = Math.max(...tiles().map((tile) => tile.level));
  const fine = tiles().filter((tile) => tile.level === target);

  // Zoom out one level. Only every second level below the new target is
  // requested, so the fine tiles no longer are, though they are still the
  // sharpest thing to draw where they lie.
  engine.view.set({ ...fit, fov: fit.fov / 2 });
  update(0);
  const requested = tiles().filter((tile) => tile.lastUsed === frame());
  expect(Math.max(...requested.map((tile) => tile.level))).toBe(target - 1);

  deliver(fine);
  update(1_000);
  expect(fine.length).toBeGreaterThan(0);
  expect(fine.every((tile) => tile.mesh?.visible)).toBe(true);
});
