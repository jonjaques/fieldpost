/** The base tile's blank padding never exceeds this 8-bit value. Real sky does. */
const BLANK_THRESHOLD = 4;
/** How far the coverage mask is pulled in from the footprint's edge, in base-tile pixels. */
const MASK_INSET = 2;

/**
 * Which pixels of an image's base tile are certainly inside its footprint,
 * from the tile's RGBA bytes: 255 inside, 0 outside, one byte per pixel.
 *
 * Flood-fills the near-black padding inward from the borders, then pulls the
 * footprint in so the mask only vouches for pixels that are certainly inside.
 */
export function coverageMask(rgba: ArrayLike<number>, width: number, height: number): Uint8Array {
  const outside = new Uint8Array(width * height);
  const stack: number[] = [];
  const visit = (x: number, y: number) => {
    if (x < 0 || y < 0 || x >= width || y >= height) return;
    const i = y * width + x;
    if (outside[i]) return;
    if (Math.max(rgba[i * 4]!, rgba[i * 4 + 1]!, rgba[i * 4 + 2]!) > BLANK_THRESHOLD) return;
    outside[i] = 1;
    stack.push(i);
  };
  for (let x = 0; x < width; x++) {
    visit(x, 0);
    visit(x, height - 1);
  }
  for (let y = 0; y < height; y++) {
    visit(0, y);
    visit(width - 1, y);
  }
  while (stack.length) {
    const i = stack.pop()!;
    const x = i % width;
    const y = (i - x) / width;
    visit(x + 1, y);
    visit(x - 1, y);
    visit(x, y + 1);
    visit(x, y - 1);
  }

  // Pull the mask in by two pixels. One pixel of this tile spans hundreds of
  // full-resolution pixels, and an edge pixel that passed the test may be
  // mostly padding. Bilinear sampling spreads each mask pixel one pixel
  // outward, so after two rounds the mask is positive only over pixels whose
  // whole neighborhood held signal.
  const inside = new Uint8Array(width * height);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      let solid = true;
      for (let dy = -MASK_INSET; dy <= MASK_INSET && solid; dy++) {
        for (let dx = -MASK_INSET; dx <= MASK_INSET; dx++) {
          const nx = x + dx;
          const ny = y + dy;
          if (nx < 0 || ny < 0 || nx >= width || ny >= height || outside[ny * width + nx]) {
            solid = false;
            break;
          }
        }
      }
      inside[y * width + x] = solid ? 255 : 0;
    }
  }
  return inside;
}
