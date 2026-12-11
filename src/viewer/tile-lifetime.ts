import {
  ClampToEdgeWrapping,
  LinearFilter,
  LinearMipmapLinearFilter,
  SRGBColorSpace,
  Texture,
  type BufferGeometry,
  type Group,
  type Mesh,
  type ShaderMaterial,
} from 'three';
import { REPEATED_FAILURES, type TileProgress } from './tile-status';

export interface FrameInfo {
  frame: number;
  now: number;
  /** Device pixels per CSS pixel. */
  dpr: number;
  /**
   * Send a texture to the GPU now. Returns false, and does nothing, once
   * this frame's upload budget is spent: try again next frame.
   */
  upload: (texture: Texture) => boolean;
}

/**
 * Everything outside the page that a tile's lifetime depends on: the network,
 * the image decoder and the clock. Tests swap in an in-memory one.
 */
export interface TileEnvironment {
  /** Download and decode one tile. Rejects when it fails or `signal` aborts it. */
  load(url: string, signal: AbortSignal): Promise<ImageBitmap>;
  /** The RGBA bytes of a decoded tile, or null when they cannot be read. */
  pixels(bitmap: ImageBitmap): Uint8ClampedArray | null;
  /** Milliseconds on the same clock as FrameInfo.now. */
  now(): number;
  /** Call `callback` once, `ms` from now. */
  later(ms: number, callback: () => void): void;
}

/** Tiles from the network, decoded off the main thread through createImageBitmap. */
export const browserTiles: TileEnvironment = {
  load: (url, signal) =>
    fetch(url, { signal })
      .then((response) => {
        if (!response.ok) throw new Error(`HTTP ${response.status} for ${url}`);
        return response.blob();
      })
      .then((blob) => createImageBitmap(blob, { premultiplyAlpha: 'none', colorSpaceConversion: 'none' })),
  pixels: (bitmap) => {
    const canvas = document.createElement('canvas');
    canvas.width = bitmap.width;
    canvas.height = bitmap.height;
    const context = canvas.getContext('2d', { willReadFrequently: true });
    if (!context) return null;
    context.drawImage(bitmap, 0, 0);
    return context.getImageData(0, 0, bitmap.width, bitmap.height).data;
  },
  now: () => performance.now(),
  later: (ms, callback) => void setTimeout(callback, ms),
};

/** What a tile is drawn with. Its material must have an `opacity` uniform for the fade. */
export type TileMesh = Mesh<BufferGeometry, ShaderMaterial>;

/**
 * One tile of a layer. Layers extend it with whatever places their tile.
 *
 * A layer sets `lastUsed` as it walks the view, and may read `mesh`. The other
 * fields belong to the TileLifetime: read them through it, write none.
 */
export class Tile {
  /** Frame that last wanted or kept this tile. Stalest is evicted first. */
  lastUsed = 0;
  /** Set once the tile is uploaded. It is then drawn whenever it shows. */
  mesh: TileMesh | null = null;
  /** Decoded, and kept after upload so it can be freed. Set from arrival. */
  texture: Texture | null = null;
  /** When the tile arrived, by the environment's clock. The fade runs from here. */
  readyAt = 0;
  /** Failed requests in a row. */
  attempts = 0;
  /** No request goes out before this time. */
  retryAt = 0;
  /** This frame's request priority. Lower loads sooner. */
  priority = 0;
  /** The lifetime's round in which the tile was last asked for. */
  wantedIn = -1;

  constructor(
    readonly key: string,
    readonly url: string,
    /** Never evicted: the coarsest tiles, which keep the layer from going empty. */
    readonly pinned: boolean,
  ) {}
}

export interface TileLifetimeOptions<T extends Tile> {
  /** Meshes are added here once uploaded, and removed on release. */
  group: Group;
  /** Requests in flight at once. */
  concurrency: number;
  /** How long a tile takes to fade in from arrival. */
  fadeMs: number;
  /** The wait after each failure in a row. Past the end of the list the last entry repeats. */
  retryMs: readonly number[];
  /**
   * Fewest tiles kept loaded, however few are drawn. Twice the drawn count
   * when that is more. With a `budget`, the budget's limit holds instead, and
   * this only sizes the map (see keepKnown).
   */
  keepLoaded: number;
  /** How many times the loaded limit the map may grow to, counting tiles that never arrived. */
  keepKnown: number;
  /** A limit on loaded tiles shared with other lifetimes, in place of this one's own. */
  budget?: TileBudget;
  /** A geometry every mesh shares, which release must not dispose. */
  sharedGeometry?: BufferGeometry;
  /** Something changed between frames and a frame should be drawn. */
  onChange: () => void;
  /** Called with a tile's decoded bitmap on arrival, before its texture is made. */
  arrive?: (tile: T, bitmap: ImageBitmap) => void;
  /** Build the mesh for a tile whose texture has just been uploaded. */
  buildMesh: (tile: T, texture: Texture) => TileMesh;
}

interface Request {
  key: string;
  controller: AbortController;
}

/** What a TileBudget needs from each lifetime that shares it. */
interface BudgetMember {
  /** Tiles holding decoded pixels, uploaded or not. */
  loaded(): number;
  /** Tiles the last frame drew. */
  drawn(): number;
  /** Loaded tiles the frame did not use and that are not pinned: what may go. */
  stale(frame: number): Tile[];
  /** Free a tile's texture and forget it. */
  release(tile: Tile): void;
}

/**
 * A limit on decoded tiles shared by several lifetimes, so that the textures
 * held across all of them stay bounded however many there are.
 *
 * Without one, each lifetime keeps its own keepLoaded tiles. That is fine for
 * one layer, but every observation is a layer of its own, so the total grew
 * with each image visited and with each image overlapping another. A budget
 * holds the sum at keepLoaded, or at twice what the frame drew when that is
 * more, and lets the least recently used tiles go first wherever they are.
 *
 * Lifetimes join by naming it in their options. Call `evict` once a frame,
 * after every member has drawn.
 */
export class TileBudget {
  private readonly members = new Set<BudgetMember>();

  /**
   * Fewest decoded tiles kept across every member, however few are drawn.
   * May be changed at any time. The next `evict` trims to it.
   */
  constructor(public keepLoaded: number) {}

  /** For TileLifetime. Returns the function that leaves again. */
  join(member: BudgetMember): () => void {
    this.members.add(member);
    return () => this.members.delete(member);
  }

  /** Decoded tiles held across every member right now. */
  get loaded(): number {
    let loaded = 0;
    for (const member of this.members) loaded += member.loaded();
    return loaded;
  }

  /** Release the stalest tiles, across every member, until the sum is within the limit. */
  evict(frame: number): void {
    let drawn = 0;
    for (const member of this.members) drawn += member.drawn();
    const limit = Math.max(this.keepLoaded, drawn * 2);
    let loaded = this.loaded;
    if (loaded <= limit) return;
    const stale: { tile: Tile; member: BudgetMember }[] = [];
    for (const member of this.members) for (const tile of member.stale(frame)) stale.push({ tile, member });
    stale.sort((a, b) => a.tile.lastUsed - b.tile.lastUsed);
    for (const { tile, member } of stale) {
      if (loaded <= limit) break;
      member.release(tile);
      loaded--;
    }
  }
}

/**
 * Everything that happens to a layer's tiles after the layer decides it
 * wants them: requests with priorities and aborts, decoding, the wait for
 * upload budget, the fade from arrival, retries with backoff, the missing and
 * failing counts, eviction and release.
 *
 * Each frame the layer calls `begin`, then `want` for every tile the view
 * needs, in priority order of its own choosing, then `draw` with what shows.
 * Tiles no longer wanted are dropped from the queue or aborted in flight.
 *
 * Every decoded bitmap is closed by the lifetime: on upload, on release, when
 * it lands for a tile that already has one or no longer exists, and when it
 * lands after the layer is disposed.
 */
export class TileLifetime<T extends Tile> {
  private readonly tiles = new Map<string, T>();
  /** Tiles that have arrived but not yet been uploaded, oldest first. */
  private readonly arrivals = new Set<T>();
  private readonly queued = new Set<T>();
  private readonly active = new Map<string, Request>();
  /** What the last frame was still waiting for. See `progress`. */
  private readonly missing: TileProgress = { pending: 0, failing: 0 };
  private info: FrameInfo | null = null;
  private round = 0;
  private disposed = false;
  /** Tiles the last frame drew. */
  private drawn = 0;
  private readonly leaveBudget: (() => void) | undefined;

  constructor(
    private readonly options: TileLifetimeOptions<T>,
    private readonly environment: TileEnvironment,
  ) {
    this.leaveBudget = options.budget?.join({
      loaded: () => this.loadedCount(),
      drawn: () => this.drawn,
      stale: (frame) => [...this.tiles.values()].filter((tile) => this.isStale(tile, frame) && tile.texture !== null),
      release: (tile) => this.forget(tile as T),
    });
  }

  /** Tiles the view still lacks, as of the last frame. */
  get progress(): Readonly<TileProgress> {
    return this.missing;
  }

  get(key: string): T | undefined {
    return this.tiles.get(key);
  }

  /** Start keeping track of a tile. Its key must be new. */
  add(tile: T): T {
    this.tiles.set(tile.key, tile);
    return tile;
  }

  /** Every tile known, loaded or not. */
  values(): IterableIterator<T> {
    return this.tiles.values();
  }

  /** True when the tile is drawn and has finished fading in. */
  faded(tile: T, now: number): boolean {
    return tile.mesh !== null && now - tile.readyAt >= this.options.fadeMs;
  }

  /** Forget the backoff and ask for every failed tile again, as when the network comes back. */
  retryNow(): void {
    for (const tile of this.tiles.values()) {
      tile.attempts = 0;
      tile.retryAt = 0;
    }
    this.options.onChange();
  }

  /**
   * The GPU has lost every texture, as it does when the WebGL context is
   * lost and restored. Release every uploaded tile, pinned ones included, so
   * the next frames ask for them again. Each one's bitmap was closed on upload,
   * so three.js has nothing left to upload it again from. A decoded tile still
   * waiting to upload keeps its pixels and uploads into the new context.
   */
  forgetUploads(): void {
    for (const tile of this.tiles.values()) if (tile.mesh) this.release(tile);
    this.options.onChange();
  }

  /** Start a frame. The counts restart and the wanted set empties. */
  begin(info: FrameInfo): void {
    this.info = info;
    this.round++;
    this.missing.pending = 0;
    this.missing.failing = 0;
    this.queued.clear();
  }

  /**
   * The view wants this tile. If it has not arrived, it is requested unless
   * its backoff is still running, and counted as missing if `onScreen`.
   */
  want(tile: T, priority: number, onScreen: boolean): void {
    // A tile waiting to upload has arrived. It is only waiting to be drawn.
    if (tile.mesh || tile.texture) return;
    if (onScreen) {
      this.missing.pending++;
      if (tile.attempts >= REPEATED_FAILURES) this.missing.failing++;
    }
    if (this.info!.now < tile.retryAt) return;
    tile.priority = priority;
    tile.wantedIn = this.round;
    if (!this.active.has(tile.key)) this.queued.add(tile);
  }

  /**
   * End the frame: send what was wanted, upload what shows, fade it in, and
   * evict the stalest tiles past the limit. Returns true while something is
   * still fading in or waiting for upload budget, so that another frame follows.
   */
  draw(shows: (tile: T) => boolean): boolean {
    const info = this.info!;
    this.send();

    let animating = this.uploadArrivals(info, shows);
    let drawn = 0;
    const { fadeMs } = this.options;
    for (const tile of this.tiles.values()) {
      const mesh = tile.mesh;
      if (!mesh) continue;
      const show = shows(tile);
      mesh.visible = show;
      if (!show) continue;
      // A tile drawn this frame is in use even if the layer did not ask for
      // it, like a finer tile still covering the view after a zoom out, so
      // eviction must not take it.
      tile.lastUsed = info.frame;
      drawn++;
      const opacity = Math.min(1, (info.now - tile.readyAt) / fadeMs);
      mesh.material.uniforms.opacity!.value = opacity;
      if (opacity < 1) animating = true;
    }

    this.drawn = drawn;
    this.evict(info.frame, Math.max(this.options.keepLoaded, drawn * 2));
    return animating;
  }

  dispose(): void {
    this.disposed = true;
    this.leaveBudget?.();
    for (const request of this.active.values()) request.controller.abort();
    this.active.clear();
    this.queued.clear();
    for (const tile of this.tiles.values()) this.release(tile);
    this.tiles.clear();
  }

  /**
   * Abort what is in flight but no longer wanted, so a fast pan or zoom never
   * leaves the connection busy with tiles that have already scrolled away.
   */
  private send(): void {
    for (const [key, request] of this.active) {
      if (this.tiles.get(key)?.wantedIn !== this.round) {
        request.controller.abort();
        this.active.delete(key);
      }
    }
    this.pump();
  }

  private pump(): void {
    while (this.active.size < this.options.concurrency && this.queued.size > 0) {
      let next: T | null = null;
      for (const tile of this.queued) {
        if (!next || tile.priority < next.priority) next = tile;
      }
      this.queued.delete(next!);
      this.start(next!);
    }
  }

  private start(tile: T): void {
    const request: Request = { key: tile.key, controller: new AbortController() };
    this.active.set(request.key, request);
    const { signal } = request.controller;
    this.environment.load(tile.url, signal).then(
      (bitmap) => {
        // A newer frame may have aborted this request, or the layer been disposed.
        if (this.active.get(request.key) !== request) {
          bitmap.close();
          return;
        }
        this.active.delete(request.key);
        this.arrived(request.key, bitmap);
        this.pump();
      },
      () => {
        if (signal.aborted || this.active.get(request.key) !== request) return;
        this.active.delete(request.key);
        this.failed(request.key);
        this.pump();
      },
    );
  }

  private arrived(key: string, bitmap: ImageBitmap): void {
    const tile = this.tiles.get(key);
    if (this.disposed || !tile || tile.texture) {
      bitmap.close();
      return;
    }
    this.options.arrive?.(tile, bitmap);

    const texture = new Texture(bitmap);
    texture.colorSpace = SRGBColorSpace;
    texture.flipY = false;
    texture.wrapS = texture.wrapT = ClampToEdgeWrapping;
    texture.magFilter = LinearFilter;
    texture.minFilter = LinearMipmapLinearFilter;
    texture.generateMipmaps = true;
    texture.needsUpdate = true;
    texture.onUpdate = () => {
      bitmap.close();
      texture.onUpdate = null;
    };
    tile.texture = texture;
    tile.attempts = 0;
    // The fade runs from arrival, not from upload. A tile uploaded only once
    // it comes into view, long after it arrived, then shows at once instead
    // of fading in from the backdrop.
    tile.readyAt = this.environment.now();
    this.arrivals.add(tile);
    this.options.onChange();
  }

  private failed(key: string): void {
    const tile = this.tiles.get(key);
    if (!tile) return;
    const { retryMs } = this.options;
    const delay = retryMs[Math.min(tile.attempts, retryMs.length - 1)]!;
    tile.attempts++;
    tile.retryAt = this.environment.now() + delay;
    // Draw a frame now so the failure is counted, and wake the loop again
    // when the retry is due so the request goes out again.
    this.options.onChange();
    this.environment.later(delay + 20, () => !this.disposed && this.options.onChange());
  }

  /**
   * Upload the arrived tiles that this frame draws, as far as its budget
   * goes, and give each its mesh. Returns true while some still wait for
   * budget, so that another frame follows.
   *
   * The rest stay here, decoded: hidden under finer tiles, too fine for the
   * view, or off screen after a fast zoom. Each is uploaded once it would be
   * drawn, or freed on eviction. This is when three.js uploaded a texture
   * before the queue, too: the first time its mesh was drawn. Uploading by
   * whether a tile is requested instead holds back what should show (only
   * every second level is requested, so a tile that lands just after the
   * target level moves by one is not) and spends the budget on what will not.
   */
  private uploadArrivals(info: FrameInfo, shows: (tile: T) => boolean): boolean {
    for (const tile of this.arrivals) {
      if (!shows(tile)) continue;
      if (!info.upload(tile.texture!)) return true;
      this.arrivals.delete(tile);
      const mesh = this.options.buildMesh(tile, tile.texture!);
      mesh.visible = false;
      tile.mesh = mesh;
      this.options.group.add(mesh);
    }
    return false;
  }

  /** A tile waiting to upload holds its decoded pixels, so it counts as loaded. */
  private loadedCount(): number {
    let loaded = 0;
    for (const tile of this.tiles.values()) if (tile.texture) loaded++;
    return loaded;
  }

  /** Not used by this frame and not pinned, so it may be evicted. */
  private isStale(tile: T, frame: number): boolean {
    return tile.lastUsed < frame && !tile.pinned;
  }

  /**
   * Trim the stalest tiles past the limit. With a budget, loaded tiles are the
   * budget's to trim, so only the map's size is held here.
   */
  private evict(frame: number, limit: number): void {
    const known = limit * this.options.keepKnown;
    const budgeted = this.options.budget !== undefined;
    let loaded = budgeted ? 0 : this.loadedCount();
    if (loaded <= limit && this.tiles.size <= known) return;

    const stale = [...this.tiles.values()]
      .filter((tile) => this.isStale(tile, frame))
      .sort((a, b) => a.lastUsed - b.lastUsed);
    for (const tile of stale) {
      if (loaded <= limit && this.tiles.size <= known) break;
      if (tile.texture && !budgeted) loaded--;
      this.forget(tile);
    }
  }

  /** Release a tile and drop it from the map. */
  private forget(tile: T): void {
    this.release(tile);
    this.tiles.delete(tile.key);
  }

  private release(tile: T): void {
    const texture = tile.texture;
    if (!texture) return;
    // The bitmap is closed on upload. One never uploaded is still open.
    (texture.image as ImageBitmap).close();
    texture.dispose();
    tile.texture = null;
    this.arrivals.delete(tile);
    const mesh = tile.mesh;
    if (!mesh) return;
    this.options.group.remove(mesh);
    if (mesh.geometry !== this.options.sharedGeometry) mesh.geometry.dispose();
    mesh.material.dispose();
    tile.mesh = null;
  }
}
