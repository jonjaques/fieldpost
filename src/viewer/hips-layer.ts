import { BufferAttribute, BufferGeometry, DoubleSide, Group, Mesh, ShaderMaterial, type Texture } from 'three';
import { separation, type Vec3 } from '../sky/coords';
import {
  childTiles,
  tileBounds,
  tileFromFaceXy,
  tilePoint,
  type HealpixTile,
} from '../sky/healpix';
import { PROJECT_FRAGMENT, PROJECT_VERTEX, type ProjectionUniform } from './projection';
import { browserTiles, Tile, TileLifetime, type FrameInfo, type TileEnvironment } from './tile-lifetime';
import type { TileProgress } from './tile-status';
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
/** 2 s doubling with each failure in a row, up to 30 s. */
const RETRY_MS = [2000, 4000, 8000, 16000, 30000];
/** Angular width of a HEALPix base face, sqrt(4π / 12) radians. */
const FACE_ANGLE = Math.sqrt(Math.PI / 3);
/** Grid subdivisions per tile edge, by order. Coarse tiles curve more. */
const SUBDIVISIONS = [16, 12, 8, 6, 4, 4, 2, 2];

class SkyTile extends Tile {
  constructor(
    key: string,
    url: string,
    readonly tile: HealpixTile,
    readonly center: Vec3,
    readonly radius: number,
  ) {
    // The 12 base tiles are always kept so the sky is never empty.
    super(key, url, tile.order === 0);
  }
}

/**
 * The whole-sky backdrop. HEALPix divides the sphere into 12 base faces and
 * each order splits every tile in four, so the layer walks that quadtree from
 * the top, keeps the branches inside the view cone, and stops at the order
 * whose tile pixels match the screen.
 */
export class HipsLayer {
  readonly group = new Group();
  private readonly tiles: TileLifetime<SkyTile>;
  private readonly baseTiles: HealpixTile[] = [];
  /** Shared by every tile's material, so one write dims or brightens the whole sky. */
  private readonly brightness = { value: 1 };

  constructor(
    readonly survey: HipsSurvey,
    private readonly projection: ProjectionUniform,
    private readonly onChange: () => void,
    environment: TileEnvironment = browserTiles,
  ) {
    this.group.name = `hips:${survey.id}`;
    this.group.matrixAutoUpdate = false;
    for (let face = 0; face < 12; face++) this.baseTiles.push(tileFromFaceXy(0, face, 0, 0));
    this.tiles = new TileLifetime<SkyTile>(
      {
        group: this.group,
        concurrency: 8,
        fadeMs: FADE_MS,
        retryMs: RETRY_MS,
        keepLoaded: 72,
        keepKnown: 6,
        onChange,
        buildMesh: (record, texture) => this.buildMesh(record, texture),
      },
      environment,
    );
  }

  setBrightness(value: number): void {
    this.brightness.value = value;
    this.onChange();
  }

  /** Tiles the current view still lacks, as of the last update. */
  get progress(): Readonly<TileProgress> {
    return this.tiles.progress;
  }

  /** Forget the backoff and ask for every failed tile again, as when the network comes back. */
  retryNow(): void {
    this.tiles.retryNow();
  }

  /** The WebGL context was lost and restored: load the uploaded tiles again (TileLifetime.forgetUploads). */
  contextRestored(): void {
    this.tiles.forgetUploads();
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

    this.tiles.begin(info);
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
      if (wanted) this.tiles.want(record, tile.order * 1000 + fromCenter / (record.radius || 1), visible);
      if (visible && tile.order < targetOrder) for (const child of childTiles(tile)) visit(child);
    };
    for (const tile of this.baseTiles) visit(tile);

    const shows = (record: SkyTile): boolean =>
      separation(view.forward, record.center) < view.radius + record.radius &&
      record.tile.order <= orderAt(record.center) + 1;

    return this.tiles.draw(shows);
  }

  dispose(): void {
    this.tiles.dispose();
  }

  private record(tile: HealpixTile): SkyTile {
    const key = `${tile.order}/${tile.ipix}`;
    const known = this.tiles.get(key);
    if (known) return known;
    const bounds = tileBounds(tile);
    const url = `${this.survey.baseUrl}/Norder${tile.order}/Dir${Math.floor(tile.ipix / 10000) * 10000}/Npix${tile.ipix}.${this.survey.extension}`;
    return this.tiles.add(new SkyTile(key, url, tile, bounds.center, bounds.radius));
  }

  /** Build the mesh for a tile whose texture has just been uploaded. */
  private buildMesh(record: SkyTile, texture: Texture): Mesh<BufferGeometry, ShaderMaterial> {
    const material = new ShaderMaterial({
      vertexShader: VERTEX,
      fragmentShader: FRAGMENT,
      uniforms: {
        map: { value: texture },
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
    return mesh;
  }

  /**
   * A grid over the tile, with vertices stored relative to the tile center so
   * float32 keeps full precision however deep the zoom.
   *
   * Texture orientation was determined empirically against real tiles: the
   * image column follows HEALPix y and the image row follows HEALPix x.
   */
  private buildGeometry(record: SkyTile): BufferGeometry {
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
}
