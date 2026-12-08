import { afterAll, beforeAll, expect, test } from 'bun:test';
import { SkyEngine } from '../src/viewer/engine';
import { DEFAULT_SURVEY_ID, surveyById } from '../src/viewer/surveys';

/** The private parts of PyramidLayer this test drives by hand. */
interface LayerInternals {
  tiles: Map<string, { key: string; level: number }>;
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

test('a late coarse tile hidden under finer ones is not left counted as missing', () => {
  const engine = new SkyEngine(surveyById(DEFAULT_SURVEY_ID));
  engine.resize(1440, 900);
  const layer = engine.images[0]!;
  const fit = engine.viewForImage(layer.image.id)!;
  engine.view.set({ ...fit, fov: fit.fov / 4 });
  const internals = layer as unknown as LayerInternals;
  // Building the coverage mask needs a DOM canvas.
  internals.maskSize = { width: 1, height: 1 };
  const bitmap = () => ({ width: 512, height: 512, close() {} }) as unknown as ImageBitmap;
  let frame = 0;
  const update = (now: number) => layer.update(engine.view, { frame: ++frame, now, dpr: 1, upload: () => true });

  update(0);
  const tiles = [...internals.tiles.values()];
  const target = Math.max(...tiles.map((tile) => tile.level));
  const late = tiles.filter((tile) => tile.level === target - 2);
  expect(late.length).toBeGreaterThan(0);
  for (const tile of tiles) if (!late.includes(tile)) internals.onTileLoaded(tile.key, bitmap());
  update(0);
  update(10_000);

  for (const tile of late) internals.onTileLoaded(tile.key, bitmap());
  // Run frames for as long as the layer asks for them, as the renderer does.
  // Capped, so a layer that never stops asking fails instead of hanging.
  let frames = 0;
  for (let now = 20_000; update(now) && frames < 100; now += 16) frames++;
  expect(frames).toBeLessThan(100);
  expect(layer.progress.pending).toBe(0);
});
