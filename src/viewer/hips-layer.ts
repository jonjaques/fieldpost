import {
  BufferAttribute,
  BufferGeometry,
  ClampToEdgeWrapping,
  DoubleSide,
  Group,
  LinearFilter,
  LinearMipmapLinearFilter,
  Mesh,
  ShaderMaterial,
  SRGBColorSpace,
  Texture,
} from 'three';
import { separation, type Vec3 } from '../sky/coords';
import {
  childTiles,
  tileBounds,
  tileFromFaceXy,
  tilePoint,
  type HealpixTile,
} from '../sky/healpix';
import { PROJECT_FRAGMENT, PROJECT_VERTEX, type ProjectionUniform } from './projection';
import type { FrameInfo } from './pyramid-layer';
import { TileFetcher, type TileRequest } from './tile-fetcher';
import { REPEATED_FAILURES, type TileProgress } from './tile-status';
import type { SkyView } from './view';

/** An all-sky survey published as HiPS (Hierarchical Progressive Survey) tiles. */
export interface HipsSurvey {
  id: string;
  label: string;
  /** Short description shown in the picker. */
  hint: string;
  baseUrl: string;
  maxOrder: number;
  tileWidth: number;
  extension: 'jpg' | 'png';
  attribution: string;
}

const VERTEX = /* glsl */ `
${PROJECT_VERTEX}
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = projectSky((modelViewMatrix * vec4(position, 1.0)).xyz);
}`;

const FRAGMENT = /* glsl */ `
${PROJECT_FRAGMENT}
uniform sampler2D map;
uniform float opacity;
uniform float brightness;
varying vec2 vUv;
void main() {
  discardBehind();
  gl_FragColor = vec4(texture2D(map, vUv).rgb * brightness, opacity);
  #include <colorspace_fragment>
}`;

const FADE_MS = 260;
/** Angular width of a HEALPix base face, sqrt(4π / 12) radians. */
const FACE_ANGLE = Math.sqrt(Math.PI / 3);
/** Grid subdivisions per tile edge, by order. Coarse tiles curve more. */
const SUBDIVISIONS = [16, 12, 8, 6, 4, 4, 2, 2];

interface Tile {
  key: string;
  tile: HealpixTile;
  center: Vec3;
  radius: number;
  /** Decoded and waiting for its turn to upload. See FrameInfo.upload. */
  texture: Texture | null;
  mesh: Mesh<BufferGeometry, ShaderMaterial> | null;
  readyAt: number;
  lastUsed: number;
  attempts: number;
  retryAt: number;
}

/**
 * The whole-sky backdrop. HEALPix divides the sphere into 12 base faces and
 * each order splits every tile in four, so the layer walks that quadtree from
 * the top, keeps the branches inside the view cone, and stops at the order
 * whose tile pixels match the screen.
 */
export class HipsLayer {
  readonly group = new Group();
  private readonly tiles = new Map<string, Tile>();
  /** Tiles that have arrived but not yet been uploaded, oldest first. */
  private readonly arrivals = new Set<Tile>();
  private readonly fetcher: TileFetcher;
  private readonly baseTiles: HealpixTile[] = [];
  /** Shared by every tile's material, so one write dims or brightens the whole sky. */
  private readonly brightness = { value: 1 };
  private disposed = false;
  /** What the last frame was still waiting for. See `progress`. */
  private readonly missing: TileProgress = { pending: 0, failing: 0 };

  constructor(
    readonly survey: HipsSurvey,
    private readonly projection: ProjectionUniform,
    private readonly onChange: () => void,
  ) {
    this.group.name = `hips:${survey.id}`;
    this.group.matrixAutoUpdate = false;
    for (let face = 0; face < 12; face++) this.baseTiles.push(tileFromFaceXy(0, face, 0, 0));
    this.fetcher = new TileFetcher({
      concurrency: 8,
      onLoad: (key, bitmap) => this.onTileLoaded(key, bitmap),
      onError: (key) => this.onTileFailed(key),
    });
  }

  setBrightness(value: number): void {
    this.brightness.value = value;
    this.onChange();
  }

  /** Tiles the current view still lacks, as of the last update. */
  get progress(): Readonly<TileProgress> {
    return this.missing;
  }

  /** Forget the backoff and ask for every failed tile again, as when the network comes back. */
  retryNow(): void {
    for (const record of this.tiles.values()) {
      record.attempts = 0;
      record.retryAt = 0;
    }
    this.onChange();
  }

  update(view: SkyView, info: FrameInfo): boolean {
    // The order whose tile pixels match the screen where the tile sits. The
    // projection magnifies toward the edges of a wide view, so tiles out there
    // need to be finer than tiles at the center.
    const orderAt = (center: Vec3): number => {
      const devicePixelAngle = view.pixelAngleAt(center) / info.dpr;
      const ideal = Math.log2(FACE_ANGLE / this.survey.tileWidth / devicePixelAngle);
      return Math.max(0, Math.min(this.survey.maxOrder, Math.ceil(ideal - 0.6)));
    };

    const requests: TileRequest[] = [];
    this.missing.pending = 0;
    this.missing.failing = 0;
    const visit = (tile: HealpixTile) => {
      const record = this.record(tile);
      const fromCenter = separation(view.forward, record.center);
      // The 12 base tiles are always kept so the sky is never empty.
      const visible = fromCenter < view.radius + record.radius;
      if (!visible && tile.order > 0) return;
      if (visible || tile.order === 0) record.lastUsed = info.frame;
      const targetOrder = orderAt(record.center);

      // Request the target order and every second order above it, like the image pyramids.
      // The target is measured at each tile's own center, so in a wide view a child can
      // want a coarser order than the parent that descended into it. The walk ends at
      // that child, so it is requested as well. Otherwise neither it nor its parent
      // is, and that patch of sky stays on a much coarser ancestor.
      const wanted =
        tile.order === 0 || tile.order >= targetOrder || (targetOrder - tile.order) % 2 === 0;
      // Only tiles on screen count as missing. The base tiles behind the viewer load all the same.
      // A tile waiting to upload has arrived. It is only waiting to be drawn.
      if (wanted && !record.mesh && !record.texture && visible) {
        this.missing.pending++;
        if (record.attempts >= REPEATED_FAILURES) this.missing.failing++;
      }
      if (wanted && !record.mesh && !record.texture && info.now >= record.retryAt) {
        const url = `${this.survey.baseUrl}/Norder${tile.order}/Dir${Math.floor(tile.ipix / 10000) * 10000}/Npix${tile.ipix}.${this.survey.extension}`;
        requests.push({ key: record.key, url, priority: tile.order * 1000 + fromCenter / (record.radius || 1) });
      }
      if (visible && tile.order < targetOrder) for (const child of childTiles(tile)) visit(child);
    };
    for (const tile of this.baseTiles) visit(tile);
    this.fetcher.want(requests);

    const shows = (record: Tile): boolean =>
      separation(view.forward, record.center) < view.radius + record.radius &&
      record.tile.order <= orderAt(record.center) + 1;

    let animating = this.uploadArrivals(info, shows);
    let drawn = 0;
    for (const record of this.tiles.values()) {
      const mesh = record.mesh;
      if (!mesh) continue;
      const show = shows(record);
      mesh.visible = show;
      if (!show) continue;
      drawn++;
      const opacity = Math.min(1, (info.now - record.readyAt) / FADE_MS);
      mesh.material.uniforms.opacity!.value = opacity;
      if (opacity < 1) animating = true;
    }

    this.evict(info.frame, Math.max(72, drawn * 2));
    return animating;
  }

  dispose(): void {
    this.disposed = true;
    this.fetcher.dispose();
    for (const record of this.tiles.values()) this.release(record);
    this.tiles.clear();
  }

  /**
   * Upload the arrived tiles that this frame draws, as far as its budget
   * goes, and give each its mesh. Returns true while some still wait for
   * budget, so that another frame follows. The rest stay decoded until they
   * would be drawn, or are freed on eviction (see PyramidLayer.uploadArrivals).
   */
  private uploadArrivals(info: FrameInfo, shows: (record: Tile) => boolean): boolean {
    for (const record of this.arrivals) {
      if (!shows(record)) continue;
      if (!info.upload(record.texture!)) return true;
      this.arrivals.delete(record);
      this.addMesh(record);
    }
    return false;
  }

  private record(tile: HealpixTile): Tile {
    const key = `${tile.order}/${tile.ipix}`;
    let record = this.tiles.get(key);
    if (!record) {
      const bounds = tileBounds(tile);
      record = {
        key,
        tile,
        center: bounds.center,
        radius: bounds.radius,
        texture: null,
        mesh: null,
        readyAt: 0,
        lastUsed: 0,
        attempts: 0,
        retryAt: 0,
      };
      this.tiles.set(key, record);
    }
    return record;
  }

  private onTileLoaded(key: string, bitmap: ImageBitmap): void {
    const record = this.tiles.get(key);
    if (this.disposed || !record || record.mesh || record.texture) {
      bitmap.close();
      return;
    }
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
    record.texture = texture;
    record.attempts = 0;
    // The fade runs from arrival, not from upload, as in PyramidLayer.
    record.readyAt = performance.now();
    this.arrivals.add(record);
    this.onChange();
  }

  /** Build the mesh for a tile whose texture has just been uploaded. */
  private addMesh(record: Tile): void {
    const material = new ShaderMaterial({
      vertexShader: VERTEX,
      fragmentShader: FRAGMENT,
      uniforms: {
        map: { value: record.texture! },
        opacity: { value: 0 },
        brightness: this.brightness,
        uProjection: this.projection,
      },
      transparent: true,
      side: DoubleSide,
      depthTest: false,
      depthWrite: false,
    });

    const mesh = new Mesh(this.buildGeometry(record), material);
    mesh.frustumCulled = false;
    mesh.renderOrder = record.tile.order;
    mesh.matrixAutoUpdate = false;
    mesh.matrix.makeTranslation(record.center[0], record.center[1], record.center[2]);
    mesh.matrixWorldNeedsUpdate = true;
    mesh.visible = false;

    record.mesh = mesh;
    record.texture = null;
    this.group.add(mesh);
  }

  /**
   * A grid over the tile, with vertices stored relative to the tile center so
   * float32 keeps full precision however deep the zoom.
   *
   * Texture orientation was determined empirically against real tiles: the
   * image column follows HEALPix y and the image row follows HEALPix x.
   */
  private buildGeometry(record: Tile): BufferGeometry {
    const n = SUBDIVISIONS[record.tile.order] ?? 2;
    const positions = new Float32Array((n + 1) * (n + 1) * 3);
    const uvs = new Float32Array((n + 1) * (n + 1) * 2);
    // Sample texel centers at the tile edge rather than the clamped border.
    const inset = 0.5 / this.survey.tileWidth;
    let p = 0;
    let q = 0;
    for (let j = 0; j <= n; j++) {
      for (let i = 0; i <= n; i++) {
        const s = i / n;
        const t = j / n;
        const point = tilePoint(record.tile, s, t);
        positions[p++] = point[0] - record.center[0];
        positions[p++] = point[1] - record.center[1];
        positions[p++] = point[2] - record.center[2];
        uvs[q++] = inset + t * (1 - 2 * inset);
        uvs[q++] = inset + s * (1 - 2 * inset);
      }
    }
    const indices: number[] = [];
    for (let j = 0; j < n; j++) {
      for (let i = 0; i < n; i++) {
        const a = j * (n + 1) + i;
        const b = a + 1;
        const c = a + n + 1;
        const d = c + 1;
        indices.push(a, b, c, b, d, c);
      }
    }
    const geometry = new BufferGeometry();
    geometry.setAttribute('position', new BufferAttribute(positions, 3));
    geometry.setAttribute('uv', new BufferAttribute(uvs, 2));
    geometry.setIndex(indices);
    return geometry;
  }

  private onTileFailed(key: string): void {
    const record = this.tiles.get(key);
    if (!record) return;
    const delay = Math.min(30000, 2000 * 2 ** record.attempts);
    record.attempts++;
    record.retryAt = performance.now() + delay;
    // Draw a frame now so the failure is counted, and another when the retry is due.
    this.onChange();
    setTimeout(() => !this.disposed && this.onChange(), delay + 20);
  }

  private evict(frame: number, limit: number): void {
    // A tile waiting to upload holds its decoded pixels, so it counts as loaded.
    let loaded = 0;
    for (const record of this.tiles.values()) if (record.mesh || record.texture) loaded++;
    if (loaded <= limit && this.tiles.size <= limit * 6) return;

    const stale = [...this.tiles.values()]
      .filter((record) => record.lastUsed < frame && record.tile.order > 0)
      .sort((a, b) => a.lastUsed - b.lastUsed);
    for (const record of stale) {
      if (loaded <= limit && this.tiles.size <= limit * 6) break;
      if (record.mesh || record.texture) loaded--;
      this.release(record);
      this.tiles.delete(record.key);
    }
  }

  private release(record: Tile): void {
    if (record.texture) {
      // Never uploaded, so the bitmap is still open.
      (record.texture.image as ImageBitmap).close();
      record.texture.dispose();
      record.texture = null;
      this.arrivals.delete(record);
    }
    if (!record.mesh) return;
    this.group.remove(record.mesh);
    record.mesh.geometry.dispose();
    const texture = record.mesh.material.uniforms.map!.value as Texture;
    // The bitmap is closed on upload. A tile released before it was ever drawn still holds its own.
    (texture.image as ImageBitmap | null)?.close();
    texture.dispose();
    record.mesh.material.dispose();
    record.mesh = null;
  }
}
