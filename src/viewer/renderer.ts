import {
  Mesh,
  NormalBlending,
  OrthographicCamera,
  PlaneGeometry,
  Scene,
  ShaderMaterial,
  SRGBColorSpace,
  WebGLRenderer,
  WebGLRenderTarget,
  type Camera,
  type Object3D,
  type Texture,
} from 'three';
import type { LayerId } from '../../shared/layers';
import type { RenderPlan } from './render-plan';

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
  /**
   * The passes that draw this frame, for a drawing buffer this many device
   * pixels wide (see renderPlan). Asked after `frame`, so a blink cut made
   * there shows in the same frame.
   */
  plan(width: number): RenderPlan;
}

// The fade buffer is laid over the canvas as it is: its own colors at the plan's
// opacity, whatever alpha its tiles left in it, since its backdrop covers it.
const FADE_VERTEX = /* glsl */ `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = vec4(position.xy, 0.0, 1.0);
}`;

const FADE_FRAGMENT = /* glsl */ `
uniform sampler2D map;
uniform float opacity;
varying vec2 vUv;
void main() {
  gl_FragColor = vec4(texture2D(map, vUv).rgb, opacity);
  #include <colorspace_fragment>
}`;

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
 * A frame draws the scene once per pass of its plan, through the one camera:
 * once in the plain view, once per side while comparing. Each pass shows only
 * its own layers' groups and puts the others back afterwards, and a pass
 * that covers some columns is held to them by the scissor test. A fade draws
 * its top side into an offscreen target first and lays it over the canvas at
 * the plan's opacity. That target stores sRGB, as the canvas does, so the dark
 * sky keeps its gradations, and it is freed again once no frame needs it.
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
  /** The fade's offscreen image of its top side. Made when a plan first needs it. */
  private fadeBuffer: WebGLRenderTarget | null = null;
  private readonly fadeScene = new Scene();
  private readonly fadeCamera = new OrthographicCamera();
  private readonly fadeMaterial = new ShaderMaterial({
    vertexShader: FADE_VERTEX,
    fragmentShader: FADE_FRAGMENT,
    uniforms: { map: { value: null }, opacity: { value: 1 } },
    transparent: true,
    blending: NormalBlending,
    depthTest: false,
    depthWrite: false,
  });

  /**
   * `layers` holds each layer's group under `root`, which a pass shows or
   * hides for its own draw (SkyEngine.layerGroups).
   */
  constructor(
    private readonly canvas: HTMLCanvasElement,
    private readonly camera: Camera,
    private readonly root: Object3D,
    private readonly layers: ReadonlyMap<LayerId, Object3D>,
    private readonly hooks: RendererHooks,
  ) {
    // No antialiasing: every tile is a textured quad drawn edge to edge, and
    // the extra samples would only cost fill rate.
    this.gl = new WebGLRenderer({ canvas, antialias: false, alpha: false, powerPreference: 'high-performance' });
    this.gl.setClearColor(0x000000, 1);
    // Nothing in the scene moves on its own. The layers set every matrix themselves.
    this.scene.matrixAutoUpdate = false;
    this.scene.add(root);
    const quad = new Mesh(new PlaneGeometry(2, 2), this.fadeMaterial);
    quad.frustumCulled = false;
    this.fadeScene.add(quad);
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
    this.releaseFadeBuffer();
    this.fadeMaterial.dispose();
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
    this.draw(this.hooks.plan(this.canvas.width));
    if (again) this.invalidate();
  };

  /** Draw every pass of the plan, then lay the fade buffer over the canvas if a pass drew into it. */
  private draw(plan: RenderPlan): void {
    const { gl, layers } = this;
    const shown = new Map([...layers].map(([id, group]) => [id, group.visible]));
    let fadeBuffer: WebGLRenderTarget | null = null;
    for (const pass of plan.passes) {
      for (const [id, group] of layers) group.visible = pass.layers.includes(id);
      if (pass.toFadeBuffer) fadeBuffer = this.fadeBufferTarget();
      gl.setRenderTarget(pass.toFadeBuffer ? fadeBuffer : null);
      if (pass.columns) {
        // The scissor is in CSS pixels on the canvas, which three.js scales by
        // the pixel ratio, and in the target's own pixels on a target.
        const scale = pass.toFadeBuffer ? 1 : gl.getPixelRatio();
        gl.setScissor(pass.columns.x / scale, 0, pass.columns.width / scale, this.canvas.height / scale);
        gl.setScissorTest(true);
      } else {
        gl.setScissorTest(false);
      }
      gl.render(this.scene, this.camera);
    }
    gl.setScissorTest(false);
    gl.setRenderTarget(null);
    for (const [id, group] of layers) group.visible = shown.get(id)!;

    if (!fadeBuffer) {
      this.releaseFadeBuffer();
      return;
    }
    this.fadeMaterial.uniforms.map!.value = fadeBuffer.texture;
    this.fadeMaterial.uniforms.opacity!.value = plan.fadeOpacity;
    gl.autoClear = false;
    gl.render(this.fadeScene, this.fadeCamera);
    gl.autoClear = true;
  }

  /** The fade buffer target, at the drawing buffer's size. */
  private fadeBufferTarget(): WebGLRenderTarget {
    const { width, height } = this.canvas;
    if (!this.fadeBuffer) {
      this.fadeBuffer = new WebGLRenderTarget(width, height, { colorSpace: SRGBColorSpace, depthBuffer: false });
    } else if (this.fadeBuffer.width !== width || this.fadeBuffer.height !== height) {
      this.fadeBuffer.setSize(width, height);
    }
    return this.fadeBuffer;
  }

  private releaseFadeBuffer(): void {
    this.fadeBuffer?.dispose();
    this.fadeBuffer = null;
    this.fadeMaterial.uniforms.map!.value = null;
  }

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
