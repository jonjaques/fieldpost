import {
  ClampToEdgeWrapping,
  DataTexture,
  DoubleSide,
  Group,
  LinearFilter,
  LinearMipmapLinearFilter,
  Mesh,
  NormalBlending,
  PlaneGeometry,
  RedFormat,
  SRGBColorSpace,
  ShaderMaterial,
  Texture,
  UnsignedByteType,
  Vector4,
  type IUniform,
} from 'three';
import { levelGrid, levelSize, tilePath, type CatalogImage } from '../../shared/catalog';
import { separation, type Vec3 } from '../sky/coords';
import { TanPlane } from '../sky/wcs';
import { PROJECT_FRAGMENT, PROJECT_VERTEX, type ProjectionUniform } from './projection';
import { TileFetcher, type TileRequest } from './tile-fetcher';
import { REPEATED_FAILURES, type TileProgress } from './tile-status';
import type { SkyView } from './view';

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
/** The base tile's blank padding never exceeds this 8-bit value. Real sky does. */
const BLANK_THRESHOLD = 4;
/** How far the coverage mask is pulled in from the footprint's edge, in base-tile pixels. */
const MASK_INSET = 2;
/** Points sampled along each viewport edge when working out what is on screen. */
const OUTLINE_SAMPLES = 8;

interface Tile {
  key: string;
  level: number;
  col: number;
  row: number;
  /** Footprint in full-resolution raster pixels. */
  x0: number;
  y0: number;
  x1: number;
  y1: number;
  /** Decoded and waiting for its turn to upload. See FrameInfo.upload. */
  texture: Texture | null;
  /** The part of the texture the quad shows, as offset and scale. Set with `texture`. */
  textureUv: Vector4 | null;
  mesh: Mesh<PlaneGeometry, ShaderMaterial> | null;
  readyAt: number;
  lastUsed: number;
  attempts: number;
  retryAt: number;
}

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
 * One Roman image: a Deep Zoom style pyramid drawn on its tangent plane.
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

  private readonly tiles = new Map<string, Tile>();
  /** Tiles that have arrived but not yet been uploaded, oldest first. */
  private readonly arrivals = new Set<Tile>();
  private readonly fetcher: TileFetcher;
  private readonly mask: IUniform<Texture>;
  private readonly baseLevel: number;
  private maskSize: { width: number; height: number } | null = null;
  private disposed = false;
  /** What the last frame was still waiting for. See `progress`. */
  private readonly missing: TileProgress = { pending: 0, failing: 0 };

  constructor(
    readonly image: CatalogImage,
    private readonly tileBaseUrl: string,
    private readonly projection: ProjectionUniform,
    private readonly onChange: () => void,
  ) {
    this.plane = new TanPlane(image.wcs, image.width, image.height);
    const bounds = this.plane.bounds();
    this.center = bounds.center;
    this.radius = bounds.radius;
    this.baseLevel = image.pyramid.minLevel;
    this.group.name = `roman:${image.id}`;
    this.group.matrixAutoUpdate = false;

    const white = new DataTexture(new Uint8Array([255]), 1, 1, RedFormat, UnsignedByteType);
    white.needsUpdate = true;
    this.mask = { value: white };

    this.fetcher = new TileFetcher({
      concurrency: 10,
      onLoad: (key, bitmap) => this.onTileLoaded(key, bitmap),
      onError: (key) => this.onTileFailed(key),
    });
  }

  /** URL of the single tile that shows the whole image. Handy as a thumbnail. */
  get thumbnailUrl(): string {
    return this.tileUrl(this.baseLevel, 0, 0);
  }

  /**
   * How many device pixels one full-resolution image pixel covers. Measured at
   * the view center when that is inside the image, otherwise at the image's
   * own center, since the projection magnifies toward the edges of a wide view.
   */
  devicePixelsPerImagePixel(view: SkyView, dpr: number): number {
    const pixelAngle = this.contains(view.forward) ? view.pixelAngle : view.pixelAngleAt(this.center);
    return (this.plane.pixelScale / pixelAngle) * dpr;
  }

  /** True when the given sky direction falls inside the image rectangle. */
  contains(direction: Vec3): boolean {
    return this.plane.contains(direction);
  }

  /** Tiles the current view still lacks, as of the last update. Zero while the image is off screen. */
  get progress(): Readonly<TileProgress> {
    return this.missing;
  }

  /** Forget the backoff and ask for every failed tile again, as when the network comes back. */
  retryNow(): void {
    for (const tile of this.tiles.values()) {
      tile.attempts = 0;
      tile.retryAt = 0;
    }
    this.onChange();
  }

  /** Returns true while tiles are still fading in and another frame is needed. */
  update(view: SkyView, info: FrameInfo): boolean {
    const { image } = this;
    const { maxLevel } = image.pyramid;
    const requests: TileRequest[] = [];

    // The base tile is always kept: it is the fallback under everything, the
    // source of the coverage mask, and what you see when the image is a speck.
    const base = this.tile(this.baseLevel, 0, 0);
    base.lastUsed = info.frame;
    this.request(base, -1, info, requests);

    const inView = separation(view.forward, this.center) < view.radius + this.radius;
    const rect = inView ? this.visibleRect(view) : null;
    this.group.visible = rect !== null;
    this.missing.pending = 0;
    this.missing.failing = 0;
    // The base tile loads even while the image is off screen, but only counts as missing on screen.
    if (rect) this.countMissing(base);

    let targetLevel = this.baseLevel;
    if (rect) {
      const ideal = maxLevel + Math.log2(this.devicePixelsPerImagePixel(view, info.dpr));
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
            this.countMissing(tile);
            // Coarse levels first, then nearest to the center of the view.
            const dx = (tile.x0 + tile.x1) / 2 - focus[0];
            const dy = (tile.y0 + tile.y1) / 2 - focus[1];
            const distance = Math.hypot(dx, dy) / span;
            this.request(tile, (level - this.baseLevel) * 1000 + distance, info, requests);
          }
        }
      }
    }
    this.fetcher.want(requests);

    // Tiles one level finer than needed stay visible: after zooming out they
    // are sharper than the coarse fallback until the right level arrives.
    const shows = (tile: Tile): boolean =>
      rect !== null &&
      tile.level <= targetLevel + 1 &&
      tile.x1 > rect.x0 &&
      tile.x0 < rect.x1 &&
      tile.y1 > rect.y0 &&
      tile.y0 < rect.y1 &&
      !this.hiddenByFinerTiles(tile, rect, targetLevel, info.now);

    let animating = this.uploadArrivals(info, shows);
    let drawn = 0;
    for (const tile of this.tiles.values()) {
      const mesh = tile.mesh;
      if (!mesh) continue;
      const show = shows(tile);
      mesh.visible = show;
      if (!show) continue;
      drawn++;
      const opacity = Math.min(1, (info.now - tile.readyAt) / FADE_MS);
      mesh.material.uniforms.opacity!.value = opacity;
      if (opacity < 1) animating = true;
    }

    this.evict(info.frame, Math.max(160, drawn * 2));
    return animating;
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
    tile: Tile,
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
          if (!finer?.mesh || now - finer.readyAt < FADE_MS) {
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
    this.disposed = true;
    this.fetcher.dispose();
    for (const tile of this.tiles.values()) this.release(tile);
    this.tiles.clear();
    this.mask.value.dispose();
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
  private uploadArrivals(info: FrameInfo, shows: (tile: Tile) => boolean): boolean {
    for (const tile of this.arrivals) {
      if (!shows(tile)) continue;
      if (!info.upload(tile.texture!)) return true;
      this.arrivals.delete(tile);
      this.addMesh(tile);
    }
    return false;
  }

  private tileUrl(level: number, col: number, row: number): string {
    return `${this.tileBaseUrl}/${tilePath(this.image, level, col, row)}`;
  }

  private tile(level: number, col: number, row: number): Tile {
    const key = `${level}/${col}_${row}`;
    let tile = this.tiles.get(key);
    if (!tile) {
      const { tileSize, maxLevel } = this.image.pyramid;
      const scale = 2 ** (maxLevel - level);
      const size = levelSize(this.image, level);
      tile = {
        key,
        level,
        col,
        row,
        x0: col * tileSize * scale,
        y0: row * tileSize * scale,
        x1: Math.min((col + 1) * tileSize, size.width) * scale,
        y1: Math.min((row + 1) * tileSize, size.height) * scale,
        texture: null,
        textureUv: null,
        mesh: null,
        readyAt: 0,
        lastUsed: 0,
        attempts: 0,
        retryAt: 0,
      };
      this.tiles.set(key, tile);
    }
    return tile;
  }

  private countMissing(tile: Tile): void {
    // A tile waiting to upload has arrived. It is only waiting to be drawn.
    if (tile.mesh || tile.texture) return;
    this.missing.pending++;
    if (tile.attempts >= REPEATED_FAILURES) this.missing.failing++;
  }

  private request(tile: Tile, priority: number, info: FrameInfo, out: TileRequest[]): void {
    if (tile.mesh || tile.texture || info.now < tile.retryAt) return;
    out.push({ key: tile.key, url: this.tileUrl(tile.level, tile.col, tile.row), priority });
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

  private onTileLoaded(key: string, bitmap: ImageBitmap): void {
    const tile = this.tiles.get(key);
    if (this.disposed || !tile || tile.mesh || tile.texture) {
      bitmap.close();
      return;
    }
    if (tile.level === this.baseLevel && !this.maskSize) this.buildMask(bitmap);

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
    tile.texture = texture;
    tile.attempts = 0;
    // The fade runs from arrival, not from upload. A tile uploaded only once
    // it comes into view, long after it arrived, then shows at once instead
    // of fading in from the backdrop.
    tile.readyAt = performance.now();
    this.arrivals.add(tile);
    this.onChange();
  }

  /** Build the mesh for a tile whose texture has just been uploaded. */
  private addMesh(tile: Tile): void {
    const material = new ShaderMaterial({
      vertexShader: VERTEX,
      fragmentShader: FRAGMENT,
      uniforms: {
        map: { value: tile.texture! },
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
    mesh.renderOrder = 100 + tile.level;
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
    mesh.visible = false;

    tile.mesh = mesh;
    tile.texture = null;
    tile.textureUv = null;
    this.group.add(mesh);
  }

  private onTileFailed(key: string): void {
    const tile = this.tiles.get(key);
    if (!tile) return;
    const delay = RETRY_MS[Math.min(tile.attempts, RETRY_MS.length - 1)]!;
    tile.attempts++;
    tile.retryAt = performance.now() + delay;
    // Draw a frame now so the failure is counted, and wake the loop again
    // when the retry is due so the request goes out again.
    this.onChange();
    setTimeout(() => !this.disposed && this.onChange(), delay + 20);
  }

  private maskUv(tile: Tile): Vector4 {
    if (!this.maskSize) return new Vector4(0, 0, 0, 0);
    const scale = 2 ** (this.image.pyramid.maxLevel - this.baseLevel);
    const w = this.maskSize.width * scale;
    const h = this.maskSize.height * scale;
    return new Vector4(tile.x0 / w, tile.y0 / h, (tile.x1 - tile.x0) / w, (tile.y1 - tile.y0) / h);
  }

  /**
   * Derive the coverage mask from the base tile: flood-fill the near-black
   * padding inward from the borders, then pull the footprint in by one pixel
   * so the mask only vouches for pixels that are certainly inside.
   */
  private buildMask(bitmap: ImageBitmap): void {
    const { width, height } = bitmap;
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const context = canvas.getContext('2d', { willReadFrequently: true });
    if (!context) return;
    context.drawImage(bitmap, 0, 0);
    const rgba = context.getImageData(0, 0, width, height).data;

    const outside = new Uint8Array(width * height);
    const stack: number[] = [];
    const visit = (x: number, y: number) => {
      if (x < 0 || y < 0 || x >= width || y >= height) return;
      const i = y * width + x;
      if (outside[i]) return;
      if (Math.max(rgba[i * 4]!, rgba[i * 4 + 1]!, rgba[i * 4 + 2]!) > BLANK_THRESHOLD) return;
      outside[i] = 1;
      stack.push(i);
    };
    for (let x = 0; x < width; x++) {
      visit(x, 0);
      visit(x, height - 1);
    }
    for (let y = 0; y < height; y++) {
      visit(0, y);
      visit(width - 1, y);
    }
    while (stack.length) {
      const i = stack.pop()!;
      const x = i % width;
      const y = (i - x) / width;
      visit(x + 1, y);
      visit(x - 1, y);
      visit(x, y + 1);
      visit(x, y - 1);
    }

    // Pull the mask in by two pixels. One pixel of this tile spans hundreds of
    // full-resolution pixels, and an edge pixel that passed the test may be
    // mostly padding. Bilinear sampling spreads each mask pixel one pixel
    // outward, so after two rounds the mask is positive only over pixels whose
    // whole neighborhood held signal.
    const inside = new Uint8Array(width * height);
    for (let y = 0; y < height; y++) {
      for (let x = 0; x < width; x++) {
        let solid = true;
        for (let dy = -MASK_INSET; dy <= MASK_INSET && solid; dy++) {
          for (let dx = -MASK_INSET; dx <= MASK_INSET; dx++) {
            const nx = x + dx;
            const ny = y + dy;
            if (nx < 0 || ny < 0 || nx >= width || ny >= height || outside[ny * width + nx]) {
              solid = false;
              break;
            }
          }
        }
        inside[y * width + x] = solid ? 255 : 0;
      }
    }

    const texture = new DataTexture(inside, width, height, RedFormat, UnsignedByteType);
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

  private evict(frame: number, limit: number): void {
    // A tile waiting to upload holds its decoded pixels, so it counts as loaded.
    let loaded = 0;
    for (const tile of this.tiles.values()) if (tile.mesh || tile.texture) loaded++;
    if (loaded <= limit && this.tiles.size <= limit * 4) return;

    const stale = [...this.tiles.values()]
      .filter((tile) => tile.lastUsed < frame && tile.level !== this.baseLevel)
      .sort((a, b) => a.lastUsed - b.lastUsed);
    for (const tile of stale) {
      if (loaded <= limit && this.tiles.size <= limit * 4) break;
      if (tile.mesh || tile.texture) loaded--;
      this.release(tile);
      this.tiles.delete(tile.key);
    }
  }

  private release(tile: Tile): void {
    if (tile.texture) {
      // Never uploaded, so the bitmap is still open.
      (tile.texture.image as ImageBitmap).close();
      tile.texture.dispose();
      tile.texture = null;
      tile.textureUv = null;
      this.arrivals.delete(tile);
    }
    if (!tile.mesh) return;
    this.group.remove(tile.mesh);
    const texture = tile.mesh.material.uniforms.map!.value as Texture;
    // The bitmap is closed on upload. A tile released before it was ever drawn still holds its own.
    (texture.image as ImageBitmap | null)?.close();
    texture.dispose();
    tile.mesh.material.dispose();
    tile.mesh = null;
  }
}
