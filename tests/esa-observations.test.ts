import { describe, expect, test } from 'bun:test';
import { singleTileLevel } from '../shared/catalog';
import type { EsaObservation } from '../scripts/esa-images';
import data from '../shared/esa-observations.json';
import { ARCSEC, DEG, add, normalize, radecToVec, scale, separation, tangentBasis } from '../src/sky/coords';
import { TanPlane } from '../src/sky/wcs';

/**
 * What each image's ESA page states under "Coordinates" and "About the
 * Image", copied by hand on 9 December 2026. The page's Position is the AVM
 * reference value. "North is 45.0° left of vertical" is written 45 here and
 * "right of vertical" as a negative angle.
 */
const PAGES: Record<string, { ra: string; dec: string; fov: [number, number]; north: number; size: [number, number] }> = {
  heic0601a: { ra: '5 35 9.73', dec: `-5 24 50.32`, fov: [30.03, 30.03], north: 0.0, size: [18000, 18000] },
  heic0910j: { ra: '5 25 2.00', dec: `-69 38 31.59`, fov: [3.04, 2.59], north: -137.8, size: [3650, 3105] },
  heic1606a: { ra: '17 45 40.22', dec: `-29 0 31.04`, fov: [6.47, 5.59], north: 45.0, size: [5174, 4469] },
  opo0511a: { ra: '3 22 41.73', dec: `-37 12 29.80`, fov: [2.69, 2.73], north: -98.6, size: [3228, 3280] },
  opo0834a: { ra: '10 36 56.61', dec: `-58 38 12.74`, fov: [6.43, 2.52], north: -100.0, size: [7757, 3041] },
  opo0902b: { ra: '17 45 30.07', dec: `-28 59 17.69`, fov: [38.97, 14.99], north: 58.6, size: [11700, 4500] },
  opo9545a1: { ra: '5 35 12.74', dec: `-5 23 11.11`, fov: [8.31, 9.98], north: -0.1, size: [4999, 5999] },
  potm2605a: { ra: '5 35 26.10', dec: `-5 6 38.12`, fov: [6.69, 3.93], north: -77.4, size: [12846, 7556] },
  potw1317a: { ra: '5 19 34.29', dec: `-69 2 5.86`, fov: [3.33, 1.62], north: -131.1, size: [3995, 1940] },
  potw1840a: { ra: '5 16 43.07', dec: `-69 39 23.27`, fov: [1.92, 1.89], north: 104.7, size: [2913, 2865] },
  potw2148a: { ra: '3 22 46.71', dec: `-37 5 58.37`, fov: [2.52, 2.57], north: -158.2, size: [3821, 3896] },
  weic2205a: { ra: '10 36 51.03', dec: `-58 37 12.06`, fov: [7.29, 4.22], north: -103.0, size: [14575, 8441] },
  weic2315b: { ra: '5 35 22.27', dec: `-5 24 29.63`, fov: [2.08, 2.31], north: 95.0, size: [4049, 4500] },
  weic2328a: { ra: '17 44 40.88', dec: `-29 26 51.58`, fov: [5.99, 2.27], north: -91.6, size: [5733, 2169] },
  weic2520a: { ra: '17 47 20.33', dec: `-28 23 52.00`, fov: [5.86, 2.54], north: -90.2, size: [11256, 4877] },
  weic2617a: { ra: '17 45 40.05', dec: `-29 0 28.05`, fov: [2.48, 1.8], north: -14.9, size: [4756, 3454] },
};

function sexagesimal(text: string, unit: number): number {
  const [head, minutes, seconds] = text.split(' ').map(Number) as [number, number, number];
  const sign = text.startsWith('-') ? -1 : 1;
  return sign * (Math.abs(head) + minutes / 60 + seconds / 3600) * unit;
}

/** Angle of a sky direction on the raster, in degrees counterclockwise from up. */
function rasterAngle(plane: TanPlane, toward: 'north' | 'east'): number {
  const [x, y] = [plane.width / 2, plane.height / 2];
  const [ra, dec] = plane.pixelToRadec(x, y);
  const basis = tangentBasis(ra, dec);
  const moved = plane.worldToPixel(normalize(add(basis.center, scale(basis[toward], 1e-6))))!;
  // Raster y grows down, so up is -y and left is -x.
  return (Math.atan2(-(moved[0] - x), -(moved[1] - y)) * 180) / Math.PI;
}

const records = data as EsaObservation[];

const wrap = (deg: number) => ((((deg + 180) % 360) + 360) % 360) - 180;

describe('the Hubble and Webb records', () => {
  test('cover the sixteen images once each, sorted by layer and then id', () => {
    expect(records.map((r) => r.archiveId).sort()).toEqual(Object.keys(PAGES).sort());
    const sorted = [...records].sort((a, b) => a.layer.localeCompare(b.layer) || a.id.localeCompare(b.id));
    expect(records.map((r) => r.id)).toEqual(sorted.map((r) => r.id));
  });

  for (const record of records) {
    const page = PAGES[record.archiveId]!;
    describe(record.id, () => {
      const plane = new TanPlane(record.wcs, record.width, record.height);

      test('has the id, link, license and pyramid the rules give it', () => {
        expect(record.id).toBe(`${record.layer}-${record.archiveId}`);
        expect(['hubble', 'webb']).toContain(record.layer);
        const site = record.layer === 'hubble' ? 'esahubble.org' : 'esawebb.org';
        expect(record.href).toBe(`https://${site}/images/${record.archiveId}/`);
        expect(record.license).toBe('CC BY 4.0');
        expect(record.credit.length).toBeGreaterThan(0);
        expect([record.width, record.height]).toEqual(page.size);
        expect(record.pyramid).toEqual({
          tileSize: 512,
          overlap: 1,
          format: 'webp',
          maxLevel: Math.ceil(Math.log2(Math.max(record.width, record.height))),
          minLevel: singleTileLevel(512),
        });
        expect(record.released).toMatch(/^\d{4}-\d{2}-\d{2}$/);
      });

      test('reads as plain American English', () => {
        expect(record.title.length).toBeLessThanOrEqual(32);
        expect(record.blurb.length).toBeLessThanOrEqual(160);
        for (const text of [record.title, record.blurb]) {
          expect(text).not.toMatch(/—/);
          expect(text).not.toMatch(/centre|colour|neighbour|ionised|programme|towards/i);
        }
      });

      test("puts the reference pixel at the position ESA's page states", () => {
        const [x, y] = [record.wcs.crpix[0] - 0.5, record.height + 0.5 - record.wcs.crpix[1]];
        const [ra, dec] = plane.pixelToRadec(x, y);
        const stated = radecToVec(sexagesimal(page.ra, 15), sexagesimal(page.dec, 1));
        // The page rounds right ascension to 0.01 s, which is 0.15 arcseconds.
        expect(separation(radecToVec(ra, dec), stated) / ARCSEC).toBeLessThan(0.2);
      });

      test("spans the field of view ESA's page states", () => {
        const arcmin = plane.pixelScale / DEG * 60;
        expect(Math.abs(record.width * arcmin - page.fov[0])).toBeLessThanOrEqual(0.006);
        expect(Math.abs(record.height * arcmin - page.fov[1])).toBeLessThanOrEqual(0.006);
      });

      test("turns north the way ESA's page states, and is not mirrored", () => {
        const north = rasterAngle(plane, 'north');
        expect(Math.abs(wrap(north - page.north))).toBeLessThanOrEqual(0.06);
        // On the sky seen from inside, east is a quarter turn counterclockwise from north.
        expect(Math.abs(wrap(rasterAngle(plane, 'east') - north - 90))).toBeLessThan(0.5);
        const [cd11, cd12, cd21, cd22] = record.wcs.cd;
        expect(cd11 * cd22 - cd12 * cd21).toBeLessThan(0);
      });
    });
  }
});
