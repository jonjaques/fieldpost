/**
 * The order tiles are drawn in. three.js draws by `renderOrder`, lowest
 * first, and every tile is transparent with no depth test, so a later tile
 * simply paints over an earlier one.
 *
 * The backdrop orders its tiles by HEALPix order, which stays well under
 * FIRST_IMAGE_ORDER. Observation tiles start there and follow the stacking
 * rule (stackOrder in shared/footprint.ts): every tile of an observation
 * higher in the stack is drawn over every tile of a lower one, whatever their
 * levels. Within one observation, finer levels are drawn over coarser ones.
 *
 * Before layers, an observation's tiles were ordered by level alone, so two
 * overlapping images would have interleaved by zoom level.
 */

/** Above every backdrop tile. */
export const FIRST_IMAGE_ORDER = 100;

/**
 * Orders set aside for one observation's pyramid levels. Level n is 2^n
 * pixels across, so 32 covers any image a texture can hold, and the catalog
 * test keeps every maxLevel under it.
 */
export const LEVELS_PER_OBSERVATION = 32;

/**
 * The renderOrder of a tile.
 *
 * @param stackIndex The observation's place in the stack, 0 at the bottom (stackIndex in shared/footprint.ts).
 * @param level The tile's pyramid level, below LEVELS_PER_OBSERVATION.
 */
export function tileDrawOrder(stackIndex: number, level: number): number {
  return FIRST_IMAGE_ORDER + stackIndex * LEVELS_PER_OBSERVATION + level;
}
