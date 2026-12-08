import { expect, test } from 'bun:test';
import { coverageMask } from '../src/viewer/coverage-mask';

/** A 12 px square tile: black padding 2 px wide around sky, with one black pixel at (5, 5). */
function tile(): Uint8ClampedArray {
  const rgba = new Uint8ClampedArray(12 * 12 * 4);
  for (let y = 2; y < 10; y++) rgba.fill(100, (y * 12 + 2) * 4, (y * 12 + 10) * 4);
  rgba.fill(0, (5 * 12 + 5) * 4, (5 * 12 + 6) * 4);
  return rgba;
}

test('the mask covers only pixels whose whole neighborhood is inside the footprint', () => {
  const mask = coverageMask(tile(), 12, 12);
  const inside: string[] = [];
  for (let y = 0; y < 12; y++) {
    for (let x = 0; x < 12; x++) if (mask[y * 12 + x] === 255) inside.push(`${x},${y}`);
  }
  // Sky spans 2..9. Pulled in two pixels, 4..7 remains.
  const expected: string[] = [];
  for (let y = 4; y <= 7; y++) for (let x = 4; x <= 7; x++) expected.push(`${x},${y}`);
  expect(inside).toEqual(expected);
});

test('dark sky enclosed by signal stays inside', () => {
  expect(coverageMask(tile(), 12, 12)[5 * 12 + 5]).toBe(255);
});
