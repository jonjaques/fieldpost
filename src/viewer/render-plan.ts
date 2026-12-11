import type { Comparison, Side } from '../../shared/compare';
import { LAYER_IDS, type LayerId, type LayerSet } from '../../shared/layers';

/**
 * One draw of the scene within a frame. Every pass draws the backdrop, then
 * the layers it names, through the one camera. A comparison draws the scene
 * once per side rather than in a second canvas, so both sides share the
 * camera and the WebGL context, and cannot drift apart.
 */
export interface RenderPass {
  /** The layers drawn over the backdrop. The others are hidden for this pass only. */
  layers: readonly LayerId[];
  /**
   * The columns of the drawing buffer the pass may touch, in device pixels
   * from the left edge, or null for all of them. Whole pixels, so the
   * divider's two sides meet without a gap or an overlap.
   */
  columns: { x: number; width: number } | null;
  /**
   * True to draw into the fade buffer, an offscreen image the size of the canvas
   * that is laid over it at `fadeOpacity` once every pass has drawn.
   */
  toFadeBuffer: boolean;
}

/** Everything SkyRenderer draws in one frame. */
export interface RenderPlan {
  /** In order: a pass into the fade buffer comes first, then those onto the canvas. */
  passes: RenderPass[];
  /** How opaque the fade buffer is laid over the canvas, from 0 to 1. Unused when no pass draws into it. */
  fadeOpacity: number;
}

/**
 * The passes that draw one frame (see SkyRenderer).
 *
 * - The plain view: one pass of the switched-on layers over the whole canvas.
 * - The divider: the left side in the columns left of the split, the right
 *   side in the rest. A side with no columns is not drawn.
 * - Fade: the right side onto the canvas, and the left side, backdrop and
 *   all, into the fade buffer at the split's opacity. Each side is drawn whole
 *   and opaque before they meet, so tiles overlapping within a layer cannot
 *   add up: drawn straight over the canvas at half opacity, two overlapping
 *   tiles would cover it three quarters. At 0 or 100 only one side shows, so
 *   it is drawn straight onto the canvas.
 * - Blink: the side showing, over the whole canvas.
 *
 * @param comparison The comparison shown, or null for the plain view.
 * @param showing The side blink shows. Other modes ignore it.
 * @param layersOn The layers switched on in the plain view.
 * @param width The drawing buffer's width in device pixels.
 */
export function renderPlan(
  comparison: Comparison | null,
  showing: Side,
  layersOn: LayerSet,
  width: number,
): RenderPlan {
  const whole = (layers: readonly LayerId[]): RenderPass => ({ layers, columns: null, toFadeBuffer: false });
  if (!comparison) return { passes: [whole(LAYER_IDS.filter((id) => layersOn.has(id)))], fadeOpacity: 0 };

  const { left, right, mode, split } = comparison;
  const share = Math.max(0, Math.min(100, split)) / 100;
  switch (mode) {
    case 'blink':
      return { passes: [whole([showing === 'left' ? left : right])], fadeOpacity: 0 };
    case 'fade':
      if (share <= 0) return { passes: [whole([right])], fadeOpacity: 0 };
      if (share >= 1) return { passes: [whole([left])], fadeOpacity: 0 };
      return {
        passes: [
          { layers: [left], columns: null, toFadeBuffer: true },
          { layers: [right], columns: null, toFadeBuffer: false },
        ],
        fadeOpacity: share,
      };
    case 'divider': {
      const x = Math.round(share * width);
      const passes: RenderPass[] = [];
      if (x > 0) passes.push({ layers: [left], columns: x < width ? { x: 0, width: x } : null, toFadeBuffer: false });
      if (x < width) passes.push({ layers: [right], columns: x > 0 ? { x, width: width - x } : null, toFadeBuffer: false });
      return { passes, fadeOpacity: 0 };
    }
  }
}
