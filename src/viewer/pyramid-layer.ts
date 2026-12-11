import {
  ClampToEdgeWrapping,
  DataTexture,
  DoubleSide,
  Group,
  LinearFilter,
  Mesh,
  NormalBlending,
  PlaneGeometry,
  RedFormat,
  ShaderMaterial,
  Texture,
  UnsignedByteType,
  Vector4,
  type IUniform,
} from 'three';
import { levelGrid, levelSize, tilePath, type CatalogImage } from '../../shared/catalog';
import { footprintOf, nativeScale, stackIndex, type Footprint } from '../../shared/footprint';
import { separation, type Vec3 } from '../sky/coords';
import type { TanPlane } from '../sky/wcs';
import { coverageMask } from './coverage-mask';
import { tileDrawOrder } from './draw-order';
import { PROJECT_FRAGMENT, PROJECT_VERTEX, type ProjectionUniform } from './projection';
import { browserTiles, Tile, TileLifetime, type FrameInfo, type TileBudget, type TileEnvironment } from './tile-lifetime';
import type { TileProgress } from './tile-status';
import type { SkyView } from './view';

export type { FrameInfo } from './tile-lifetime';

/** Unit quad spanning (0,0)-(1,1) with y pointing down the image. Shared by every tile. */
const QUAD = new PlaneGeometry(1, 1).translate(0.5, 0.5, 0);

const VERTEX = /* glsl */ `
${PROJECT_VERTEX}
uniform vec4 uTileUv;
uniform vec4 uMaskUv;
varying vec2 vUv;
varying vec2 vMaskUv;
void main() {
  vUv = uTileUv.xy + position.xy * uTileUv.zw;
  vMaskUv = uMaskUv.xy + position.xy * uMaskUv.zw;
  gl_Position = projectSky((modelViewMatrix * vec4(position.xy, 0.0, 1.0)).xyz);
}`;

// The mosaics have ragged footprints padded with pure black. Inside the
// footprint (coverage mask = 1) every pixel is opaque, however dark. Near the
// edge, where the coarse mask is unsure, a pixel is opaque only if it holds
// signal. That keeps the padding from hiding the backdrop while leaving real
// dark sky and dust lanes solid.
const FRAGMENT = /* glsl */ `
${PROJECT_FRAGMENT}
uniform sampler2D map;
uniform sampler2D mask;
uniform float opacity;
varying vec2 vUv;
varying vec2 vMaskUv;
void main() {
  discardBehind();
  vec3 color = texture2D(map, vUv).rgb;
  float inside = texture2D(mask, vMaskUv).r;
  float signal = smoothstep(0.0009, 0.0018, max(color.r, max(color.g, color.b)));
  gl_FragColor = vec4(color, max(inside, signal) * opacity);
  #include <colorspace_fragment>
}`;

const FADE_MS = 180;
const RETRY_MS = [1500, 5000, 15000];
/** Points sampled along each viewport edge when working out what is on screen. */
const OUTLINE_SAMPLES = 8;

class ImageTile extends Tile {
  /** The part of the texture the quad shows, as offset and scale. Set on arrival. */
  textureUv: Vector4 | null = null;

  constructor(
    key: string,
    url: string,
    pinned: boolean,
    readonly level: number,
    readonly col: number,
    readonly row: number,
    /** Footprint in full-resolution raster pixels. */
    readonly x0: number,
    readonly y0: number,
    readonly x1: number,
    readonly y1: number,
  ) {
    super(key, url, pinned);
  }
}

/**
 * One observation: a Deep Zoom style pyramid drawn on its tangent plane.
 *
 * Each frame the layer works out which part of the image is on screen and
 * which pyramid level matches the screen's pixel density, asks for those
 * tiles, and draws whatever it already has. Coarser tiles stay underneath
 * finer ones, so there is always something to show while detail streams in.
 */
export class PyramidLayer {
  readonly group = new Group();
  readonly plane: TanPlane;
  readonly center: Vec3;
  /** Angle from the image center to its farthest corner, radians. */
  readonly radius: number;

  private readonly footprint: Footprint;
  private readonly tiles: TileLifetime<ImageTile>;
  private readonly mask: IUniform<Texture>;
  private readonly baseLevel: number;
  /** The observation's place in the stack, which orders its tiles against other observations. */
  private stackIndex: number;
  private maskSize: { width: number; height: number } | null = null;

  constructor(
    readonly image: CatalogImage,
    private readonly tileBaseUrl: string,
    private readonly projection: ProjectionUniform,
    onChange: () => void,
    private readonly environment: TileEnvironment = browserTiles,
    /** Shared with the other observations, so their loaded tiles stay bounded together. */
    budget?: TileBudget,
  ) {
    const footprint = footprintOf(image);
    this.footprint = footprint;
    this.plane = footprint.plane;
    this.center = footprint.center;
    this.radius = footprint.radius;
    this.baseLevel = image.pyramid.minLevel;
    this.stackIndex = stackIndex(footprint);
    this.group.name = `${image.layer}:${image.id}`;
    this.group.matrixAutoUpdate = false;

    const white = new DataTexture(new Uint8Array([255]), 1, 1, RedFormat, UnsignedByteType);
    white.needsUpdate = true;
    this.mask = { value: white };

    this.tiles = new TileLifetime<ImageTile>(
      {
        group: this.group,
        concurrency: 10,
        fadeMs: FADE_MS,
        retryMs: RETRY_MS,
        keepLoaded: 160,
        keepKnown: 4,
        budget,
        sharedGeometry: QUAD,
        onChange,
        arrive: (tile, bitmap) => this.onTileArrived(tile, bitmap),
        buildMesh: (tile, texture) => this.buildMesh(tile, texture),
      },
      environment,
    );
  }

  /** URL of the single tile that shows the whole image. Handy as a thumbnail. */
  get thumbnailUrl(): string {
    return this.tileUrl(this.baseLevel, 0, 0);
  }

  /** Tiles the current view still lacks, as of the last update. Zero while the image is off screen. */
  get progress(): Readonly<TileProgress> {
    return this.tiles.progress;
  }

  /** Forget the backoff and ask for every failed tile again, as when the network comes back. */
  retryNow(): void {
    this.tiles.retryNow();
  }

  /**
   * The WebGL context was lost and restored: load the uploaded tiles again
   * (TileLifetime.forgetUploads). The coverage mask keeps its bytes, so
   * three.js uploads it again on its own.
   */
  contextRestored(): void {
    this.tiles.forgetUploads();
  }

  /**
   * Move the observation to another place in the stack, as a new layer order
   * puts it (stackIndex in shared/footprint.ts). Tiles already drawn take
   * their new draw order at once, so nothing reloads.
   */
  setStackIndex(index: number): void {
    if (index === this.stackIndex) return;
    this.stackIndex = index;
    for (const tile of this.tiles.values()) {
      if (tile.mesh) tile.mesh.renderOrder = tileDrawOrder(index, tile.level);
    }
  }

  /**
   * Returns true while tiles are still fading in and another frame is needed.
   *
   * With `shown` false, as when the observation's layer is switched off, the
   * layer draws nothing and wants nothing: requests in flight are aborted, no
   * tile counts as missing, and its loaded tiles go stale for eviction. Its
   * base tile, once loaded, is kept, so switching back on shows it at once.
   */
  update(view: SkyView, info: FrameInfo, shown = true): boolean {
    const { image } = this;
    const { maxLevel } = image.pyramid;
    this.tiles.begin(info);
    if (!shown) {
      this.group.visible = false;
      return this.tiles.draw(() => false);
    }

    const inView = separation(view.forward, this.center) < view.radius + this.radius;
    const rect = inView ? this.visibleRect(view) : null;
    this.group.visible = rect !== null;

    // The base tile is always kept: it is the fallback under everything, the
    // source of the coverage mask, and what you see when the image is a speck.
    // It loads even while the image is off screen, but only counts as missing on screen.
    const base = this.tile(this.baseLevel, 0, 0);
    base.lastUsed = info.frame;
    this.tiles.want(base, -1, rect !== null);

    let targetLevel = this.baseLevel;
    if (rect) {
      // nativeScale is in CSS pixels. The level has to match device pixels.
      const ideal = maxLevel + Math.log2(nativeScale(this.footprint, view) * info.dpr);
      targetLevel = Math.max(this.baseLevel, Math.min(maxLevel, Math.ceil(ideal - 0.4)));
      const focus = this.plane.worldToPixel(view.forward) ?? [image.width / 2, image.height / 2];

      // Ask for the target level plus every second level below it. The sparse
      // ancestors cost about 7% extra and give a quick, coarse first paint.
      for (let level = targetLevel; level > this.baseLevel; level -= 2) {
        const span = image.pyramid.tileSize * 2 ** (maxLevel - level);
        const grid = levelGrid(image, level);
        const c0 = Math.max(0, Math.floor(rect.x0 / span));
        const c1 = Math.min(grid.cols - 1, Math.floor(rect.x1 / span));
        const r0 = Math.max(0, Math.floor(rect.y0 / span));
        const r1 = Math.min(grid.rows - 1, Math.floor(rect.y1 / span));
        for (let row = r0; row <= r1; row++) {
          for (let col = c0; col <= c1; col++) {
            const tile = this.tile(level, col, row);
            tile.lastUsed = info.frame;
            if (tile.mesh) continue;
            // Coarse levels first, then nearest to the center of the view.
            const dx = (tile.x0 + tile.x1) / 2 - focus[0];
            const dy = (tile.y0 + tile.y1) / 2 - focus[1];
            const distance = Math.hypot(dx, dy) / span;
            this.tiles.want(tile, (level - this.baseLevel) * 1000 + distance, true);
          }
        }
      }
    }

    // Tiles one level finer than needed stay visible: after zooming out they
    // are sharper than the coarse fallback until the right level arrives.
    const shows = (tile: ImageTile): boolean =>
      rect !== null &&
      tile.level <= targetLevel + 1 &&
      tile.x1 > rect.x0 &&
      tile.x0 < rect.x1 &&
      tile.y1 > rect.y0 &&
      tile.y0 < rect.y1 &&
      !this.hiddenByFinerTiles(tile, rect, targetLevel, info.now);

    return this.tiles.draw(shows);
  }

  /**
   * True when finer tiles that have finished fading in cover every part of
   * this tile that is on screen.
   *
   * Drawing a coarse tile under finer ones is harmless inside the mosaic, but
   * not at its ragged edge. A coarse pixel there averages sky with the black
   * padding, comes out dark gray instead of black, and so reads as signal. Left
   * in place it paints a dark band over the backdrop where the finer tiles are
   * correctly transparent.
   */
  private hiddenByFinerTiles(
    tile: ImageTile,
    rect: { x0: number; y0: number; x1: number; y1: number },
    targetLevel: number,
    now: number,
  ): boolean {
    const { tileSize, maxLevel } = this.image.pyramid;
    const x0 = Math.max(tile.x0, rect.x0);
    const y0 = Math.max(tile.y0, rect.y0);
    const x1 = Math.min(tile.x1, rect.x1);
    const y1 = Math.min(tile.y1, rect.y1);
    for (let level = targetLevel; level > tile.level; level--) {
      const span = tileSize * 2 ** (maxLevel - level);
      // The far edges are exclusive: a tile that only touches x1 or y1 covers nothing.
      const c1 = Math.ceil(x1 / span);
      const r1 = Math.ceil(y1 / span);
      let covered = true;
      for (let row = Math.floor(y0 / span); row < r1 && covered; row++) {
        for (let col = Math.floor(x0 / span); col < c1; col++) {
          const finer = this.tiles.get(`${level}/${col}_${row}`);
          if (!finer || !this.tiles.faded(finer, now)) {
            covered = false;
            break;
          }
        }
      }
      if (covered) return true;
    }
    return false;
  }

  dispose(): void {
    this.tiles.dispose();
    this.mask.value.dispose();
  }

  private tileUrl(level: number, col: number, row: number): string {
    return `${this.tileBaseUrl}/${tilePath(this.image, level, col, row)}`;
  }

  private tile(level: number, col: number, row: number): ImageTile {
    const key = `${level}/${col}_${row}`;
    const known = this.tiles.get(key);
    if (known) return known;
    const { tileSize, maxLevel } = this.image.pyramid;
    const scale = 2 ** (maxLevel - level);
    const size = levelSize(this.image, level);
    return this.tiles.add(
      new ImageTile(
        key,
        this.tileUrl(level, col, row),
        level === this.baseLevel,
        level,
        col,
        row,
        col * tileSize * scale,
        row * tileSize * scale,
        Math.min((col + 1) * tileSize, size.width) * scale,
        Math.min((row + 1) * tileSize, size.height) * scale,
      ),
    );
  }

  /**
   * The part of the image on screen, in full-resolution raster pixels: the
   * bounding box of the viewport's outline projected onto the image plane.
   * The outline curves under the stereographic projection, so it is sampled
   * along each edge and the box padded a little to cover the gaps.
   */
  private visibleRect(view: SkyView): { x0: number; y0: number; x1: number; y1: number } | null {
    const { width, height } = this.image;
    let x0 = Infinity;
    let y0 = Infinity;
    let x1 = -Infinity;
    let y1 = -Infinity;
    for (let i = 0; i < OUTLINE_SAMPLES; i++) {
      const t = i / OUTLINE_SAMPLES;
      for (const [px, py] of [
        [t * view.width, 0],
        [view.width, t * view.height],
        [(1 - t) * view.width, view.height],
        [0, (1 - t) * view.height],
      ] as const) {
        const pixel = this.plane.worldToPixel(view.screenToWorld(px, py));
        // A ray that never meets the plane means a very wide view. Take the whole image.
        if (!pixel) return { x0: 0, y0: 0, x1: width, y1: height };
        x0 = Math.min(x0, pixel[0]);
        y0 = Math.min(y0, pixel[1]);
        x1 = Math.max(x1, pixel[0]);
        y1 = Math.max(y1, pixel[1]);
      }
    }
    const padX = (x1 - x0) * 0.01;
    const padY = (y1 - y0) * 0.01;
    x0 = Math.max(0, x0 - padX);
    y0 = Math.max(0, y0 - padY);
    x1 = Math.min(width, x1 + padX);
    y1 = Math.min(height, y1 + padY);
    return x1 > x0 && y1 > y0 ? { x0, y0, x1, y1 } : null;
  }

  private onTileArrived(tile: ImageTile, bitmap: ImageBitmap): void {
    if (tile.level === this.baseLevel && !this.maskSize) this.buildMask(bitmap);

    // Deep Zoom tiles carry `overlap` extra pixels on each interior edge. Map
    // the quad to the tile's own pixels only, so bilinear filtering at the
    // edges blends into the neighbor's pixels instead of clamping. Worked out
    // now, because the bitmap reads as 0 by 0 once the upload closes it.
    const { overlap, maxLevel } = this.image.pyramid;
    const scale = 2 ** (maxLevel - tile.level);
    const padLeft = tile.col > 0 ? overlap : 0;
    const padTop = tile.row > 0 ? overlap : 0;
    const coreWidth = (tile.x1 - tile.x0) / scale;
    const coreHeight = (tile.y1 - tile.y0) / scale;
    tile.textureUv = new Vector4(
      padLeft / bitmap.width,
      padTop / bitmap.height,
      coreWidth / bitmap.width,
      coreHeight / bitmap.height,
    );
  }

  /** Build the mesh for a tile whose texture has just been uploaded. */
  private buildMesh(tile: ImageTile, texture: Texture): Mesh<PlaneGeometry, ShaderMaterial> {
    const material = new ShaderMaterial({
      vertexShader: VERTEX,
      fragmentShader: FRAGMENT,
      uniforms: {
        map: { value: texture },
        mask: this.mask,
        opacity: { value: 0 },
        uProjection: this.projection,
        uTileUv: { value: tile.textureUv! },
        uMaskUv: { value: this.maskUv(tile) },
      },
      transparent: true,
      blending: NormalBlending,
      // The image y axis points down, which mirrors the quad's winding.
      side: DoubleSide,
      depthTest: false,
      depthWrite: false,
    });

    const mesh = new Mesh(QUAD, material);
    mesh.frustumCulled = false;
    mesh.renderOrder = tileDrawOrder(this.stackIndex, tile.level);
    mesh.matrixAutoUpdate = false;
    // Columns: one tile-width along the image's x axis, one tile-height along
    // its y axis, the plane normal, and the tile's top-left corner. Composed in
    // float64, so the GPU only ever sees the product with the view matrix.
    const { du, dv, normal } = this.plane;
    const origin = this.plane.pixelToWorld(tile.x0, tile.y0);
    const w = tile.x1 - tile.x0;
    const h = tile.y1 - tile.y0;
    mesh.matrix.set(
      du[0] * w, dv[0] * h, normal[0], origin[0],
      du[1] * w, dv[1] * h, normal[1], origin[1],
      du[2] * w, dv[2] * h, normal[2], origin[2],
      0, 0, 0, 1,
    );
    mesh.matrixWorldNeedsUpdate = true;
    tile.textureUv = null;
    return mesh;
  }

  private maskUv(tile: ImageTile): Vector4 {
    if (!this.maskSize) return new Vector4(0, 0, 0, 0);
    const scale = 2 ** (this.image.pyramid.maxLevel - this.baseLevel);
    const w = this.maskSize.width * scale;
    const h = this.maskSize.height * scale;
    return new Vector4(tile.x0 / w, tile.y0 / h, (tile.x1 - tile.x0) / w, (tile.y1 - tile.y0) / h);
  }

  /** Derive the coverage mask from the base tile. See coverageMask. */
  private buildMask(bitmap: ImageBitmap): void {
    const { width, height } = bitmap;
    const rgba = this.environment.pixels(bitmap);
    if (!rgba) return;
    const texture = new DataTexture(coverageMask(rgba, width, height), width, height, RedFormat, UnsignedByteType);
    texture.magFilter = texture.minFilter = LinearFilter;
    texture.wrapS = texture.wrapT = ClampToEdgeWrapping;
    texture.unpackAlignment = 1;
    texture.needsUpdate = true;
    this.mask.value.dispose();
    this.mask.value = texture;
    this.maskSize = { width, height };
    for (const tile of this.tiles.values()) {
      if (tile.mesh) tile.mesh.material.uniforms.uMaskUv!.value = this.maskUv(tile);
    }
  }
}
