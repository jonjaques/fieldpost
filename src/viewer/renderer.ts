import { Scene, WebGLRenderer, type Camera, type Object3D, type Texture } from 'three';

export interface RendererHooks {
  /** The canvas changed size, in CSS pixels. */
  resize(width: number, height: number): void;
  /**
   * Bring the scene up to date before it is drawn. `upload` sends a texture
   * to the GPU now and returns false once this frame's budget is spent.
   * Returns true when another frame is needed.
   */
  frame(now: number, dpr: number, upload: (texture: Texture) => boolean): boolean;
  /**
   * The WebGL context was lost and is back, with none of the textures it
   * held. Load them again. Frames resume afterwards.
   */
  restored(): void;
}

/**
 * Texture uploads allowed per frame. A tile is 512 px square with mipmaps,
 * and a pan over cached tiles can land dozens in one frame. Uploading them
 * all at once stalls the GPU process for longer than a frame lasts at 120 Hz.
 */
const UPLOADS_PER_FRAME = 4;
/** Stop uploading once this much of the frame has gone to it, in ms. */
const UPLOAD_BUDGET_MS = 4;

/**
 * The WebGL canvas: renders on demand, follows the canvas's size and the
 * display's pixel density, and meters texture uploads.
 *
 * Frames run only after `invalidate`, and keep running while the frame hook
 * asks for more. A still sky with every tile loaded costs nothing.
 *
 * A browser may take the WebGL context away, as phones do under memory
 * pressure or when the tab sits in the background. three.js keeps the context
 * restorable and rebuilds its own state when it comes back. Until then no frame
 * runs, and once it is back the `restored` hook reloads the tiles.
 */
export class SkyRenderer {
  readonly gl: WebGLRenderer;
  private readonly scene = new Scene();
  private request = 0;
  private width = 0;
  private height = 0;
  private dpr = 0;
  private readonly observer: ResizeObserver;
  private densityQuery: MediaQueryList | null = null;
  private uploads = 0;
  private uploadStart = 0;
  private lost = false;
  private readonly abort = new AbortController();

  constructor(
    private readonly canvas: HTMLCanvasElement,
    private readonly camera: Camera,
    private readonly root: Object3D,
    private readonly hooks: RendererHooks,
  ) {
    // No antialiasing: every tile is a textured quad drawn edge to edge, and
    // the extra samples would only cost fill rate.
    this.gl = new WebGLRenderer({ canvas, antialias: false, alpha: false, powerPreference: 'high-performance' });
    this.gl.setClearColor(0x000000, 1);
    // Nothing in the scene moves on its own. The layers set every matrix themselves.
    this.scene.matrixAutoUpdate = false;
    this.scene.add(root);
    this.observer = new ResizeObserver(this.measure);
    this.observer.observe(canvas);
    // three.js listens first: it calls preventDefault on loss, which is what
    // lets the context come back, and rebuilds its state before this runs.
    const options = { signal: this.abort.signal };
    canvas.addEventListener('webglcontextlost', this.onContextLost, options);
    canvas.addEventListener('webglcontextrestored', this.onContextRestored, options);
    this.measure();
  }

  /** Draw a frame soon. Safe to call any number of times per frame. */
  readonly invalidate = (): void => {
    if (!this.request) this.request = requestAnimationFrame(this.render);
  };

  dispose(): void {
    cancelAnimationFrame(this.request);
    this.request = 0;
    this.abort.abort();
    this.observer.disconnect();
    this.densityQuery?.removeEventListener('change', this.measure);
    this.scene.remove(this.root);
    this.gl.dispose();
  }

  private readonly onContextLost = (): void => {
    this.lost = true;
    cancelAnimationFrame(this.request);
    this.request = 0;
  };

  private readonly onContextRestored = (): void => {
    this.lost = false;
    this.hooks.restored();
    this.invalidate();
  };

  private readonly render = (): void => {
    this.request = 0;
    // A frame now would upload textures into a context that is gone, and
    // close their bitmaps, so they could not be uploaded again on its return.
    if (this.lost) return;
    this.uploads = 0;
    this.uploadStart = performance.now();
    const again = this.hooks.frame(this.uploadStart, this.dpr, this.upload);
    this.gl.render(this.scene, this.camera);
    if (again) this.invalidate();
  };

  private readonly upload = (texture: Texture): boolean => {
    if (this.uploads >= UPLOADS_PER_FRAME) return false;
    // The first upload always goes ahead, so a slow one cannot stall loading altogether.
    if (this.uploads > 0 && performance.now() - this.uploadStart > UPLOAD_BUDGET_MS) return false;
    this.uploads++;
    this.gl.initTexture(texture);
    return true;
  };

  /**
   * Match the drawing buffer to the canvas's CSS size at the display's pixel
   * density, capped at 2: past that the extra pixels cost fill rate and show
   * no more of the sky.
   */
  private readonly measure = (): void => {
    const { width, height } = this.canvas.getBoundingClientRect();
    const density = window.devicePixelRatio || 1;
    const dpr = Math.min(2, Math.max(1, density));
    if (!this.densityQuery?.matches) {
      // A change of density alone, as when the window moves to another display, fires no
      // resize. Listen for the display's exact density, uncapped, so every change is heard.
      this.densityQuery?.removeEventListener('change', this.measure);
      this.densityQuery = window.matchMedia(`(resolution: ${density}dppx)`);
      this.densityQuery.addEventListener('change', this.measure);
    }
    if (width === this.width && height === this.height && dpr === this.dpr) return;
    this.width = width;
    this.height = height;
    this.dpr = dpr;
    // The stylesheet sizes the canvas. Only the drawing buffer follows.
    this.gl.setDrawingBufferSize(width, height, dpr);
    this.hooks.resize(width, height);
    this.invalidate();
  };
}
