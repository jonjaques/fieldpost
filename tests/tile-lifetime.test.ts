import { expect, test } from 'bun:test';
import { BufferGeometry, Group, Mesh, ShaderMaterial } from 'three';
import { Tile, TileBudget, TileLifetime } from '../src/viewer/tile-lifetime';
import { REPEATED_FAILURES } from '../src/viewer/tile-status';
import { flush, frameInfo, MemoryTiles } from './memory-tiles';

const FADE_MS = 100;

/** A bare layer over a TileLifetime: tiles named by key, wanted in the order given. */
function setup(options: { concurrency?: number; keepLoaded?: number; keepKnown?: number } = {}) {
  const tiles = new MemoryTiles();
  const group = new Group();
  let changes = 0;
  let frame = 0;
  const lifetime = new TileLifetime<Tile>(
    {
      group,
      concurrency: options.concurrency ?? 4,
      fadeMs: FADE_MS,
      retryMs: [100, 300],
      keepLoaded: options.keepLoaded ?? 100,
      keepKnown: options.keepKnown ?? 4,
      onChange: () => changes++,
      buildMesh: () => new Mesh(new BufferGeometry(), new ShaderMaterial({ uniforms: { opacity: { value: 0 } } })),
    },
    tiles,
  );
  const tile = (key: string, pinned = false) => lifetime.get(key) ?? lifetime.add(new Tile(key, `/${key}`, pinned));
  return {
    tiles,
    group,
    lifetime,
    tile,
    changes: () => changes,
    /** One frame that wants `keys`, in order, and draws the tiles `shows` lets through. */
    frame(keys: string[], { budget = Infinity, shows = (_: Tile): boolean => true } = {}): boolean {
      const info = frameInfo(tiles, ++frame, budget);
      lifetime.begin(info);
      keys.forEach((key, i) => {
        const t = tile(key);
        t.lastUsed = info.frame;
        lifetime.want(t, i, true);
      });
      return lifetime.draw(shows);
    },
    /** Land the newest load of `key`. */
    async land(key: string) {
      const bitmap = tiles.succeed(tiles.last(`/${key}`)!);
      await flush();
      return bitmap;
    },
  };
}

test('requests go out by priority, at most `concurrency` at once', async () => {
  const { tiles, frame, land } = setup({ concurrency: 2 });
  frame(['a', 'b', 'c']);
  expect(tiles.inFlight().map((load) => load.url)).toEqual(['/a', '/b']);
  await land('a');
  expect(tiles.inFlight().map((load) => load.url)).toEqual(['/b', '/c']);
});

test('a request dropped from the wanted set is aborted, and its late completion is ignored', async () => {
  const { tiles, lifetime, tile, frame, changes } = setup();
  frame(['a']);
  const first = tiles.last('/a')!;
  frame([]);
  expect(first.signal.aborted).toBe(true);

  // Wanted again: a fresh request goes out, and the old one landing late changes nothing.
  frame(['a']);
  const second = tiles.last('/a')!;
  expect(second).not.toBe(first);
  const before = changes();
  const stale = tiles.succeed(first);
  await flush();
  expect(stale.closed).toBe(true);
  expect(changes()).toBe(before);
  expect(tile('a').texture).toBeNull();
  frame(['a']);
  expect(lifetime.progress.pending).toBe(1);
  expect(second.signal.aborted).toBe(false);
});

test('a tile fades in over fadeMs from when it arrives, not from when it is uploaded', async () => {
  const { tiles, group, frame, land } = setup();
  frame(['a']);
  await land('a');
  tiles.advance(FADE_MS / 2);
  // Hidden until now, so this frame uploads it. It is already halfway in.
  expect(frame(['a'])).toBe(true);
  const mesh = group.children[0] as Mesh<BufferGeometry, ShaderMaterial>;
  expect(mesh.visible).toBe(true);
  expect(mesh.material.uniforms.opacity!.value).toBeCloseTo(0.5);
  tiles.advance(FADE_MS / 2);
  expect(frame(['a'])).toBe(false);
  expect(mesh.material.uniforms.opacity!.value).toBe(1);
});

test('a refused upload asks for another frame, and the tile uploads once budget returns', async () => {
  const { tiles, group, frame, land, lifetime, tile } = setup();
  frame(['a', 'b']);
  await land('b');
  await land('a');
  tiles.advance(1_000);

  expect(frame(['a', 'b'], { budget: 0 })).toBe(true);
  expect(group.children.length).toBe(0);
  // Arrived, so not missing while it waits for budget.
  expect(lifetime.progress.pending).toBe(0);

  // Oldest arrival first.
  expect(frame(['a', 'b'], { budget: 1 })).toBe(true);
  expect(tile('b').mesh).not.toBeNull();
  expect(tile('a').mesh).toBeNull();

  expect(frame(['a', 'b'], { budget: 1 })).toBe(false);
  expect(tile('a').mesh).not.toBeNull();
});

test('a tile that does not show stays decoded and waiting, and uploads once it does', async () => {
  const { tiles, frame, land, tile } = setup();
  frame(['a']);
  await land('a');
  tiles.advance(1_000);
  const hidden = { shows: () => false };
  expect(frame(['a'], hidden)).toBe(false);
  expect(tile('a').mesh).toBeNull();
  expect(tiles.loads.length).toBe(1);
  expect(frame(['a'])).toBe(false);
  expect(tile('a').mesh?.visible).toBe(true);
});

test('a failure backs off, wakes the loop when the retry is due, and counts as failing once repeated', async () => {
  const { tiles, frame, lifetime, changes } = setup();
  frame(['a']);
  tiles.fail(tiles.last('/a')!);
  await flush();
  expect(changes()).toBe(1);

  frame(['a']);
  expect(lifetime.progress).toEqual({ pending: 1, failing: 0 });
  tiles.advance(99);
  frame(['a']);
  expect(tiles.loads.length).toBe(1);
  tiles.advance(1);
  frame(['a']);
  expect(tiles.loads.length).toBe(2);
  // The wake-up comes 20 ms after the retry is due.
  tiles.advance(19);
  expect(changes()).toBe(1);
  tiles.advance(1);
  expect(changes()).toBe(2);

  for (let failures = 2; failures <= REPEATED_FAILURES; failures++) {
    tiles.fail(tiles.last('/a')!);
    await flush();
    tiles.advance(300);
    frame(['a']);
  }
  expect(lifetime.progress).toEqual({ pending: 1, failing: 1 });
});

test('retryNow forgets the backoff and asks for a frame', async () => {
  const { tiles, frame, lifetime, changes } = setup();
  for (let i = 0; i < REPEATED_FAILURES; i++) {
    frame(['a']);
    tiles.fail(tiles.last('/a')!);
    await flush();
    tiles.advance(1_000);
  }
  frame(['a']);
  tiles.fail(tiles.last('/a')!);
  await flush();
  const loads = tiles.loads.length;
  frame(['a']);
  expect(lifetime.progress.failing).toBe(1);
  expect(tiles.loads.length).toBe(loads);

  const before = changes();
  lifetime.retryNow();
  expect(changes()).toBe(before + 1);
  frame(['a']);
  expect(tiles.loads.length).toBe(loads + 1);
  expect(lifetime.progress).toEqual({ pending: 1, failing: 0 });
});

test('eviction frees the stalest tiles first and never a pinned one', async () => {
  const { tiles, frame, land, lifetime, tile } = setup({ keepLoaded: 2 });
  const hidden = { shows: () => false };
  tile('base', true);
  frame(['base', 'a'], hidden);
  const base = await land('base');
  const a = await land('a');
  frame(['b'], hidden);
  const b = await land('b');
  frame(['c'], hidden);
  const c = await land('c');
  // Two may stay decoded. a goes first, then b. base is the stalest of all, but pinned.
  frame([], hidden);
  expect(lifetime.get('a')).toBeUndefined();
  expect(lifetime.get('b')).toBeUndefined();
  expect(lifetime.get('base')).toBeDefined();
  expect(lifetime.get('c')).toBeDefined();
  expect([base.closed, a.closed, b.closed, c.closed]).toEqual([false, true, true, false]);
});

test('eviction never takes a tile drawn this frame, even one the layer did not ask for', async () => {
  // A finer tile still covering the view after a zoom out is drawn but no longer wanted.
  const layer = setup({ keepLoaded: 2 });
  layer.frame(['fine']);
  await layer.land('fine');
  layer.frame(['fine']);
  const onlyFine = { shows: (tile: Tile) => tile.key === 'fine' };
  // Three wanted tiles arrive but do not show yet, which puts four past the limit of two.
  layer.frame(['a', 'b', 'c'], onlyFine);
  for (const key of ['a', 'b', 'c']) await layer.land(key);
  layer.frame(['a', 'b', 'c'], onlyFine);
  expect(layer.lifetime.get('fine')?.mesh?.visible).toBe(true);
});

test('eviction also bounds tiles that never arrived', () => {
  const { frame, lifetime } = setup({ keepLoaded: 1, keepKnown: 4 });
  for (let i = 0; i < 10; i++) frame([`t${i}`]);
  expect([...lifetime.values()].map((tile) => tile.key)).toEqual(['t6', 't7', 't8', 't9']);
});

test('every bitmap is closed, whichever way its tile leaves', async () => {
  const { tiles, frame, land, lifetime, tile } = setup();
  frame(['uploaded', 'waiting', 'drawn-unclosed', 'late']);

  // Uploaded: closed by the upload, as three.js does.
  const uploaded = await land('uploaded');
  frame(['uploaded', 'waiting', 'drawn-unclosed', 'late'], { shows: (t) => t.key === 'uploaded' });
  expect(tile('uploaded').mesh).not.toBeNull();
  expect(uploaded.closed).toBe(true);

  // Released before upload.
  const waiting = await land('waiting');

  // Released after an upload that did not close it.
  const drawn = await land('drawn-unclosed');
  const info = { ...frameInfo(tiles, 99), upload: () => true };
  lifetime.begin(info);
  lifetime.want(tile('late'), 0, true);
  lifetime.draw((t) => t.key === 'drawn-unclosed');
  expect(tile('drawn-unclosed').mesh).not.toBeNull();
  expect(drawn.closed).toBe(false);

  lifetime.dispose();
  expect(waiting.closed).toBe(true);
  expect(drawn.closed).toBe(true);

  // Landing after dispose.
  const late = tiles.succeed(tiles.last('/late')!);
  await flush();
  expect(late.closed).toBe(true);
  expect(tiles.bitmaps.every((bitmap) => bitmap.closed)).toBe(true);
});

test('a shared budget lets the stalest tiles go first, whichever lifetime holds them', async () => {
  const tiles = new MemoryTiles();
  const budget = new TileBudget(4);
  const lifetime = () =>
    new TileLifetime<Tile>(
      {
        group: new Group(),
        concurrency: 8,
        fadeMs: FADE_MS,
        retryMs: [100],
        // Each would keep 100 on its own. The budget's limit holds instead.
        keepLoaded: 100,
        keepKnown: 4,
        budget,
        onChange: () => {},
        buildMesh: () => new Mesh(new BufferGeometry(), new ShaderMaterial({ uniforms: { opacity: { value: 0 } } })),
      },
      tiles,
    );
  const a = lifetime();
  const b = lifetime();
  let frame = 0;
  /** One frame across both lifetimes, as the engine runs it: each wants and draws its keys, then the budget evicts. */
  const run = (wantA: string[], wantB: string[]) => {
    const info = frameInfo(tiles, ++frame);
    for (const [lifetime, keys] of [[a, wantA], [b, wantB]] as const) {
      lifetime.begin(info);
      for (const key of keys) {
        const tile = lifetime.get(key) ?? lifetime.add(new Tile(key, `/${key}`, false));
        tile.lastUsed = info.frame;
        lifetime.want(tile, 0, true);
      }
      lifetime.draw((tile) => tile.lastUsed === info.frame);
    }
    budget.evict(info.frame);
  };
  const landAll = async () => {
    for (const load of tiles.inFlight()) tiles.succeed(load);
    await flush();
  };

  run(['a1', 'a2'], []);
  await landAll();
  run(['a1', 'a2'], []);
  run(['a3'], []);
  await landAll();
  run(['a3'], []);
  expect(budget.loaded).toBe(3);

  // b draws two, which with a's three is past the limit of four.
  run([], ['b1', 'b2']);
  await landAll();
  run([], ['b1', 'b2']);
  expect(budget.loaded).toBe(4);
  // a1 and a2 were used longest ago, so one of them went, not a3 and never what b draws.
  expect([a.get('a1'), a.get('a2')].filter(Boolean)).toHaveLength(1);
  expect(a.get('a3')?.texture).not.toBeNull();
  expect(b.get('b1')?.mesh?.visible).toBe(true);
  expect(b.get('b2')?.mesh?.visible).toBe(true);

  // What a frame draws is never evicted: past the limit, the budget grows to twice it.
  run([], ['b1', 'b2', 'b3', 'b4', 'b5']);
  await landAll();
  run([], ['b1', 'b2', 'b3', 'b4', 'b5']);
  for (const key of ['b1', 'b2', 'b3', 'b4', 'b5']) expect(b.get(key)?.mesh?.visible).toBe(true);
  expect(budget.loaded).toBeLessThanOrEqual(10);

  // A disposed lifetime leaves the budget.
  a.dispose();
  b.dispose();
  expect(budget.loaded).toBe(0);
});

test('lowering a shared budget’s limit trims to it at the next eviction', async () => {
  const tiles = new MemoryTiles();
  const budget = new TileBudget(6);
  const group = new Group();
  const lifetime = new TileLifetime<Tile>(
    {
      group,
      concurrency: 8,
      fadeMs: FADE_MS,
      retryMs: [100],
      keepLoaded: 100,
      keepKnown: 4,
      budget,
      onChange: () => {},
      buildMesh: () => new Mesh(new BufferGeometry(), new ShaderMaterial({ uniforms: { opacity: { value: 0 } } })),
    },
    tiles,
  );
  let frame = 0;
  const run = (keys: string[]) => {
    const info = frameInfo(tiles, ++frame);
    lifetime.begin(info);
    for (const key of keys) {
      const tile = lifetime.get(key) ?? lifetime.add(new Tile(key, `/${key}`, false));
      tile.lastUsed = info.frame;
      lifetime.want(tile, 0, true);
    }
    lifetime.draw((tile) => tile.lastUsed === info.frame);
    budget.evict(info.frame);
  };
  for (const key of ['a', 'b', 'c', 'd', 'e', 'f']) {
    run([key]);
    tiles.succeed(tiles.last(`/${key}`)!);
    await flush();
    run([key]);
  }
  expect(budget.loaded).toBe(6);
  budget.keepLoaded = 2;
  run(['f']);
  expect(budget.loaded).toBe(2);
  // The stalest went, and never what the frame draws.
  expect(lifetime.get('f')?.mesh?.visible).toBe(true);
  expect(lifetime.get('e')?.texture).not.toBeNull();
  expect(lifetime.get('a')).toBeUndefined();
  lifetime.dispose();
});

test('after a lost context, uploaded tiles are released and asked for again, and waiting ones keep their pixels', async () => {
  const { tiles, lifetime, group, tile, frame, land, changes } = setup();
  const pinned = tile('pinned', true);
  frame(['pinned', 'drawn', 'waiting']);
  const firstPinned = await land('pinned');
  const firstDrawn = await land('drawn');
  const waiting = await land('waiting');
  // Two upload; the third waits, decoded, because the frame does not draw it.
  frame(['pinned', 'drawn', 'waiting'], { shows: (tile) => tile.key !== 'waiting' });
  expect(pinned.mesh).not.toBeNull();
  expect(group.children).toHaveLength(2);
  const before = changes();

  lifetime.forgetUploads();
  expect(changes()).toBe(before + 1);
  expect(group.children).toHaveLength(0);
  expect(pinned.mesh).toBeNull();
  expect(pinned.texture).toBeNull();
  expect(lifetime.get('drawn')!.texture).toBeNull();
  expect(firstPinned.closed && firstDrawn.closed).toBe(true);
  // The waiting tile still holds its decoded bitmap, ready to upload into the new context.
  expect(lifetime.get('waiting')!.texture).not.toBeNull();
  expect(waiting.closed).toBe(false);

  const loads = tiles.loads.length;
  frame(['pinned', 'drawn', 'waiting']);
  expect(tiles.loads.slice(loads).map((load) => load.url)).toEqual(['/pinned', '/drawn']);
  await land('pinned');
  await land('drawn');
  frame(['pinned', 'drawn', 'waiting']);
  expect(group.children).toHaveLength(3);
  lifetime.dispose();
});
