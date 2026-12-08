/**
 * The slice of HEALPix (NESTED scheme) that a HiPS tile renderer needs: where a
 * tile sits on the sphere, and which tile a direction falls in.
 *
 * Each of the 12 base faces has its own (x, y) in [0, 1]². x runs toward the
 * face's north-east edge and y toward its north-west edge, so (0, 0) is the
 * south corner and (1, 1) the north corner. An order-k tile is the cell
 * [ix, ix+1] × [iy, iy+1] / 2^k of a face, and its NESTED index interleaves the
 * bits of ix (even positions) and iy (odd positions) below the face number.
 *
 * Formulas follow healpix_base.cc (xyf2loc, loc2pix) from the reference C++
 * implementation.
 */
import type { Vec3 } from './coords';

const JRLL = [2, 2, 2, 2, 3, 3, 3, 3, 4, 4, 4, 4];
const JPLL = [1, 3, 5, 7, 0, 2, 4, 6, 1, 3, 5, 7];

export interface HealpixTile {
  order: number;
  /** NESTED pixel index at this order. */
  ipix: number;
  face: number;
  ix: number;
  iy: number;
}

/** World-frame unit vector for a point of a base face. */
export function faceToVec(face: number, x: number, y: number): Vec3 {
  const jr = JRLL[face]! - x - y;
  let nr: number;
  let z: number;
  if (jr < 1) {
    nr = jr;
    z = 1 - (nr * nr) / 3;
  } else if (jr > 3) {
    nr = 4 - jr;
    z = (nr * nr) / 3 - 1;
  } else {
    nr = 1;
    z = ((2 - jr) * 2) / 3;
  }
  let tmp = JPLL[face]! * nr + x - y;
  if (tmp < 0) tmp += 8;
  if (tmp >= 8) tmp -= 8;
  const phi = nr < 1e-15 ? 0 : (Math.PI / 4) * (tmp / nr);
  const sinTheta = Math.sqrt(Math.max(0, 1 - z * z));
  // HEALPix z is the pole axis and phi is right ascension; see coords.ts for the world frame.
  return [sinTheta * Math.sin(phi), z, sinTheta * Math.cos(phi)];
}

/** Base face and in-face (x, y) for a world-frame direction. */
export function vecToFace(v: Vec3): { face: number; x: number; y: number } {
  const len = Math.hypot(v[0], v[1], v[2]);
  const z = v[1] / len;
  let phi = Math.atan2(v[0], v[2]);
  if (phi < 0) phi += 2 * Math.PI;
  const za = Math.abs(z);
  const tt = Math.min(phi / (Math.PI / 2), 3.9999999999999996);

  if (za <= 2 / 3) {
    const jp = 0.5 + tt - z * 0.75; // ascending edge line
    const jm = 0.5 + tt + z * 0.75; // descending edge line
    const ifp = Math.floor(jp);
    const ifm = Math.floor(jm);
    const face = ifp === ifm ? (ifp & 3) | 4 : ifp < ifm ? ifp & 3 : (ifm & 3) + 8;
    return { face, x: jm - ifm, y: 1 - (jp - ifp) };
  }

  const ntt = Math.min(3, Math.floor(tt));
  const tp = tt - ntt;
  const tmp = Math.sqrt(3 * (1 - za));
  const jp = Math.min(tp * tmp, 1);
  const jm = Math.min((1 - tp) * tmp, 1);
  return z >= 0 ? { face: ntt, x: 1 - jm, y: 1 - jp } : { face: ntt + 8, x: jp, y: jm };
}

function spreadBits(v: number): number {
  let out = 0;
  for (let bit = 0; bit < 15; bit++) out += ((v >> bit) & 1) * 4 ** bit;
  return out;
}

function compactBits(v: number): number {
  let out = 0;
  for (let bit = 0; bit < 15; bit++) out |= (Math.floor(v / 4 ** bit) & 1) << bit;
  return out;
}

export function tileFromFaceXy(order: number, face: number, ix: number, iy: number): HealpixTile {
  const ipix = face * 4 ** order + spreadBits(ix) + 2 * spreadBits(iy);
  return { order, ipix, face, ix, iy };
}

export function tileFromIndex(order: number, ipix: number): HealpixTile {
  const perFace = 4 ** order;
  const face = Math.floor(ipix / perFace);
  const inFace = ipix - face * perFace;
  return { order, ipix, face, ix: compactBits(inFace), iy: compactBits(Math.floor(inFace / 2)) };
}

/** The tile containing a direction, plus the position inside it as fractions in [0, 1). */
export function tileContaining(order: number, v: Vec3): { tile: HealpixTile; fx: number; fy: number } {
  const { face, x, y } = vecToFace(v);
  const n = 2 ** order;
  const ix = Math.min(n - 1, Math.floor(x * n));
  const iy = Math.min(n - 1, Math.floor(y * n));
  return { tile: tileFromFaceXy(order, face, ix, iy), fx: x * n - ix, fy: y * n - iy };
}

export function childTiles(tile: HealpixTile): HealpixTile[] {
  const order = tile.order + 1;
  const ix = tile.ix * 2;
  const iy = tile.iy * 2;
  return [
    tileFromFaceXy(order, tile.face, ix, iy),
    tileFromFaceXy(order, tile.face, ix + 1, iy),
    tileFromFaceXy(order, tile.face, ix, iy + 1),
    tileFromFaceXy(order, tile.face, ix + 1, iy + 1),
  ];
}

/** World-frame unit vector for a point (s, t) in [0, 1]² of a tile. */
export function tilePoint(tile: HealpixTile, s: number, t: number): Vec3 {
  const n = 2 ** tile.order;
  return faceToVec(tile.face, (tile.ix + s) / n, (tile.iy + t) / n);
}

/** Tile center and the angle from it to the farthest corner, for culling. */
export function tileBounds(tile: HealpixTile): { center: Vec3; radius: number } {
  const center = tilePoint(tile, 0.5, 0.5);
  let radius = 0;
  for (const [s, t] of [
    [0, 0],
    [1, 0],
    [0, 1],
    [1, 1],
    [0.5, 0],
    [0.5, 1],
    [0, 0.5],
    [1, 0.5],
  ] as const) {
    const p = tilePoint(tile, s, t);
    const cos = center[0] * p[0] + center[1] * p[1] + center[2] * p[2];
    radius = Math.max(radius, Math.acos(Math.max(-1, Math.min(1, cos))));
  }
  return { center, radius };
}
