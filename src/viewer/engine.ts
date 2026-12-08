import { Group, PerspectiveCamera, type Texture } from 'three';
import { CATALOG } from '../../shared/catalog';
import { DEFAULT_LINK_FOV, largeEnoughToSelect } from '../../shared/view-query';
import { DEG, dot, galacticToVec, normalize, vecToRadec } from '../sky/coords';
import { HipsLayer, type HipsSurvey } from './hips-layer';
import { createProjectionUniform } from './projection';
import { PyramidLayer } from './pyramid-layer';
import { addProgress, type TileProgress } from './tile-status';
import { MAX_FOV, SkyView, type ViewState } from './view';

/** What the heads-up display needs to know about the current frame. */
export interface FrameSnapshot {
  ra: number;
  dec: number;
  fov: number;
  /** The Roman image the view is in, if any (see `SkyEngine.activeImage`). */
  activeImageId: string | null;
  /** Screen pixels per Roman pixel for the active image. 1 means native resolution. */
  nativeScale: number | null;
}

/** Space to keep clear at each edge of the viewport, in CSS pixels. */
export interface Insets {
  top: number;
  right: number;
  bottom: number;
  left: number;
}

const NO_INSETS: Insets = { top: 0, right: 0, bottom: 0, left: 0 };

/** How much of the viewport a Roman image fills when the view flies to it. */
const IMAGE_FIT = 0.88;
/** The opening view never gets narrower than this, however large the screen. */
const MIN_HOME_FOV = DEFAULT_LINK_FOV;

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
   * The Roman image the view is in: the one under its center, once it is
   * large enough on screen to be more than a speck (see largeEnoughToSelect).
   * Like the center, it follows from the camera alone, so restoring a shared
   * camera restores the selection.
   */
  activeImage(): PyramidLayer | null {
    const { view } = this;
    return (
      this.images.find((layer) => layer.contains(view.forward) && largeEnoughToSelect(layer.radius, view.fov)) ?? null
    );
  }

  snapshot(dpr: number): FrameSnapshot {
    const { view } = this;
    const active = this.activeImage();
    return {
      ra: view.ra,
      dec: view.dec,
      fov: view.fov,
      activeImageId: active?.image.id ?? null,
      nativeScale: active ? active.devicePixelsPerImagePixel(view, dpr) / dpr : null,
    };
  }

  /**
   * The opening view: the widest look at the southern Milky Way that still
   * holds all six Roman fields, from the galactic center on the left to Orion
   * on the right, clear of whatever the interface covers.
   *
   * It is centered on the galactic plane when the fields fit that way, so the
   * Milky Way runs straight and level through the middle of the screen. It
   * only drops south of the plane on screens too short to reach the fields
   * far below it.
   */
  homeView(insets: Insets = NO_INSETS): ViewState {
    const { width, height } = this.view;
    const probe = new SkyView();
    let best = { lon: 290, lat: 0, scale: 0, score: -Infinity };
    for (let lat = 0; lat >= -20; lat -= 2) {
      for (let lon = 270; lon <= 310; lon += 1) {
        probe.setGalactic(lon, lat);
        // The largest scale at which every field still lands inside the clear area.
        let scale = Infinity;
        for (const layer of this.images) {
          const k = 2 / (1 + dot(layer.center, probe.forward));
          const x = k * dot(layer.center, probe.right);
          const y = k * dot(layer.center, probe.up);
          const roomX = width / 2 - (x < 0 ? insets.left : insets.right);
          const roomY = height / 2 - (y > 0 ? insets.top : insets.bottom);
          scale = Math.min(scale, Math.max(1, roomX) / Math.abs(x), Math.max(1, roomY) / Math.abs(y));
        }
        // A small penalty for leaving the plane, so equal fits prefer a level Milky Way.
        const score = scale * (1 + lat / 100);
        if (score > best.score) best = { lon, lat, scale, score };
      }
    }
    const [ra, dec] = vecToRadec(galacticToVec(best.lon, best.lat));
    const fov = (4 * Math.atan(Math.min(width, height) / (4 * best.scale))) / DEG;
    return { ra, dec, fov: Math.max(MIN_HOME_FOV, Math.min(MAX_FOV, fov)) };
  }

  /**
   * A view that frames one of the Roman images: centered on it and just wide
   * enough to hold its whole outline with galactic north up.
   */
  viewForImage(id: string): ViewState | null {
    const layer = this.images.find((candidate) => candidate.image.id === id);
    if (!layer) return null;
    const { plane, image } = layer;
    const [ra, dec] = vecToRadec(layer.center);

    // Aim a scratch view at the image and see how far its corners reach on the projection plane.
    const probe = new SkyView();
    probe.set({ ra, dec });
    let halfX = 0;
    let halfY = 0;
    for (const [x, y] of [[0, 0], [image.width, 0], [0, image.height], [image.width, image.height]] as const) {
      const corner = normalize(plane.pixelToWorld(x, y));
      const k = 2 / (1 + dot(corner, probe.forward));
      halfX = Math.max(halfX, Math.abs(k * dot(corner, probe.right)));
      halfY = Math.max(halfY, Math.abs(k * dot(corner, probe.up)));
    }
    const { width, height } = this.view;
    const scale = IMAGE_FIT * Math.min(width / 2 / halfX, height / 2 / halfY);
    const fov = (4 * Math.atan(Math.min(width, height) / (4 * scale))) / DEG;
    return { ra, dec, fov };
  }

  dispose(): void {
    this.hips.dispose();
    for (const layer of this.images) layer.dispose();
    this.frameListeners.clear();
  }
}
