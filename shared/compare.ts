/**
 * The compare view: two layers over the same sky, one on each side. A divider
 * splits the screen between them, a fade blends one into the other, or blink
 * cuts from one to the other. Both sides share one camera, so panning and
 * zooming move both and they cannot drift apart. Where a side's layer has no
 * image, that side shows the backdrop.
 *
 * These are the rules the page and the Worker share: what a comparison is,
 * its modes and its defaults. A link carries one (shared/link.ts) and a page
 * title names one (viewTitle in shared/brand.ts).
 *
 * No three.js and no DOM.
 */

import type { LayerId, LayerSet } from './layers';

/** The ways the two sides are shown. A link names fade and blink, and leaves the divider out. */
export const COMPARE_MODES = ['divider', 'fade', 'blink'] as const;

/** One way of showing the two sides: 'divider', 'fade' or 'blink'. */
export type CompareMode = (typeof COMPARE_MODES)[number];

/** A side of the comparison, named by where it sits beside the divider. */
export type Side = 'left' | 'right';

/** Two layers shown over the same sky, how, and the split between them. A link carries one. */
export interface Comparison {
  /** The layer on the left side. In a fade it is the one drawn on top. */
  left: LayerId;
  /** The layer on the right side. Never the same as `left`. */
  right: LayerId;
  mode: CompareMode;
  /**
   * How much of the view the left side has, from 0 to 100: where the divider
   * sits, as a share of the screen's width, or how opaque the fade draws the
   * left side over the right. Blink ignores it. It may be fractional while a
   * drag is under way, and a link carries it rounded to a whole percent. A
   * share of the width rather than a place on the sky, so a screen of another
   * shape puts the divider on a different star.
   */
  split: number;
}

/** Where the divider sits, and how far the fade goes, until the visitor moves it. A link leaves it out. */
export const DEFAULT_SPLIT = 50;

/** True when `value` names a compare mode. */
export function isCompareMode(value: string): value is CompareMode {
  return (COMPARE_MODES as readonly string[]).includes(value);
}

/** The layer on one side. */
export function sideLayer(comparison: Comparison, side: Side): LayerId {
  return side === 'left' ? comparison.left : comparison.right;
}

/** The two layers compared, which are the layers that must load while comparing. */
export function comparedLayers(comparison: Comparison): LayerSet {
  return new Set([comparison.left, comparison.right]);
}

/** Keep a split within 0 to 100. */
export function clampSplit(split: number): number {
  return Math.max(0, Math.min(100, split));
}
