import type { Texture } from 'three';
import type { FrameInfo, TileEnvironment } from '../src/viewer/tile-lifetime';

/** Stands in for a decoded ImageBitmap and remembers whether it was closed. */
export interface FakeBitmap {
  width: number;
  height: number;
  closed: boolean;
  close(): void;
  /** What `pixels` returns for it. */
  rgba: Uint8ClampedArray | null;
}

/** One tile load the layer started. The test decides when and how it ends. */
export interface Load {
  url: string;
  signal: AbortSignal;
  settled: boolean;
  resolve(bitmap: ImageBitmap): void;
  reject(error: unknown): void;
}

/**
 * The in-memory TileEnvironment: loads wait until the test settles them, and
 * time moves only when the test advances it. An aborted load stays open, as a
 * real one can when decoding has already begun, so tests can land it late.
 */
export class MemoryTiles implements TileEnvironment {
  time = 1_000;
  readonly loads: Load[] = [];
  readonly bitmaps: FakeBitmap[] = [];
  private timers: { at: number; callback: () => void }[] = [];

  load(url: string, signal: AbortSignal): Promise<ImageBitmap> {
    return new Promise((resolve, reject) => {
      this.loads.push({ url, signal, settled: false, resolve, reject });
    });
  }

  pixels(bitmap: ImageBitmap): Uint8ClampedArray | null {
    return (bitmap as unknown as FakeBitmap).rgba;
  }

  now(): number {
    return this.time;
  }

  later(ms: number, callback: () => void): void {
    this.timers.push({ at: this.time + ms, callback });
  }

  /** Move the clock on, firing any timers that come due. */
  advance(ms: number): void {
    this.time += ms;
    const due = this.timers.filter((timer) => timer.at <= this.time).sort((a, b) => a.at - b.at);
    this.timers = this.timers.filter((timer) => timer.at > this.time);
    for (const timer of due) timer.callback();
  }

  /** Loads still waiting that nobody has aborted. */
  inFlight(): Load[] {
    return this.loads.filter((load) => !load.settled && !load.signal.aborted);
  }

  /** The newest load of this URL. */
  last(url: string): Load | undefined {
    return this.loads.findLast((load) => load.url === url);
  }

  succeed(load: Load, width = 512, height = width, rgba: Uint8ClampedArray | null = null): FakeBitmap {
    const bitmap: FakeBitmap = {
      width,
      height,
      closed: false,
      rgba,
      close() {
        this.closed = true;
      },
    };
    this.bitmaps.push(bitmap);
    load.settled = true;
    load.resolve(bitmap as unknown as ImageBitmap);
    return bitmap;
  }

  fail(load: Load): void {
    load.settled = true;
    load.reject(new Error(`HTTP 503 for ${load.url}`));
  }
}

/** Let settled loads reach the layer. */
export function flush(): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, 0));
}

/**
 * A frame's FrameInfo at the environment's current time. Uploads succeed up
 * to `budget` and then refuse. An accepted upload runs the texture's onUpdate,
 * as three.js does once it has sent the pixels.
 */
export function frameInfo(tiles: MemoryTiles, frame: number, budget = Infinity): FrameInfo {
  let left = budget;
  return {
    frame,
    now: tiles.time,
    dpr: 1,
    upload: (texture: Texture) => {
      if (left <= 0) return false;
      left--;
      texture.onUpdate?.(texture);
      return true;
    },
  };
}
