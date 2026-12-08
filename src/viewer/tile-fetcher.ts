export interface TileRequest {
  key: string;
  url: string;
  /** Lower loads sooner. */
  priority: number;
}

interface Entry extends TileRequest {
  controller: AbortController | null;
}

export interface TileFetcherOptions {
  concurrency: number;
  onLoad: (key: string, bitmap: ImageBitmap) => void;
  onError: (key: string, error: unknown) => void;
}

/**
 * Downloads and decodes tiles for one layer.
 *
 * The layer declares the full set of tiles it still needs every time the view
 * changes. Anything no longer in that set is dropped: queued requests are
 * forgotten and in-flight ones aborted, so a fast pan or zoom never leaves the
 * connection busy with tiles that have already scrolled away.
 *
 * Decoding happens off the main thread through createImageBitmap.
 */
export class TileFetcher {
  private readonly queued = new Map<string, Entry>();
  private readonly active = new Map<string, Entry>();

  constructor(private readonly options: TileFetcherOptions) {}

  get pending(): number {
    return this.queued.size + this.active.size;
  }

  want(requests: Iterable<TileRequest>): void {
    const wanted = new Map<string, TileRequest>();
    for (const request of requests) wanted.set(request.key, request);

    for (const [key, entry] of this.active) {
      if (!wanted.has(key)) {
        entry.controller?.abort();
        this.active.delete(key);
      }
    }
    this.queued.clear();
    for (const [key, request] of wanted) {
      if (!this.active.has(key)) this.queued.set(key, { ...request, controller: null });
    }
    this.pump();
  }

  dispose(): void {
    for (const entry of this.active.values()) entry.controller?.abort();
    this.active.clear();
    this.queued.clear();
  }

  private pump(): void {
    while (this.active.size < this.options.concurrency && this.queued.size > 0) {
      let next: Entry | null = null;
      for (const entry of this.queued.values()) {
        if (!next || entry.priority < next.priority) next = entry;
      }
      if (!next) return;
      this.queued.delete(next.key);
      this.start(next);
    }
  }

  private start(entry: Entry): void {
    const controller = new AbortController();
    entry.controller = controller;
    this.active.set(entry.key, entry);

    const finish = (deliver: () => void) => {
      // A newer want() may have aborted this request and started another for the same key.
      if (this.active.get(entry.key) !== entry) return;
      this.active.delete(entry.key);
      deliver();
      this.pump();
    };

    fetch(entry.url, { signal: controller.signal })
      .then((response) => {
        if (!response.ok) throw new Error(`HTTP ${response.status} for ${entry.url}`);
        return response.blob();
      })
      .then((blob) => createImageBitmap(blob, { premultiplyAlpha: 'none', colorSpaceConversion: 'none' }))
      .then(
        (bitmap) => {
          if (this.active.get(entry.key) !== entry) {
            bitmap.close();
            return;
          }
          finish(() => this.options.onLoad(entry.key, bitmap));
        },
        (error: unknown) => {
          if (controller.signal.aborted) return;
          finish(() => this.options.onError(entry.key, error));
        },
      );
  }
}
