/**
 * Reading what ESA publishes about a Hubble or Webb image: the AVM
 * (Astronomy Visualization Metadata) tags, from the XMP packet inside the
 * master or from the archive's JSON feed, and the master's pixel size.
 *
 * Pure functions with no file or network access, so the tests can run them.
 * scripts/esa-images.ts does the downloading and writing.
 */
import { cdFromScaleRotation, type TanWcs } from '../shared/catalog';

/** The AVM Spatial tags Fieldpost uses. Absent tags are undefined. */
export interface AvmSpatial {
  referenceValue?: [number, number];
  referencePixel?: [number, number];
  referenceDimension?: [number, number];
  scale?: [number, number];
  rotation?: number;
  /** [CD1_1, CD1_2, CD2_1, CD2_2], published by few images. Wins over scale and rotation. */
  cdMatrix?: [number, number, number, number];
  projection?: string;
  coordinateFrame?: string;
  equinox?: string;
  quality?: string;
  notes?: string;
}

/**
 * ESA's JSON feed writes text fields as Python bytes literals, such as
 * b'Hubble\xe2\x80\x99s view'. Returns the UTF-8 text. Values that are not
 * bytes literals come back unchanged.
 */
export function decodeBytesLiteral(value: string): string {
  const match = /^b(['"])([\s\S]*)\1$/.exec(value);
  if (!match) return value;
  const body = match[2]!;
  const bytes: number[] = [];
  const simple: Record<string, number> = { '\\': 0x5c, "'": 0x27, '"': 0x22, n: 0x0a, r: 0x0d, t: 0x09 };
  for (let i = 0; i < body.length; i++) {
    const ch = body[i]!;
    if (ch === '\\' && i + 1 < body.length) {
      const next = body[i + 1]!;
      if (next === 'x' && /^[0-9a-fA-F]{2}$/.test(body.slice(i + 2, i + 4))) {
        bytes.push(parseInt(body.slice(i + 2, i + 4), 16));
        i += 3;
        continue;
      }
      if (next in simple) {
        bytes.push(simple[next]!);
        i += 1;
        continue;
      }
    }
    // Python escapes every non-ASCII byte, so anything left is ASCII.
    bytes.push(ch.charCodeAt(0));
  }
  return new TextDecoder('utf-8', { fatal: true }).decode(new Uint8Array(bytes));
}

/** Every XMP packet in a file, decoded as UTF-8, in file order. */
export function findXmpPackets(data: Uint8Array): string[] {
  // Search the bytes rather than one huge string: a master runs to 600 MB.
  const bytes = Buffer.from(data.buffer, data.byteOffset, data.byteLength);
  const close = '</x:xmpmeta>';
  const packets: string[] = [];
  let at = 0;
  for (;;) {
    const start = bytes.indexOf('<x:xmpmeta', at, 'latin1');
    if (start < 0) break;
    const end = bytes.indexOf(close, start, 'latin1');
    if (end < 0) break;
    packets.push(bytes.subarray(start, end + close.length).toString('utf8'));
    at = end;
  }
  return packets;
}

/** The AVM Spatial tags in one XMP packet, or null when it has none. */
export function avmFromXmp(text: string): AvmSpatial | null {
  const tags = new Map<string, string[]>();
  for (const m of text.matchAll(/avm:Spatial\.(\w+)="([^"]*)"/g)) tags.set(m[1]!, [unescapeXml(m[2]!)]);
  for (const m of text.matchAll(/<avm:Spatial\.(\w+)>([\s\S]*?)<\/avm:Spatial\.\1>/g)) {
    const body = m[2]!;
    // An empty item is written <rdf:li/>, with or without attributes.
    const items = [...body.matchAll(/<rdf:li(?:\s[^>]*?)?(?:\/>|>([\s\S]*?)<\/rdf:li>)/g)].map((li) => unescapeXml((li[1] ?? '').trim()));
    tags.set(m[1]!, /<rdf:(?:Seq|Bag|Alt)\b/.test(body) ? items : [unescapeXml(body.trim())]);
  }
  if (tags.size === 0) return null;
  return spatialFrom((name) => tags.get(name));
}

/** The AVM Spatial tags in an ESA JSON feed entry (https://esahubble.org/images/<id>/api/json/). */
export function avmFromFeed(entry: Record<string, unknown>): AvmSpatial {
  return spatialFrom((name) => {
    const value = entry[`Spatial.${name}`];
    if (value === null || value === undefined) return undefined;
    const list = Array.isArray(value) ? value : [value];
    return list.map((item) => (item === null ? '' : decodeBytesLiteral(String(item))));
  });
}

function spatialFrom(get: (name: string) => string[] | undefined): AvmSpatial {
  const pair = (name: string): [number, number] | undefined => {
    const v = numbers(get(name));
    return v && v.length === 2 ? [v[0]!, v[1]!] : undefined;
  };
  const text = (name: string): string | undefined => {
    const v = get(name)?.join(' ').trim();
    return v ? v : undefined;
  };
  const cd = numbers(get('CDMatrix'));
  const rotation = numbers(get('Rotation'));
  return {
    referenceValue: pair('ReferenceValue'),
    referencePixel: pair('ReferencePixel'),
    referenceDimension: pair('ReferenceDimension'),
    scale: pair('Scale'),
    rotation: rotation && rotation.length === 1 ? rotation[0] : undefined,
    cdMatrix: cd && cd.length === 4 ? [cd[0]!, cd[1]!, cd[2]!, cd[3]!] : undefined,
    projection: text('CoordsystemProjection'),
    coordinateFrame: text('CoordinateFrame'),
    equinox: text('Equinox'),
    quality: text('Quality'),
    notes: text('Notes'),
  };
}

function numbers(values: string[] | undefined): number[] | undefined {
  if (!values || values.length === 0 || values.some((v) => v.trim() === '')) return undefined;
  const parsed = values.map(Number);
  return parsed.every(Number.isFinite) ? parsed : undefined;
}

function unescapeXml(value: string): string {
  return value
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, '&');
}

/**
 * Names of the Spatial tags on which two readings disagree. A tag only one
 * reading has is not a disagreement: the feed leaves out Spatial.CDMatrix.
 * Numbers are equal when they agree to 1 part in 10^9.
 */
export function spatialDifferences(a: AvmSpatial, b: AvmSpatial): string[] {
  const near = (x: number, y: number) => Math.abs(x - y) <= 1e-9 * Math.max(1, Math.abs(x), Math.abs(y));
  const differs = (x: number[] | number | undefined, y: number[] | number | undefined): boolean => {
    if (x === undefined || y === undefined) return false;
    const xs = [x].flat();
    const ys = [y].flat();
    return xs.length !== ys.length || xs.some((v, i) => !near(v, ys[i]!));
  };
  const keys = ['referenceValue', 'referencePixel', 'referenceDimension', 'scale', 'rotation', 'cdMatrix'] as const;
  return keys.filter((key) => differs(a[key], b[key]));
}

/**
 * The TAN projection an image's AVM describes, on the pixel grid of a master
 * of the given size. Throws when the tags cannot place the image.
 *
 * AVM pixel coordinates follow FITS: 1-based, measured from the bottom-left,
 * as TanWcs does. The CD matrix is Spatial.CDMatrix when published, else
 * Spatial.Scale and Spatial.Rotation in the FITS CDELT and CROTA2 sense, the
 * same conversion the catalog applies to NASA's AVM for Abell 3128. When the
 * master is not the size the tags were written for (Spatial.ReferenceDimension),
 * the reference pixel and the scale are carried over to the master's grid.
 */
export function tanWcsFromAvm(avm: AvmSpatial, width: number, height: number): TanWcs {
  if (avm.projection !== 'TAN') throw new Error(`projection is ${avm.projection ?? 'missing'}, not TAN`);
  // ICRS and FK5 at J2000 agree to well under the accepted few arcseconds.
  const frame = avm.coordinateFrame ?? 'ICRS';
  if (frame !== 'ICRS' && !(frame === 'FK5' && (avm.equinox ?? 'J2000') === 'J2000')) {
    throw new Error(`coordinate frame is ${frame} ${avm.equinox ?? ''}, not ICRS or FK5 J2000`);
  }
  if (!avm.referenceValue || !avm.referencePixel) throw new Error('no reference value or reference pixel');
  const fromScale = avm.scale && avm.rotation !== undefined ? cdFromScaleRotation(avm.scale, avm.rotation) : undefined;
  const cd = avm.cdMatrix ?? fromScale;
  if (!cd) throw new Error('neither a CD matrix nor a scale and rotation');
  if (avm.cdMatrix && fromScale) {
    // Both published: they must describe the same grid. The CD matrix is
    // often rounded to five digits, so allow 1 part in 1,000 of the scale.
    const size = Math.hypot(fromScale[0], fromScale[1]);
    if (avm.cdMatrix.some((v, i) => Math.abs(v - fromScale[i]!) > 1e-3 * size)) {
      throw new Error('Spatial.CDMatrix disagrees with Spatial.Scale and Spatial.Rotation');
    }
  }
  if (cd[0] * cd[3] - cd[1] * cd[2] === 0) throw new Error('the CD matrix is singular');

  const [refWidth, refHeight] = avm.referenceDimension ?? [width, height];
  const sx = width / refWidth;
  const sy = height / refHeight;
  // Scale about pixel edges, not centers: FITS pixel n spans n - 0.5 to n + 0.5.
  const crpix: [number, number] = [
    (avm.referencePixel[0] - 0.5) * sx + 0.5,
    (avm.referencePixel[1] - 0.5) * sy + 0.5,
  ];
  return {
    crval: [avm.referenceValue[0], avm.referenceValue[1]],
    crpix,
    cd: sx === 1 && sy === 1 ? cd : [cd[0] / sx, cd[1] / sy, cd[2] / sx, cd[3] / sy],
  };
}

/** Pixel size of a TIFF, read from its first image directory. Throws on anything else. */
export function tiffSize(head: Uint8Array): { width: number; height: number } {
  const view = new DataView(head.buffer, head.byteOffset, head.byteLength);
  const order = String.fromCharCode(head[0]!, head[1]!);
  if (order !== 'II' && order !== 'MM') throw new Error('not a TIFF');
  const little = order === 'II';
  const magic = view.getUint16(2, little);
  if (magic !== 42) throw new Error(magic === 43 ? 'BigTIFF is not supported' : 'not a TIFF');
  const ifd = view.getUint32(4, little);
  if (ifd + 2 > head.byteLength) throw new Error('the first image directory is past the bytes read');
  const count = view.getUint16(ifd, little);
  let width: number | undefined;
  let height: number | undefined;
  for (let i = 0; i < count; i++) {
    const entry = ifd + 2 + i * 12;
    if (entry + 12 > head.byteLength) throw new Error('the first image directory is past the bytes read');
    const tag = view.getUint16(entry, little);
    const type = view.getUint16(entry + 2, little);
    // SHORT (3) or LONG (4), stored in the entry itself.
    const value = type === 3 ? view.getUint16(entry + 8, little) : view.getUint32(entry + 8, little);
    if (tag === 256) width = value;
    if (tag === 257) height = value;
  }
  if (!width || !height) throw new Error('no image width or height tag');
  return { width, height };
}

/**
 * ESA's spectral tags as short labels, as the image page lists them: the
 * band name when there is one, then the central wavelength. Empty entries
 * are skipped and repeats kept once. ESA does not publish filter names such
 * as F435W for these images, so none are made up here.
 */
export function spectralLabels(bandpasses: (string | null)[], wavelengthsNm: (string | null)[]): string[] {
  const labels: string[] = [];
  for (let i = 0; i < Math.max(bandpasses.length, wavelengthsNm.length); i++) {
    const band = (bandpasses[i] ?? '').trim();
    const nm = Number(wavelengthsNm[i] ?? '');
    const wavelength = wavelengthsNm[i] && Number.isFinite(nm) && nm > 0 ? formatWavelength(nm) : '';
    const label = [band, wavelength].filter(Boolean).join(' ');
    if (label && !labels.includes(label)) labels.push(label);
  }
  return labels;
}

/** Nanometers below 1,000 nm, micrometers from there, as ESA's pages print them. */
export function formatWavelength(nm: number): string {
  if (nm < 1000) return `${Math.round(nm)} nm`;
  const um = nm / 1000;
  return `${um % 1 === 0 ? um.toFixed(1) : String(Number(um.toFixed(3)))} μm`;
}

/** Instruments in the order ESA lists them, each once: "ACS", "ACS and WFC3", "A, B and C". */
export function instrumentList(instruments: (string | null)[]): string {
  const unique = [...new Set(instruments.map((name) => (name ?? '').trim()).filter(Boolean))];
  if (unique.length <= 1) return unique[0] ?? '';
  return `${unique.slice(0, -1).join(', ')} and ${unique.at(-1)}`;
}

/**
 * ESA's text with its whitespace tidied and nothing else changed: runs of
 * spaces, line breaks and no-break spaces become one space, and the space the
 * archive leaves inside parentheses where a link used to be is dropped.
 * Spelling and wording stay exactly as published.
 */
export function tidyWhitespace(text: string): string {
  return text
    .replace(/[\s ]+/g, ' ')
    .replace(/\( /g, '(')
    .replace(/ \)/g, ')')
    .trim();
}
