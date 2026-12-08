#!/usr/bin/env bun
/**
 * Re-sets the outlined "Fieldpost" wordmark in public/brand/lockup-*.svg with
 * hand-kerned spacing. Only the wordmark path changes; the stamp, the colors
 * and the 241 × 50 viewBox stay as the brand kit shipped them.
 *
 *   bun scripts/wordmark.mjs <dejavu ttf dir>
 *
 * The wordmark is DejaVu Serif Italic at 44 px on a baseline at y = 38,
 * starting at x = 44 (public/brand/notices.txt). Pass the ttf/ folder of the
 * DejaVu 2.37 release; the fonts are not in the repo.
 *
 * The letters are placed by their advance widths plus the table below, with
 * no font kerning. Unkerned, "dp" is visibly loose and "po" and "os" are
 * tight. Each adjustment brings the pair's mean gap across the x-height band
 * to about 7.2 px at 44 px, measured with open sides counted no deeper than
 * 0.12 em. Round pairs sit a little tighter (6.8 px), and F-i tucks the i's
 * dot under the F's arm. The word ends where the brand kit's did, about
 * x = 239, inside the 241-wide viewBox.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import opentype from 'opentype.js';

const ROOT = fileURLToPath(new URL('..', import.meta.url));

const fontDir = process.argv[2];
if (!fontDir) {
  console.error('usage: bun scripts/wordmark.mjs <dejavu ttf dir>');
  process.exit(1);
}

const SIZE = 44;
const ORIGIN_X = 44;
const BASELINE = 38;

/** Extra space after each letter, in font units (2048 per em). */
const KERNING = {
  Fi: -120,
  ie: -85,
  el: -80,
  ld: -55,
  dp: -200,
  po: 15,
  os: -35,
  st: -45,
};

// Pass the Buffer itself: opentype copies it into an ArrayBuffer of its own.
// The Buffer's .buffer can be a shared pool that starts before the file's bytes.
const font = opentype.parse(readFileSync(join(fontDir, 'DejaVuSerif-Italic.ttf')));
const scale = SIZE / font.unitsPerEm;
const word = 'Fieldpost';

let x = ORIGIN_X;
const paths = [...word].map((char, index) => {
  const glyph = font.charToGlyph(char);
  const path = glyph.getPath(x, BASELINE, SIZE).toPathData(3);
  const pair = word.slice(index, index + 2);
  x += (glyph.advanceWidth + (KERNING[pair] ?? 0)) * scale;
  return path;
});
const d = paths.join(' ');

for (const file of ['public/brand/lockup-dark.svg', 'public/brand/lockup-light.svg']) {
  const path = join(ROOT, file);
  const svg = readFileSync(path, 'utf8');
  // The wordmark is the one path after the stamp's group.
  const pattern = /(<\/g><path fill="#[0-9A-Fa-f]{6}" d=")[^"]+(")/;
  if (!pattern.test(svg)) throw new Error(`${file}: wordmark path not found`);
  writeFileSync(path, svg.replace(pattern, `$1${d}$2`));
  console.log(`wrote ${file}`);
}
