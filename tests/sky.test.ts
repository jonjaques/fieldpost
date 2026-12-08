import { describe, expect, test } from 'bun:test';
import { ABOUT, viewTitle } from '../shared/brand';
import { CATALOG, CATALOG_BY_ID } from '../shared/catalog';
import { DEFAULT_LINK_FOV, isHomeView, largeEnoughToSelect, linkView, parseViewParams } from '../shared/view-query';
import { ARCSEC, DEG, formatRa, galacticToVec, radecToVec, separation, vecToGalactic, vecToRadec } from '../src/sky/coords';
import { childTiles, faceToVec, tileContaining, tileFromIndex, tilePoint } from '../src/sky/healpix';
import { TanPlane } from '../src/sky/wcs';
import { SkyEngine } from '../src/viewer/engine';
import { DEFAULT_SURVEY_ID, surveyById } from '../src/viewer/surveys';
import { SkyView, wrapDegrees } from '../src/viewer/view';
import { parseUrl } from '../src/app/url-state';
import { imageAt, pageMeta } from '../worker/meta';

function plane(id: string): TanPlane {
  const image = CATALOG_BY_ID.get(id)!;
  return new TanPlane(image.wcs, image.width, image.height);
}

/** Position of a sky object inside an image, as fractions of width and height from the top-left. */
function locate(id: string, raDeg: number, decDeg: number): [number, number] {
  const p = plane(id);
  const pixel = p.worldToPixel(radecToVec(raDeg, decDeg))!;
  return [pixel[0] / p.width, pixel[1] / p.height];
}

describe('coords', () => {
  test('round trip', () => {
    for (const [ra, dec] of [[0, 0], [83.82, -5.39], [266.4168, -29.0078], [359.9, 89], [180, -89.5]] as const) {
      const [ra2, dec2] = vecToRadec(radecToVec(ra, dec));
      expect(ra2).toBeCloseTo(ra, 9);
      expect(dec2).toBeCloseTo(dec, 9);
    }
  });
  test('north is +Y and east is to the left of a north-up view', () => {
    expect(radecToVec(0, 90)[1]).toBeCloseTo(1, 12);
    // Looking toward RA 0 (+Z) with +Y up, screen-right is -X. Increasing RA moves toward +X, i.e. left.
    expect(radecToVec(1, 0)[0]).toBeGreaterThan(0);
  });
  test('right ascension is written in hours and wraps at 24', () => {
    expect(formatRa(83.8221)).toBe('05h 35m 17.3s');
    // A hair short of a full turn rounds up to 24h exactly, which is 00h.
    expect(formatRa(359.9999, 1)).toBe('00h 00m 00.0s');
    expect(formatRa(359.999, 0)).toBe('00h 00m 00s');
  });
});

describe('TAN placement of the Roman images', () => {
  test('reference pixel maps to the reference value', () => {
    for (const image of CATALOG_BY_ID.values()) {
      const p = new TanPlane(image.wcs, image.width, image.height);
      const [ra, dec] = p.pixelToRadec(image.wcs.crpix[0] - 0.5, image.height + 0.5 - image.wcs.crpix[1]);
      expect(ra).toBeCloseTo(image.wcs.crval[0], 9);
      expect(dec).toBeCloseTo(image.wcs.crval[1], 9);
    }
  });
  test('pixel -> sky -> pixel round trip is sub-millipixel', () => {
    for (const image of CATALOG_BY_ID.values()) {
      const p = new TanPlane(image.wcs, image.width, image.height);
      for (const [x, y] of [[0, 0], [image.width, image.height], [1234.5, 6789.25], [image.width / 2, image.height / 2]] as const) {
        const back = p.worldToPixel(p.pixelToWorld(x, y))!;
        expect(Math.abs(back[0] - x)).toBeLessThan(1e-3);
        expect(Math.abs(back[1] - y)).toBeLessThan(1e-3);
      }
    }
  });
  test('pixel scale is the WFI 0.11 arcsec', () => {
    for (const id of ['galactic-center', 'orion', 'carina', 'lmc', 'fornax-a']) {
      expect(plane(id).pixelScale / ARCSEC).toBeCloseTo(0.11, 4);
    }
    expect(plane('abell-3128').pixelScale / ARCSEC).toBeCloseTo(0.1088, 3);
  });
  test('known objects land where NASA describes them', () => {
    // Sgr A* sits near the middle of the Milky Way core mosaic.
    const sgrA = locate('galactic-center', 266.4168, -29.0078);
    expect(sgrA[0]).toBeGreaterThan(0.3); expect(sgrA[0]).toBeLessThan(0.7);
    expect(sgrA[1]).toBeGreaterThan(0.3); expect(sgrA[1]).toBeLessThan(0.7);
    // NGC 3293, the Little Jewel Box, is "in the lower-right portion" of the Carina image.
    const ngc3293 = locate('carina', 158.9625, -58.2306);
    expect(ngc3293[0]).toBeGreaterThan(0.6); expect(ngc3293[1]).toBeGreaterThan(0.6);
    // Gum 31 / NGC 3324 is "near the center".
    const gum31 = locate('carina', 159.325, -58.633);
    expect(Math.abs(gum31[0] - 0.5)).toBeLessThan(0.2); expect(Math.abs(gum31[1] - 0.5)).toBeLessThan(0.2);
    // Fornax A (NGC 1316) is "in the middle", NGC 1317 "just left of center".
    const ngc1316 = locate('fornax-a', 50.6738, -37.2082);
    const ngc1317 = locate('fornax-a', 50.6845, -37.1036);
    expect(Math.abs(ngc1316[0] - 0.5)).toBeLessThan(0.15); expect(Math.abs(ngc1316[1] - 0.5)).toBeLessThan(0.15);
    expect(ngc1317[0]).toBeLessThan(ngc1316[0]);
    // The Trapezium is inside the Orion mosaic, and so is M43 to its north.
    const trapezium = locate('orion', 83.8186, -5.3897);
    for (const f of trapezium) { expect(f).toBeGreaterThan(0.1); expect(f).toBeLessThan(0.9); }
    console.log({ sgrA, ngc3293, gum31, ngc1316, ngc1317, trapezium, abell: locate('abell-3128', 52.46, -52.58), lmcN119: locate('lmc', 79.67, -69.23) });
  });
});

describe('healpix', () => {
  test('face 4 is centered on RA 0, Dec 0', () => {
    const v = faceToVec(4, 0.5, 0.5);
    expect(separation(v, radecToVec(0, 0))).toBeLessThan(1e-12);
  });
  test('direction -> tile -> direction round trip', () => {
    for (const [ra, dec] of [[0.3, 0.2], [83.82, -5.39], [266.4, -29], [80.1, -69.5], [37.95, 89.26], [200, 41.9], [300, -41.7], [10, 75], [359.99, -88]] as const) {
      const v = radecToVec(ra, dec);
      for (const order of [0, 3, 7, 11]) {
        const { tile, fx, fy } = tileContaining(order, v);
        expect(separation(tilePoint(tile, fx, fy), v)).toBeLessThan(1e-9);
        expect(tileFromIndex(order, tile.ipix)).toEqual(tile);
      }
    }
  });
  test('children tile their parent', () => {
    const parent = tileContaining(4, radecToVec(83.82, -5.39)).tile;
    const kids = childTiles(parent);
    expect(kids.map((k) => k.ipix).sort((a, b) => a - b)).toEqual([0, 1, 2, 3].map((i) => parent.ipix * 4 + i));
    expect(separation(tilePoint(kids[0]!, 1, 1), tilePoint(parent, 0.5, 0.5))).toBeLessThan(1e-12);
  });
  test('12 * 4^order tiles of equal area cover the sphere', () => {
    // Monte Carlo: every tile at order 1 should receive ~1/48 of uniformly random directions.
    const counts = new Array(48).fill(0);
    let seed = 12345;
    const rnd = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 2 ** 32);
    const n = 200000;
    for (let i = 0; i < n; i++) {
      const z = 2 * rnd() - 1, phi = 2 * Math.PI * rnd(), s = Math.sqrt(1 - z * z);
      counts[tileContaining(1, [s * Math.sin(phi), z, s * Math.cos(phi)]).tile.ipix]++;
    }
    for (const c of counts) expect(Math.abs(c / n - 1 / 48)).toBeLessThan(0.003);
  });
});

describe('galactic frame', () => {
  test('landmarks sit at their catalog positions', () => {
    // Galactic center, north galactic pole, and the longitude of the north celestial pole (IAU 1958, J2000).
    const [gcRa, gcDec] = vecToRadec(galacticToVec(0, 0));
    expect(gcRa).toBeCloseTo(266.40499, 4);
    expect(gcDec).toBeCloseTo(-28.93617, 4);
    const [ngpRa, ngpDec] = vecToRadec(galacticToVec(0, 90));
    expect(ngpRa).toBeCloseTo(192.85948, 4);
    expect(ngpDec).toBeCloseTo(27.12825, 4);
    expect(vecToGalactic(radecToVec(0, 90))[0]).toBeCloseTo(122.93192, 4);
  });
  test('round trip', () => {
    for (const [lon, lat] of [[0, 0], [286.3, -0.07], [209.05, -19.36], [123.4, 77.7], [359.99, -88]] as const) {
      const [lon2, lat2] = vecToGalactic(galacticToVec(lon, lat));
      // Compare around the circle: longitude 0 may come back as 360 minus a rounding error.
      expect(Math.abs(wrapDegrees(lon2 - lon))).toBeLessThan(1e-9);
      expect(lat2).toBeCloseTo(lat, 9);
    }
  });
  test('the Roman fields along the Milky Way lie in the plane', () => {
    expect(Math.abs(vecToGalactic(plane('galactic-center').bounds().center)[1])).toBeLessThan(1);
    expect(Math.abs(vecToGalactic(plane('carina').bounds().center)[1])).toBeLessThan(1);
  });
});

describe('SkyView', () => {
  function view(lon: number, lat: number, fov: number, width = 1440, height = 900): SkyView {
    const v = new SkyView();
    v.resize(width, height);
    v.setGalactic(lon, lat, fov);
    return v;
  }

  test('galactic north is up and longitude increases to the left', () => {
    const v = view(283, -22, 60);
    const center = v.worldToScreen(galacticToVec(283, -22))!;
    expect(center[0]).toBeCloseTo(720, 6);
    expect(center[1]).toBeCloseTo(450, 6);
    const north = v.worldToScreen(galacticToVec(283, -12))!;
    expect(north[0]).toBeCloseTo(720, 6);
    expect(north[1]).toBeLessThan(450);
    expect(v.worldToScreen(galacticToVec(293, -22))![0]).toBeLessThan(720);
  });

  test('the galactic plane runs level through the center of a view aimed at it', () => {
    const v = view(300, 0, 100);
    for (const lon of [250, 280, 320, 350]) expect(v.worldToScreen(galacticToVec(lon, 0))![1]).toBeCloseTo(450, 6);
  });

  test('fov is the angle across the shorter side', () => {
    for (const fov of [0.01, 3, 60, 130]) {
      const v = view(40, 10, fov);
      const top = v.screenToWorld(720, 0);
      const bottom = v.screenToWorld(720, 900);
      expect(separation(top, bottom) / DEG).toBeCloseTo(fov, 7);
    }
  });

  test('screen -> sky -> screen round trip', () => {
    for (const fov of [0.004, 1.5, 96, 150]) {
      const v = view(209, -19, fov);
      for (const [x, y] of [[0, 0], [1440, 900], [720, 450], [100.25, 840.5]] as const) {
        const back = v.worldToScreen(v.screenToWorld(x, y))!;
        expect(back[0]).toBeCloseTo(x, 5);
        expect(back[1]).toBeCloseTo(y, 5);
      }
    }
  });

  test('equatorial and galactic descriptions of the center agree', () => {
    const v = new SkyView();
    v.set({ ra: 83.8221, dec: -5.3911 });
    const [lon, lat] = vecToGalactic(radecToVec(83.8221, -5.3911));
    expect(v.lon).toBeCloseTo(lon, 9);
    expect(v.lat).toBeCloseTo(lat, 9);
    expect(v.ra).toBeCloseTo(83.8221, 9);
    expect(v.dec).toBeCloseTo(-5.3911, 9);
  });

  test('a grabbed point lands exactly under the pointer', () => {
    const acrossTheScreen = [
      [720, 450, 900, 300],
      [200, 700, 1300, 120],
      [1400, 50, 30, 880],
      [725, 718, 725, 718],
    ] as const;
    // In a very wide view a corner-to-corner drag asks for more than a level
    // horizon allows (see the next test), so stay nearer the middle there.
    const nearTheMiddle = [
      [720, 450, 900, 300],
      [600, 520, 860, 400],
      [725, 718, 640, 650],
    ] as const;
    for (const [fov, drags] of [[0.02, acrossTheScreen], [2, acrossTheScreen], [40, acrossTheScreen], [130, nearTheMiddle]] as const) {
      const v = view(283, -22, fov);
      for (const [fromX, fromY, toX, toY] of drags) {
        v.setGalactic(283, -22, fov);
        const anchor = v.screenToWorld(fromX, fromY);
        v.panToKeep(anchor, toX, toY);
        const at = v.worldToScreen(anchor)!;
        expect(at[0]).toBeCloseTo(toX, 6);
        expect(at[1]).toBeCloseTo(toY, 6);
      }
    }
  });

  test('an impossible drag follows as far as a level horizon allows, without jumping', () => {
    // A point low in a 130° view cannot be carried to the far top corner: no
    // pitch puts it that high on a ray that far to the side. The view should
    // track the pointer's direction and change smoothly along the way.
    const v = view(283, -22, 130);
    const anchor = v.screenToWorld(200, 700);
    let previous = [v.lon, v.lat];
    for (let i = 1; i <= 100; i++) {
      v.panToKeep(anchor, 200 + 11 * i, 700 - 5.8 * i);
      expect(Number.isFinite(v.lon) && Number.isFinite(v.lat)).toBe(true);
      expect(Math.abs(wrapDegrees(v.lon - previous[0]!))).toBeLessThan(6);
      expect(Math.abs(v.lat - previous[1]!)).toBeLessThan(6);
      previous = [v.lon, v.lat];
    }
    // Sideways it still lines up, even though it cannot reach the pointer's height.
    expect(v.worldToScreen(anchor)![1]).toBeGreaterThan(120);
  });

  test('zooming about a point keeps it in place', () => {
    const v = view(283, -22, 130);
    const anchor = v.screenToWorld(725, 718);
    for (const fov of [90, 20, 1, 0.01]) {
      v.setGalactic(v.lon, v.lat, fov);
      v.panToKeep(anchor, 725, 718);
      const at = v.worldToScreen(anchor)!;
      expect(at[0]).toBeCloseTo(725, 5);
      expect(at[1]).toBeCloseTo(718, 5);
    }
  });

  test('a drag that would carry the view over a pole stops at the pole', () => {
    const v = view(283, -80, 60);
    v.panToKeep(v.screenToWorld(720, 450), 720, 50);
    expect(v.lat).toBeGreaterThanOrEqual(-89.5);
    expect(Number.isFinite(v.lon)).toBe(true);
  });

  test('the opening view holds all six fields on a landscape screen', () => {
    const v = view(290, -22, 130);
    for (const id of ['galactic-center', 'orion', 'carina', 'lmc', 'fornax-a', 'abell-3128']) {
      const at = v.worldToScreen(plane(id).bounds().center)!;
      expect(at[0]).toBeGreaterThan(40);
      expect(at[0]).toBeLessThan(1400);
      expect(at[1]).toBeGreaterThan(40);
      expect(at[1]).toBeLessThan(860);
    }
  });
});

describe('link previews', () => {
  /** The address of a view centered on an image's middle pixel. */
  function centeredOn(id: string, fov: number): URLSearchParams {
    const p = plane(id);
    const [ra, dec] = vecToRadec(p.pixelToWorld(p.width / 2, p.height / 2));
    return new URLSearchParams({ ra: String(ra), dec: String(dec), fov: String(fov) });
  }

  test('a bare address is the home view', () => {
    expect(pageMeta(new URLSearchParams()).title).toBe('Fieldpost · Roman sky atlas');
    expect(pageMeta(new URLSearchParams('bg=dss2')).description).toBe(ABOUT);
  });

  test('a view centered inside an image is titled after it', () => {
    const meta = pageMeta(centeredOn('orion', 0.5));
    expect(meta.title).toBe('Orion Nebula · Fieldpost');
    expect(meta.description).toStartWith('RA 05h 3');
    expect(meta.description).toContain('field 30′');
  });

  test('a view between the images gets the untargeted title', () => {
    const meta = pageMeta(new URLSearchParams('ra=10&dec=40&fov=20'));
    expect(meta.title).toBe('A sky view · Fieldpost');
    expect(meta.description).toBe(`RA 00h 40m 00s, Dec +40° 00′ 00″, field 20°. ${ABOUT}`);
  });

  test('a wide view centered on a speck of an image is not titled after it', () => {
    // The phone home view is about this wide, and its center lands in Carina.
    expect(pageMeta(centeredOn('carina', 108)).title).toBe('A sky view · Fieldpost');
    expect(pageMeta(centeredOn('carina', 8)).title).toBe('Carina Nebula Complex · Fieldpost');
  });

  test('a link with no field is titled at the width the client opens it at', () => {
    // The client opens it at DEFAULT_LINK_FOV, where Orion is a speck.
    const orion = CATALOG_BY_ID.get('orion')!;
    const [ra, dec] = vecToRadec(plane('orion').pixelToWorld(orion.width / 2, orion.height / 2));
    expect(pageMeta(new URLSearchParams(`ra=${ra}&dec=${dec}`)).title).toBe('A sky view · Fieldpost');
    expect(linkView({ ra, dec })).toEqual({ ra, dec, fov: DEFAULT_LINK_FOV });
    expect(linkView({ ra, dec, fov: 2 })).toEqual({ ra, dec, fov: 2 });
  });

  test('every image can be found from its own middle', () => {
    for (const image of CATALOG) {
      const [ra, dec] = vecToRadec(plane(image.id).pixelToWorld(image.width / 2, image.height / 2));
      expect(imageAt(ra, dec)?.id).toBe(image.id);
    }
  });

  test('the client and the Worker read an address the same way', () => {
    expect(parseUrl('?ra=83.8&dec=-5.39&fov=0.25&bg=dss2')).toEqual({
      view: { ra: 83.8, dec: -5.39, fov: 0.25 },
      surveyId: 'dss2',
    });
    expect(isHomeView(parseViewParams(new URLSearchParams('bg=gaia')))).toBe(true);
    expect(viewTitle(false, null)).toBe('A sky view · Fieldpost');
  });
});

describe('the selected observation', () => {
  function engineAt(width: number, height: number): SkyEngine {
    const engine = new SkyEngine(surveyById(DEFAULT_SURVEY_ID));
    engine.resize(width, height);
    return engine;
  }

  test('the home view is in no observation, on a phone or a desktop', () => {
    for (const [width, height] of [[390, 844], [1440, 900], [360, 640]] as const) {
      const engine = engineAt(width, height);
      engine.view.set(engine.homeView({ top: 48, right: 72, bottom: 96, left: 72 }));
      expect(engine.activeImage()).toBeNull();
      expect(engine.snapshot(1)).toMatchObject({ activeImageId: null, nativeScale: null });
    }
  });

  test('flying to an observation selects it', () => {
    const engine = engineAt(390, 844);
    for (const image of CATALOG) {
      engine.view.set(engine.viewForImage(image.id)!);
      expect(engine.activeImage()?.image.id).toBe(image.id);
    }
  });

  test('restoring a shared camera restores its selection', () => {
    const engine = engineAt(1440, 900);
    engine.view.set(parseUrl('?ra=83.82&dec=-5.39&fov=0.5').view);
    expect(engine.snapshot(1).activeImageId).toBe('orion');
    // The client and the link preview agree on the same address.
    expect(imageAt(83.82, -5.39, 0.5)?.id).toBe('orion');
  });

  test('an image counts once its radius spans 8% of the short side', () => {
    const radius = 1 * DEG;
    // Small angles: the share is about radius / fov.
    expect(largeEnoughToSelect(radius, 12)).toBe(true);
    expect(largeEnoughToSelect(radius, 13)).toBe(false);
    // The share depends on the field alone, so the same link selects the same image on any screen.
    expect(largeEnoughToSelect(radius, 150)).toBe(false);
  });
});
