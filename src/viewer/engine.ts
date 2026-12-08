import { Group, PerspectiveCamera, type Texture } from 'three';
import { CATALOG, CATALOG_BY_ID } from '../../shared/catalog';
import {
  footprintOf,
  framingView,
  homeView as fitHomeView,
  nativeScale,
  observationAt,
  type Insets,
} from '../../shared/footprint';
import { HipsLayer, type HipsSurvey } from './hips-layer';
import { createProjectionUniform } from './projection';
import { PyramidLayer } from './pyramid-layer';
import { addProgress, type TileProgress } from './tile-status';
import { SkyView, type ViewState } from './view';

/** What the heads-up display needs to know about the current frame. */
export interface FrameSnapshot {
  ra: number;
  dec: number;
  fov: number;
  /** The Roman image the view is in, if any (see observationAt in shared/footprint.ts). */
  activeImageId: string | null;
  /** Screen pixels per Roman pixel for the active image. 1 means native resolution. */
  nativeScale: number | null;
}

/**
 * The scene and its level-of-detail logic, independent of React.
 *
 * SkyRenderer draws `root` through `camera`, and `update` runs before every
 * frame it draws. Nothing here touches the DOM apart from decoding tiles.
 */
export class SkyEngine {
  readonly view = new SkyView();
  readonly camera: PerspectiveCamera;
  readonly root = new Group();
  readonly images: PyramidLayer[];

  /** Called when new content is ready and a frame should be drawn. */
  onInvalidate: () => void = () => {};

  private hips: HipsLayer;
  private readonly projection = createProjectionUniform();
  private frame = 0;
  private readonly frameListeners = new Set<(view: SkyView) => void>();

  constructor(survey: HipsSurvey, tileBaseUrl = '/tiles') {
    this.camera = new PerspectiveCamera(60, 1, 0.01, 10);
    // Only the camera's orientation is used: the tile shaders project the sky
    // themselves, so its projection matrix never needs to follow the viewport.
    this.camera.matrixAutoUpdate = false;

    this.root.name = 'sky';
    this.root.matrixAutoUpdate = false;

    const invalidate = () => this.onInvalidate();
    this.hips = new HipsLayer(survey, this.projection, invalidate);
    this.root.add(this.hips.group);

    this.images = CATALOG.map((image) => new PyramidLayer(image, tileBaseUrl, this.projection, invalidate));
    for (const layer of this.images) this.root.add(layer.group);

    this.view.set(this.homeView());
  }

  get survey(): HipsSurvey {
    return this.hips.survey;
  }

  setSurvey(survey: HipsSurvey): void {
    if (survey.id === this.hips.survey.id) return;
    this.root.remove(this.hips.group);
    this.hips.dispose();
    this.hips = new HipsLayer(survey, this.projection, () => this.onInvalidate());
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
      if (layer.update(this.view, info)) animating = true;
    }
    for (const listener of this.frameListeners) listener(this.view);
    return animating;
  }

  /** Tiles the view still lacks across every layer, as of the last update. */
  progress(): TileProgress {
    const total = addProgress({ pending: 0, failing: 0 }, this.hips.progress);
    for (const layer of this.images) addProgress(total, layer.progress);
    return total;
  }

  /** Retry every failed tile now instead of waiting out the backoff. */
  retryNow(): void {
    this.hips.retryNow();
    for (const layer of this.images) layer.retryNow();
  }

  /**
   * The readouts for the current frame. Native scale is in CSS pixels, so it
   * no longer needs the device pixel ratio. The parameter stays until Viewer
   * stops passing it.
   */
  snapshot(_dpr?: number): FrameSnapshot {
    const { view } = this;
    const active = observationAt(view.forward, view.fov);
    return {
      ra: view.ra,
      dec: view.dec,
      fov: view.fov,
      activeImageId: active?.image.id ?? null,
      nativeScale: active ? nativeScale(active, view) : null,
    };
  }

  /** The opening view fitted to this viewport (see homeView in shared/footprint.ts). */
  homeView(insets?: Insets): ViewState {
    return fitHomeView(this.view, insets);
  }

  /** A view that frames one Roman image in this viewport, or null for an unknown id. */
  viewForImage(id: string): ViewState | null {
    const image = CATALOG_BY_ID.get(id);
    return image ? framingView(footprintOf(image), this.view) : null;
  }

  dispose(): void {
    this.hips.dispose();
    for (const layer of this.images) layer.dispose();
    this.frameListeners.clear();
  }
}
