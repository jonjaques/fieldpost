import type { CatalogImage } from '../../shared/catalog';
import { COMPARE_MODES, DEFAULT_SPLIT, sideLayer, type Comparison, type CompareMode, type Side } from '../../shared/compare';
import { observationAt, STACK, type Footprint } from '../../shared/footprint';
import { LAYER_IDS, type LayerId } from '../../shared/layers';
import type { Vec3 } from '../sky/coords';

/**
 * The compare view's rules on the page: which sides it opens with, what the
 * divider does with a key or a tap, which modes a screen offers and what
 * each side's label names. No DOM, so the tests run them. Viewer applies
 * them and the components only pass events on.
 */

/**
 * A phone, for the compare view: a narrow screen held upright, or a short one
 * with a touch screen held sideways. Phones get the divider and fade, and
 * keep fewer tiles while comparing (SkyEngine.setCompact). Blink waits for a
 * larger screen.
 */
export const PHONE_QUERY = '(max-width: 639px), (max-height: 639px) and (pointer: coarse)';

/** How far an arrow key moves the divider or the fade, in percent. */
export const SPLIT_STEP = 5;

/**
 * The comparison the compare view opens with: Roman on the right, and on the
 * left the layer of the image the visitor is most likely looking at among
 * the others. That is the observation the view is in among them, by the
 * selection rule, so Roman's Orion field compares Hubble's wide mosaic rather
 * than a Webb frame too small to see at its center, and Webb's Cosmic Cliffs
 * compares Webb. Failing that it is the topmost of them under the view's
 * center, however small. Where none is under the center, the left side is
 * Hubble.
 *
 * @param fov The view's field, in degrees.
 * @param stack The stack in the visitor's layer order (stackFor), which decides which is topmost.
 */
export function openingComparison(center: Vec3, fov: number, stack: readonly Footprint[] = STACK): Comparison {
  const others = new Set(LAYER_IDS.filter((layer) => layer !== 'roman'));
  const under = observationAt(center, fov, others, stack) ?? observationAt(center, undefined, others, stack);
  return { left: under?.image.layer ?? 'hubble', right: 'roman', mode: 'divider', split: DEFAULT_SPLIT };
}

/** The modes a screen offers: all three, or the divider and fade on a phone. */
export function modesFor(phone: boolean): readonly CompareMode[] {
  return phone ? COMPARE_MODES.filter((mode) => mode !== 'blink') : COMPARE_MODES;
}

/** The comparison as this screen shows it: a phone shows blink with the divider. */
export function forScreen(comparison: Comparison, phone: boolean): Comparison {
  return modesFor(phone).includes(comparison.mode) ? comparison : { ...comparison, mode: 'divider' };
}

/**
 * The split after a key press on the divider's handle, or null when the key
 * is not one the handle takes. The arrows move it SPLIT_STEP to the next
 * multiple of that step, right and up toward the left side's whole view.
 * Home and End send it to either edge: Home gives the right side the whole
 * view, End the left.
 */
export function splitAfterKey(split: number, key: string): number | null {
  // A split within a hair of a step counts as on it, so the key moves a whole step.
  const steps = split / SPLIT_STEP;
  const near = 1e-6;
  switch (key) {
    case 'ArrowRight':
    case 'ArrowUp':
      return Math.min(100, (Math.floor(steps + near) + 1) * SPLIT_STEP);
    case 'ArrowLeft':
    case 'ArrowDown':
      return Math.max(0, (Math.ceil(steps - near) - 1) * SPLIT_STEP);
    case 'Home':
      return 0;
    case 'End':
      return 100;
    default:
      return null;
  }
}

/**
 * A tap on a side's label gives that side the whole view, which is how the
 * divider and the fade work without dragging. Blink shows that side instead
 * (Blink.press), so its split is left as it is.
 */
export function wholeViewFor(comparison: Comparison, side: Side): Comparison {
  if (comparison.mode === 'blink') return comparison;
  return { ...comparison, split: side === 'left' ? 100 : 0 };
}

/** The same comparison with its sides traded. The divider stays where it is. */
export function swapSides(comparison: Comparison): Comparison {
  return { ...comparison, left: comparison.right, right: comparison.left };
}

/**
 * The comparison with `layer` on `side`, as the visitor picks it. A layer
 * already on the other side trades places with the one on this side, so the
 * two sides never show the same layer and none goes missing.
 */
export function withSideLayer(comparison: Comparison, side: Side, layer: LayerId): Comparison {
  const other = side === 'left' ? 'right' : 'left';
  if (comparison[side] === layer) return comparison;
  if (comparison[other] === layer) return swapSides(comparison);
  return { ...comparison, [side]: layer };
}

/**
 * The comparison once the visitor picks an observation in `layer`. A layer
 * already on a side changes nothing. Any other takes the side that is not
 * Roman, since Roman is what the atlas is about, or the left side when
 * neither is.
 */
export function comparisonShowing(comparison: Comparison, layer: LayerId): Comparison {
  if (layer === comparison.left || layer === comparison.right) return comparison;
  if (comparison.left === 'roman') return { ...comparison, right: layer };
  return { ...comparison, left: layer };
}

/**
 * The observation a side's label names: the one its layer has under the
 * view's center, by the selection rule (observationAt), or failing that the
 * topmost of its layer under the center at all, so a field still small on
 * screen is named rather than called empty. Null when the side's layer has no
 * image under the center.
 */
export function sideImage(comparison: Comparison, side: Side, center: Vec3, fov: number): CatalogImage | null {
  const layer = new Set([sideLayer(comparison, side)]);
  return (observationAt(center, fov, layer) ?? observationAt(center, undefined, layer))?.image ?? null;
}

const WIDE = 960;
const TALL = 640;

/** Keep the panel and tools off the sky where a permanent column would crowd it. */
export const COMPACT_QUERY = `(width < ${WIDE}px), (height < ${TALL}px)`;

/** Under this width the side labels need a line of their own to fit long dates. */
const STACKED = 520;

/** The three ways the handle and side labels are laid out (see controlLayout). */
export type ControlLayout = 'floating' | 'inline' | 'stacked';

/**
 * How the handle and side labels are laid out. In the wide layout they float
 * together, where they can clear both corner panels and the readout. The
 * compact layout reserves them a row, and under 520px puts the labels on a
 * second line under the handle.
 *
 * @param compact Whether the page is in its compact layout, from COMPACT_QUERY. The page reads that query once, so this takes its answer and never works compact out from a width of its own.
 * @param width The page's width in CSS pixels, as measured. Only the compact layout reads it, so the wide layout holds before anything is measured.
 */
export function controlLayout(compact: boolean, width: number): ControlLayout {
  if (!compact) return 'floating';
  return width < STACKED ? 'stacked' : 'inline';
}

/**
 * The stretch of the screen the handle and the side labels may use, in CSS
 * pixels from its left edge: between the panel and the toolbar where they
 * reach down that far, or else the whole width.
 */
export interface Band {
  start: number;
  end: number;
}

/** Half the divider's handle, which is 44px across so a finger can take it. */
const HANDLE_RADIUS = 22;

/**
 * Where the divider's handle sits along the screen, in CSS pixels: on the
 * line, but held LABEL_EDGE inside the band, so it can still be taken where
 * the line runs under the panel or off to an edge.
 *
 * @param x The divider's line.
 */
export function handleCenter(x: number, band: Band): number {
  return Math.min(band.end - LABEL_EDGE - HANDLE_RADIUS, Math.max(band.start + LABEL_EDGE + HANDLE_RADIUS, x));
}

/** The range of positions for 0 to 100 percent, in pixels from the controls' left edge. */
export function handleTrack(mode: CompareMode, sky: Band, band: Band): Band {
  // The divider must line up with the split on the canvas. Fade has its own
  // track. Map the full range onto it so the ends have no dead travel.
  if (mode === 'fade') return { start: handleCenter(band.start, band), end: handleCenter(band.end, band) };
  return sky;
}

/** Space between a side's label and the divider's line, in CSS pixels. */
const LABEL_GAP = 6;
/** Space kept between a label and the edge of the screen. */
const LABEL_EDGE = 12;
/** The least space between the two labels where they would otherwise run into each other. */
const LABEL_BETWEEN = 8;

/**
 * Where the two sides' labels sit along the screen, in CSS pixels: the left
 * label ends just left of the divider's line and the right one starts just
 * right of it, each held inside the band. Near an edge of the band, where
 * one side has little or none of it, that side's label stays in reach and
 * pushes the other along rather than covering it, since tapping it is how
 * that side gets the view back.
 *
 * @param x The divider's line.
 * @param left The left label's width.
 * @param right The right label's width.
 */
export function labelPlaces(x: number, band: Band, left: number, right: number): { leftEnd: number; rightStart: number } {
  let leftEnd = Math.max(x - LABEL_GAP, band.start + LABEL_EDGE + left);
  let rightStart = Math.max(x + LABEL_GAP, leftEnd + LABEL_BETWEEN);
  if (rightStart + right > band.end - LABEL_EDGE) {
    rightStart = band.end - LABEL_EDGE - right;
    leftEnd = Math.min(leftEnd, rightStart - LABEL_BETWEEN);
  }
  return { leftEnd, rightStart };
}

/**
 * Something that covers the sky from one edge at the controls' height, as the
 * stretch it covers in CSS pixels from the controls' left edge.
 */
export interface EdgeCover {
  edge: 'left' | 'right';
  start: number;
  end: number;
}

/**
 * The band the handle and labels use (see Band), which follows how they are
 * laid out (controlLayout):
 *
 * - floating: clear of the panel and the toolbar, as long as what is left
 *   still holds both labels side by side, or else the whole width.
 * - inline: between the two labels at the ends of their row, so the handle
 *   never covers one, as long as the handle fits between them, or else the
 *   whole row.
 * - stacked: the whole row, since the labels sit below the handle.
 *
 * @param width The controls' own width: the screen while floating, their row otherwise.
 * @param labels Both labels' widths.
 * @param covers The panel and the toolbar where they reach the controls' height. Only the floating layout keeps clear of them, since a row of its own has neither beside it.
 */
export function compareBand(
  layout: ControlLayout,
  width: number,
  labels: { left: number; right: number },
  covers: readonly EdgeCover[],
): Band {
  switch (layout) {
    case 'floating':
      return clearOf(width, covers, labels.left + labels.right);
    case 'inline':
      return clearOf(
        width,
        [
          { edge: 'left', start: 0, end: labels.left },
          { edge: 'right', start: width - labels.right, end: width },
        ],
        2 * HANDLE_RADIUS,
      );
    case 'stacked':
      return { start: 0, end: width };
  }
}

/**
 * The stretch clear of every cover, or the whole width where that stretch
 * could not hold `needed` with LABEL_EDGE at each end and LABEL_BETWEEN to spare.
 */
function clearOf(width: number, covers: readonly EdgeCover[], needed: number): Band {
  const band = { start: 0, end: width };
  for (const cover of covers) {
    if (cover.edge === 'left') band.start = Math.max(band.start, cover.end);
    else band.end = Math.min(band.end, cover.start);
  }
  return band.end - band.start >= needed + 2 * LABEL_EDGE + LABEL_BETWEEN ? band : { start: 0, end: width };
}
