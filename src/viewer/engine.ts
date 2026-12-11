import { Group, PerspectiveCamera, type Texture } from 'three';
import { footprintOf, homeView, nativeScale, observationAt, STACK, stackFor, stackIndex, type Footprint } from '../../shared/footprint';
import {
  ALL_LAYERS,
  DEFAULT_ORDER,
  LAYER_IDS,
  sameOrder,
  type LayerId,
  type LayerOrder,
  type LayerSet,
} from '../../shared/layers';
import { HipsLayer, type HipsSurvey } from './hips-layer';
import { createProjectionUniform } from './projection';
import { PyramidLayer } from './pyramid-layer';
import { browserTiles, TileBudget, type TileEnvironment } from './tile-lifetime';
import { addProgress, type TileProgress } from './tile-status';
import { SkyView } from './view';

/** What the heads-up display needs to know about the current frame. */
export interface FrameSnapshot {
  ra: number;
  dec: number;
  fov: number;
  /** The observation the view is in, if any (see observationAt in shared/footprint.ts). */
  activeImageId: string | null;
  /** Screen pixels per image pixel for the active image. 1 means native resolution. */
  nativeScale: number | null;
}

/**
 * Decoded observation tiles kept across every pyramid together, however few
 * are drawn. Twice what a frame draws when that is more, so nothing on screen
 * is ever evicted.
 *
 * A 512 px tile with mipmaps holds about 1.4 MB of texture, so the
 * observations hold about 270 MB at most, phones included, unless one frame
 * draws more than half that many tiles. Before layers, each of the six
 * pyramids kept its own 160, which grew past 1 GB once a visitor had looked
 * closely at all of them, and up to five pyramids now overlap in Orion.
 */
export const KEEP_LOADED = 192;

/**
 * KEEP_LOADED for a compact engine: a phone while comparing. A comparison
 * keeps two layers loaded over the same sky on the device with the least
 * memory to give. Measured on a 390 by 844 screen at twice the pixel density,
 * a comparison zoomed into Orion or Carina draws 26 to 54 tiles of its two
 * layers, so the limit stays near twice what is drawn and the tiles kept for
 * panning back come to about half what KEEP_LOADED would keep.
 */
export const COMPACT_KEEP_LOADED = 96;

/**
 * The scene and its level-of-detail logic, independent of React.
 *
 * SkyRenderer draws `root` through `camera`, and `update` runs before every
 * frame it draws. Nothing here touches the DOM apart from decoding tiles.
 *
 * Layers: every observation's pyramid sits in its layer's group, under
 * `root`, and draws by the stacking rule (src/viewer/draw-order.ts) in the
 * layer order, `order`, changed with `setOrder`. Which layers are on is
 * `layers`, changed with `setLayers`. A switched-off layer's group is hidden,
 * and its pyramids draw nothing and request no tiles.
 */
export class SkyEngine {
  readonly view = new SkyView();
  readonly camera: PerspectiveCamera;
  readonly root = new Group();
  /**
   * Every observation's pyramid, bottom of the default stack (STACK) first.
   * Each draws at its place in the current layer order, whatever its place here.
   */
  readonly images: readonly PyramidLayer[];
  /**
   * One three.js group per layer, holding that layer's pyramids. setLayers
   * shows and hides them. A renderer pass that draws only some layers, as a
   * side of a comparison would, may hide the others for its own draw, as long
   * as it puts their visibility back before the next frame.
   */
  readonly layerGroups: ReadonlyMap<LayerId, Group>;

  /** Called when new content is ready and a frame should be drawn. */
  onInvalidate: () => void = () => {};

  private hips: HipsLayer;
  private readonly projection = createProjectionUniform();
  private frame = 0;
  private readonly frameListeners = new Set<(view: SkyView) => void>();
  private visible: LayerSet = ALL_LAYERS;
  private stacking: LayerOrder = DEFAULT_ORDER;
  private readonly budget = new TileBudget(KEEP_LOADED);

  /**
   * `environment` loads and decodes every tile: the browser's network unless
   * a test passes its own.
   */
  constructor(
    survey: HipsSurvey,
    tileBaseUrl = '/tiles',
    private readonly environment: TileEnvironment = browserTiles,
  ) {
    this.camera = new PerspectiveCamera(60, 1, 0.01, 10);
    // Only the camera's orientation is used: the tile shaders project the sky
    // themselves, so its projection matrix never needs to follow the viewport.
    this.camera.matrixAutoUpdate = false;

    this.root.name = 'sky';
    this.root.matrixAutoUpdate = false;

    const invalidate = () => this.onInvalidate();
    this.hips = new HipsLayer(survey, this.projection, invalidate, environment);
    this.root.add(this.hips.group);

    const groups = new Map<LayerId, Group>();
    for (const id of LAYER_IDS) {
      const group = new Group();
      group.name = `layer:${id}`;
      group.matrixAutoUpdate = false;
      groups.set(id, group);
      this.root.add(group);
    }
    this.layerGroups = groups;
    this.images = STACK.map(({ image }) => {
      const pyramid = new PyramidLayer(image, tileBaseUrl, this.projection, invalidate, environment, this.budget);
      groups.get(image.layer)!.add(pyramid.group);
      return pyramid;
    });

    this.view.set(homeView(this.view));
  }

  get survey(): HipsSurvey {
    return this.hips.survey;
  }

  /** The layers switched on. All of them until setLayers says otherwise. */
  get layers(): LayerSet {
    return this.visible;
  }

  /**
   * Switch layers on and off. A layer left out of `layers` stops drawing
   * and requesting tiles from the next frame, and the selected observation
   * (snapshot().activeImageId) is chosen among the layers on. Its loaded
   * tiles become the first the shared budget lets go. The engine keeps its
   * own copy of the set.
   */
  setLayers(layers: Iterable<LayerId>): void {
    const next: LayerSet = new Set(layers);
    if (next.size === this.visible.size && [...next].every((id) => this.visible.has(id))) return;
    this.visible = next;
    for (const [id, group] of this.layerGroups) group.visible = next.has(id);
    this.onInvalidate();
  }

  /** The layer order, bottom to top. The default until setOrder says otherwise. */
  get order(): LayerOrder {
    return this.stacking;
  }

  /** Every observation's footprint, bottom to top, in the layer order: what observationAt should search. */
  get stack(): readonly Footprint[] {
    return stackFor(this.stacking);
  }

  /**
   * Stack the layers in another order. From the next frame a higher layer
   * draws over a lower one where they overlap, and the selected observation
   * (snapshot().activeImageId) is chosen by the new stack. No tile reloads.
   */
  setOrder(order: LayerOrder): void {
    if (sameOrder(order, this.stacking)) return;
    this.stacking = [...order];
    for (const pyramid of this.images) pyramid.setStackIndex(stackIndex(footprintOf(pyramid.image), this.stacking));
    this.onInvalidate();
  }

  setSurvey(survey: HipsSurvey): void {
    if (survey.id === this.hips.survey.id) return;
    this.root.remove(this.hips.group);
    this.hips.dispose();
    this.hips = new HipsLayer(survey, this.projection, () => this.onInvalidate(), this.environment);
    // Draw order comes from renderOrder, so where the group sits in the graph does not matter.
    this.root.add(this.hips.group);
    this.onInvalidate();
  }

  resize(width: number, height: number): void {
    this.view.resize(width, height);
    this.onInvalidate();
  }

  /** Subscribe to per-frame view updates, for overlays that track the sky. */
  onFrame(listener: (view: SkyView) => void): () => void {
    this.frameListeners.add(listener);
    return () => this.frameListeners.delete(listener);
  }

  /**
   * Bring every layer up to date with the view. `upload` sends a new tile's
   * texture to the GPU, within a per-frame budget. Returns true while
   * something is still animating or waiting for its upload.
   */
  update(now: number, dpr: number, upload: (texture: Texture) => boolean): boolean {
    this.frame++;
    this.view.applyToCamera(this.camera);
    this.projection.value.fromArray(this.view.projection);
    const info = { frame: this.frame, now, dpr, upload };
    let animating = this.hips.update(this.view, info);
    for (const layer of this.images) {
      if (layer.update(this.view, info, this.visible.has(layer.image.layer))) animating = true;
    }
    this.budget.evict(this.frame);
    for (const listener of this.frameListeners) listener(this.view);
    return animating;
  }

  /**
   * Tiles the view still lacks, as of the last update: across the backdrop
   * and every layer, or only in the observations of `layer`, as blink asks
   * before each cut.
   */
  progress(layer?: LayerId): TileProgress {
    const total: TileProgress = { pending: 0, failing: 0 };
    if (!layer) addProgress(total, this.hips.progress);
    for (const pyramid of this.images) {
      if (!layer || pyramid.image.layer === layer) addProgress(total, pyramid.progress);
    }
    return total;
  }

  /**
   * Hold fewer decoded tiles (COMPACT_KEEP_LOADED rather than KEEP_LOADED),
   * as a phone should while comparing. Tiles past the new limit go at the
   * end of the next update, stalest first, and nothing on screen goes.
   */
  setCompact(compact: boolean): void {
    this.budget.keepLoaded = compact ? COMPACT_KEEP_LOADED : KEEP_LOADED;
    this.onInvalidate();
  }

  /** Decoded observation tiles kept however few are drawn: KEEP_LOADED, or COMPACT_KEEP_LOADED. */
  get keepLoaded(): number {
    return this.budget.keepLoaded;
  }

  /**
   * The WebGL context was lost and has been restored, and the GPU holds none
   * of the tiles it had. Every layer loads what the view needs again.
   */
  contextRestored(): void {
    this.hips.contextRestored();
    for (const layer of this.images) layer.contextRestored();
    this.onInvalidate();
  }

  /** Retry every failed tile now instead of waiting out the backoff. */
  retryNow(): void {
    this.hips.retryNow();
    for (const layer of this.images) layer.retryNow();
  }

  /** The readouts for the current frame. */
  snapshot(): FrameSnapshot {
    const { view } = this;
    const active = observationAt(view.forward, view.fov, this.visible, this.stack);
    return {
      ra: view.ra,
      dec: view.dec,
      fov: view.fov,
      activeImageId: active?.image.id ?? null,
      nativeScale: active ? nativeScale(active, view) : null,
    };
  }

  dispose(): void {
    this.hips.dispose();
    for (const layer of this.images) layer.dispose();
    this.frameListeners.clear();
  }
}
