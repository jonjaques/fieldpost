import { cdFromScaleRotation, esaObservation, singleTileLevel, type CatalogImage, type EsaRecord } from '../shared/catalog';

/**
 * Made-up ESA records in the shape of esa-observations.json, for tests that
 * need observations to overlap whatever the real file holds. Each is a north-up
 * TAN image centered on `center` (ICRS degrees), `scale` arcseconds a pixel.
 */
export function esaRecord(
  layer: EsaRecord['layer'],
  archiveId: string,
  center: readonly [number, number],
  size: readonly [number, number],
  scale: number,
  rotation = 0,
): EsaRecord {
  const [width, height] = size;
  const degrees = scale / 3600;
  const host = layer === 'hubble' ? 'esahubble.org' : 'esawebb.org';
  return {
    id: `${layer}-${archiveId}`,
    layer,
    archiveId,
    title: `Test ${archiveId}`,
    blurb: 'A made-up image for the tests.',
    instrument: layer === 'hubble' ? 'ACS' : 'NIRCam',
    filters: ['F435W'],
    released: '2006-01-11',
    width,
    height,
    wcs: {
      crval: [center[0], center[1]],
      crpix: [width / 2 + 0.5, height / 2 + 0.5],
      cd: cdFromScaleRotation([-degrees, degrees], rotation),
    },
    pyramid: {
      tileSize: 512,
      overlap: 1,
      format: 'webp',
      maxLevel: Math.ceil(Math.log2(Math.max(width, height))),
      minLevel: singleTileLevel(512),
    },
    credit: `ESA/${layer === 'hubble' ? 'Hubble' : 'Webb'} & NASA, Test Team`,
    license: 'CC BY 4.0',
    href: `https://${host}/images/${archiveId}/`,
  };
}

/** The same, as a catalog observation. */
export function esaImage(...args: Parameters<typeof esaRecord>): CatalogImage {
  return esaObservation(esaRecord(...args));
}
