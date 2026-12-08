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
    this.measure();
  }

  /** Draw a frame soon. Safe to call any number of times per frame. */
  readonly invalidate = (): void => {
    if (!this.request) this.request = requestAnimationFrame(this.render);
  };

  dispose(): void {
    cancelAnimationFrame(this.request);
    this.request = 0;
    this.observer.disconnect();
    this.densityQuery?.removeEventListener('change', this.measure);
    this.scene.remove(this.root);
    this.gl.dispose();
  }

  private readonly render = (): void => {
    this.request = 0;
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
    this.gl.setPixelRatio(dpr);
    // The stylesheet sizes the canvas. Only the drawing buffer follows.
    this.gl.setSize(width, height, false);
    this.hooks.resize(width, height);
    this.invalidate();
  };
}
