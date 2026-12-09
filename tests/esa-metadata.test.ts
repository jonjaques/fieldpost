import { describe, expect, test } from 'bun:test';
import { cdFromScaleRotation } from '../shared/catalog';
import { pyramidFor } from '../scripts/cut-pyramid';
import {
  avmFromFeed,
  avmFromXmp,
  decodeBytesLiteral,
  findXmpPackets,
  formatWavelength,
  instrumentList,
  spatialDifferences,
  spectralLabels,
  tanWcsFromAvm,
  tidyWhitespace,
  tiffSize,
  type AvmSpatial,
} from '../scripts/esa-metadata';

// Shaped like the packet in weic2328a.tif: attribute tags, sequences, an empty note.
const XMP = `<x:xmpmeta xmlns:x="adobe:ns:meta/"><rdf:RDF><rdf:Description
   avm:Spatial.CoordinateFrame="ICRS" avm:Spatial.Equinox="J2000"
   avm:Spatial.Rotation="-91.57021004645" avm:Spatial.CoordsystemProjection="TAN" avm:Spatial.Quality="Full">
   <avm:Spatial.ReferenceValue><rdf:Seq><rdf:li>266.17032660119</rdf:li><rdf:li>-29.44766069844</rdf:li></rdf:Seq></avm:Spatial.ReferenceValue>
   <avm:Spatial.ReferenceDimension><rdf:Seq><rdf:li>5733.0</rdf:li><rdf:li>2169.0</rdf:li></rdf:Seq></avm:Spatial.ReferenceDimension>
   <avm:Spatial.ReferencePixel><rdf:Seq><rdf:li>2876.22489890461</rdf:li><rdf:li>1090.91449015667</rdf:li></rdf:Seq></avm:Spatial.ReferencePixel>
   <avm:Spatial.Scale><rdf:Seq><rdf:li>-1.741023e-05</rdf:li><rdf:li>1.741023e-05</rdf:li></rdf:Seq></avm:Spatial.Scale>
   <avm:Spatial.CDMatrix><rdf:Seq><rdf:li>0.00000047707</rdf:li><rdf:li>0.00001740369</rdf:li><rdf:li>0.00001740369</rdf:li><rdf:li>-0.00000047707</rdf:li></rdf:Seq></avm:Spatial.CDMatrix>
   <avm:Spatial.Notes><rdf:Alt><rdf:li xml:lang="x-default"/></rdf:Alt></avm:Spatial.Notes>
   <avm:Credit>Caf&#233; &amp; co</avm:Credit>
</rdf:Description></rdf:RDF></x:xmpmeta>`;

const SCALED: AvmSpatial = {
  referenceValue: [83.79, -5.41],
  referencePixel: [9000, 9000],
  referenceDimension: [18000, 18000],
  scale: [-2.78e-5, 2.78e-5],
  rotation: 30,
  projection: 'TAN',
  coordinateFrame: 'ICRS',
};

describe('decodeBytesLiteral', () => {
  test('turns the feed\'s Python bytes literals into UTF-8 text', () => {
    expect(decodeBytesLiteral("b'Hubble\\xe2\\x80\\x99s view'")).toBe('Hubble’s view');
    expect(decodeBytesLiteral('b"C.R. O\'Dell"')).toBe("C.R. O'Dell");
    expect(decodeBytesLiteral("b'F. Pei\\xc3\\x9fker'")).toBe('F. Peißker');
    expect(decodeBytesLiteral("b'a\\\\b \\'c\\''")).toBe("a\\b 'c'");
  });

  test('leaves other text alone', () => {
    expect(decodeBytesLiteral('ICRS')).toBe('ICRS');
  });
});

describe('AVM from XMP', () => {
  test('finds every packet in the bytes of a file', () => {
    const file = new TextEncoder().encode(`II*\0junk${XMP}more junk<x:xmpmeta>second</x:xmpmeta>`);
    const packets = findXmpPackets(file);
    expect(packets).toHaveLength(2);
    expect(packets[1]).toBe('<x:xmpmeta>second</x:xmpmeta>');
  });

  test('reads attribute and sequence tags, and an empty note as none', () => {
    const avm = avmFromXmp(XMP)!;
    expect(avm.referenceValue).toEqual([266.17032660119, -29.44766069844]);
    expect(avm.referencePixel).toEqual([2876.22489890461, 1090.91449015667]);
    expect(avm.referenceDimension).toEqual([5733, 2169]);
    expect(avm.scale).toEqual([-1.741023e-5, 1.741023e-5]);
    expect(avm.rotation).toBe(-91.57021004645);
    expect(avm.cdMatrix).toEqual([4.7707e-7, 1.740369e-5, 1.740369e-5, -4.7707e-7]);
    expect(avm.projection).toBe('TAN');
    expect(avm.notes).toBeUndefined();
  });

  test('reads a note with text', () => {
    const xml = '<avm:Spatial.Notes><rdf:Alt><rdf:li xml:lang="x-default">WCS info from NASA/Hubble</rdf:li></rdf:Alt></avm:Spatial.Notes>';
    expect(avmFromXmp(xml)!.notes).toBe('WCS info from NASA/Hubble');
  });

  test('gives null for a packet without Spatial tags', () => {
    expect(avmFromXmp('<x:xmpmeta><dc:title>x</dc:title></x:xmpmeta>')).toBeNull();
  });
});

describe('AVM from the feed', () => {
  const feed = {
    'Spatial.ReferenceValue': ['83.7905320053', '-5.41397796614'],
    'Spatial.ReferencePixel': ['9000.0', '9000.0'],
    'Spatial.ReferenceDimension': ['18000.0', '18000.0'],
    'Spatial.Scale': ['-2.78028143237e-05', '2.78028143237e-05'],
    'Spatial.Rotation': 0,
    'Spatial.CoordsystemProjection': 'TAN',
    'Spatial.CoordinateFrame': 'ICRS',
    'Spatial.Notes': "b'Data is calculated based on Simbad coordinates! '",
  };

  test('reads the same tags', () => {
    const avm = avmFromFeed(feed);
    expect(avm.referenceValue).toEqual([83.7905320053, -5.41397796614]);
    expect(avm.rotation).toBe(0);
    expect(avm.notes).toBe('Data is calculated based on Simbad coordinates!');
    expect(avm.cdMatrix).toBeUndefined();
  });

  test('treats empty lists as absent', () => {
    expect(avmFromFeed({ 'Spatial.ReferenceValue': [], 'Spatial.Rotation': null }).referenceValue).toBeUndefined();
  });
});

describe('spatialDifferences', () => {
  test('names the tags two readings disagree on', () => {
    expect(spatialDifferences(SCALED, { ...SCALED, rotation: 31 })).toEqual(['rotation']);
    expect(spatialDifferences(SCALED, { ...SCALED, scale: [2.78e-5, 2.78e-5] })).toEqual(['scale']);
  });

  test('does not count a tag only one reading has', () => {
    expect(spatialDifferences({ ...SCALED, cdMatrix: [1, 0, 0, 1] }, SCALED)).toEqual([]);
  });
});

describe('tanWcsFromAvm', () => {
  test('converts scale and rotation the way the catalog does', () => {
    expect(tanWcsFromAvm(SCALED, 18000, 18000)).toEqual({
      crval: [83.79, -5.41],
      crpix: [9000, 9000],
      cd: cdFromScaleRotation([-2.78e-5, 2.78e-5], 30),
    });
  });

  test('prefers a published CD matrix, which must agree with scale and rotation', () => {
    const avm = avmFromXmp(XMP)!;
    expect(tanWcsFromAvm(avm, 5733, 2169).cd).toEqual([4.7707e-7, 1.740369e-5, 1.740369e-5, -4.7707e-7]);
    expect(() => tanWcsFromAvm({ ...avm, rotation: 88.43 }, 5733, 2169)).toThrow(/disagrees/);
  });

  test('carries the tags over to a master of another size', () => {
    const wcs = tanWcsFromAvm(SCALED, 9000, 9000);
    // Pixel edges scale: the edge at 0.5 stays put and 9000.5 halves to 4500.5.
    expect(wcs.crpix).toEqual([4500.25, 4500.25]);
    const full = cdFromScaleRotation([-2.78e-5, 2.78e-5], 30);
    wcs.cd.forEach((v, i) => expect(v).toBeCloseTo(full[i]! * 2, 15));
  });

  test('refuses tags that cannot place the image', () => {
    expect(() => tanWcsFromAvm({ ...SCALED, projection: 'SIN' }, 18000, 18000)).toThrow(/not TAN/);
    expect(() => tanWcsFromAvm({ ...SCALED, referenceValue: undefined }, 18000, 18000)).toThrow(/reference/);
    expect(() => tanWcsFromAvm({ ...SCALED, rotation: undefined }, 18000, 18000)).toThrow(/scale and rotation/);
    expect(() => tanWcsFromAvm({ ...SCALED, coordinateFrame: 'GAL' }, 18000, 18000)).toThrow(/frame/);
  });
});

describe('tiffSize', () => {
  function tiff(little: boolean, width: number, height: number): Uint8Array {
    const bytes = new Uint8Array(64);
    const view = new DataView(bytes.buffer);
    bytes.set(little ? [0x49, 0x49] : [0x4d, 0x4d]);
    view.setUint16(2, 42, little);
    view.setUint32(4, 8, little);
    view.setUint16(8, 2, little);
    // ImageWidth as LONG, ImageLength as SHORT.
    view.setUint16(10, 256, little);
    view.setUint16(12, 4, little);
    view.setUint32(14, 1, little);
    view.setUint32(18, width, little);
    view.setUint16(22, 257, little);
    view.setUint16(24, 3, little);
    view.setUint32(26, 1, little);
    view.setUint16(30, height, little);
    return bytes;
  }

  test('reads both byte orders', () => {
    expect(tiffSize(tiff(true, 18000, 4500))).toEqual({ width: 18000, height: 4500 });
    expect(tiffSize(tiff(false, 70000, 12))).toEqual({ width: 70000, height: 12 });
  });

  test('refuses what is not a classic TIFF', () => {
    expect(() => tiffSize(new TextEncoder().encode('\x89PNG\r\n\x1a\n'))).toThrow(/not a TIFF/);
  });
});

describe('labels', () => {
  test('lists spectral bands as the ESA page does', () => {
    expect(spectralLabels(['B', '', 'H-alpha', null, 'B'], ['435', '', '658', '4440', '435'])).toEqual([
      'B 435 nm',
      'H-alpha 658 nm',
      '4.44 μm',
    ]);
    expect(spectralLabels(['Near-IR'], [''])).toEqual(['Near-IR']);
    expect(formatWavelength(2000)).toBe('2.0 μm');
    expect(formatWavelength(1870)).toBe('1.87 μm');
  });

  test('joins instruments in the order ESA lists them', () => {
    expect(instrumentList(['ACS', 'ACS'])).toBe('ACS');
    expect(instrumentList(['WFPC2', 'ACS', 'WFPC2'])).toBe('WFPC2 and ACS');
    expect(instrumentList(['A', 'B', 'C'])).toBe('A, B and C');
  });

  test('tidies whitespace without touching the words', () => {
    expect(tidyWhitespace('M. Robberto ( Space Telescope Science Institute/ESA) and the team ')).toBe(
      'M. Robberto (Space Telescope Science Institute/ESA) and the team',
    );
  });
});

describe('pyramidFor', () => {
  test('follows the catalog rule for levels', () => {
    expect(pyramidFor(18000, 18000, 512)).toEqual({ tileSize: 512, overlap: 1, format: 'webp', maxLevel: 15, minLevel: 9 });
    expect(pyramidFor(2913, 2865, 512).maxLevel).toBe(12);
    expect(pyramidFor(4096, 100, 512).maxLevel).toBe(12);
  });
});
