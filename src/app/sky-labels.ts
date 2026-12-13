import { FOOTPRINTS, labelFade, nested, skyLabel, type Footprint, type Viewport } from '../../shared/footprint';
import type { LayerSet } from '../../shared/layers';
import type { SkyView } from '../viewer/view';

/** A rectangle in CSS pixels from the stage's top left. */
export interface Box {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

interface Marker {
  x: number;
  y: number;
  diameter: number;
  prominence: number;
  tag: Box | null;
  leader: string | null;
}

/** The usual space under a ring, and the clearance each hit area keeps when crowded. */
const BELOW_RING = 6;
const GAP = 4;
/** Farther than half a small phone's width, a tag can look like it names another field. */
const MAX_REACH = 160;
/**
 * How much farther a spot above or to the left of a ring's center counts than
 * its mirror image below or to the right. The two are the same distance from
 * the center, so without a preference rounding picked one on some frames and
 * the other on the rest, and a name the panel had pushed aside blinked between
 * them while the sky moved.
 */
const LEAN = 1.25;

/** An offset from a ring's center along one axis, stretched where it points up or left. */
function lean(offset: number): number {
  return offset < 0 ? offset * LEAN : offset;
}

/**
 * Find the nearest open spot for the whole target. A tag can slide up or
 * down toward its ring until it meets the edge of an obstacle or the stage.
 * At each such height a left-to-right scan gives the open intervals. Of two
 * spots as near as each other, the one below or to the right wins (LEAN).
 */
function placeTag(
  { x, y, diameter }: Marker,
  { width, height }: Viewport,
  view: Viewport,
  occupied: Box[],
): Box | null {
  const below = y + diameter / 2 + BELOW_RING;
  const tops = [below, y - height / 2, GAP, view.height - height - GAP];
  for (const box of occupied) tops.push(box.bottom + GAP, box.top - height - GAP);
  occupied.sort((a, b) => a.left - b.left);
  let best: Box | null = null;
  let distance = Infinity;
  for (const top of tops) {
    if (top < GAP || top + height > view.height - GAP) continue;
    const dy = lean(top + height / 2 - y);
    if (dy * dy >= distance) continue;
    let start = GAP;
    for (let i = 0; i <= occupied.length; i++) {
      const box = occupied[i];
      if (box && (top >= box.bottom + GAP || top <= box.top - height - GAP)) continue;
      const end = Math.min(view.width, box?.left ?? view.width) - GAP;
      if (start + width <= end) {
        const left = Math.min(end - width, Math.max(start, x - width / 2));
        const dx = lean(left + width / 2 - x);
        if (top === below && Math.abs(dx) < 0.01) return { left, top, right: left + width, bottom: top + height };
        const next = dx * dx + dy * dy;
        if (next < distance) {
          best = { left, top, right: left + width, bottom: top + height };
          distance = next;
        }
      }
      if (box) start = Math.max(start, box.right + GAP);
    }
  }
  return best;
}

/** A line from the rim to the ink behind a displaced name. */
function leader({ x, y, diameter, tag }: Marker): string | null {
  if (!tag) return null;
  const r = diameter / 2;
  const endX = Math.min(tag.right - 16, Math.max(tag.left + 16, x));
  const endY = (tag.top + tag.bottom) / 2;
  if (endX === x && tag.top <= y + r + BELOW_RING && tag.bottom >= y - r - BELOW_RING) return null;
  const scale = r / Math.hypot(endX - x, endY - y);
  return `M${x + (endX - x) * scale} ${y + (endY - y) * scale}L${endX} ${endY}`;
}

/** A field with a sky label in this frame, and the sky its ring keeps names out of. */
interface Field {
  footprint: Footprint;
  marker: Marker;
  /** The ring's bounding square. The field's own name stays out of all of it. */
  ring: Box;
  /** The part of that square other fields' names stay out of. */
  hold: Box;
}

function square(x: number, y: number, half: number): Box {
  return { left: x - half, top: y - half, right: x + half, bottom: y + half };
}

/**
 * The rings and the hit areas of their name tags for one frame, by image id
 * in catalog order. A marker's `tag` is null when its name has no room within
 * reach of its ring, or when the ring's center is off the stage.
 *
 * The result follows from the arguments alone. It is built to change little
 * from one frame of a pan or a zoom to the next:
 *
 * - Names take their spots in catalog order whatever their prominence, so two
 *   names do not trade spots when one grows clearer than the other.
 * - A field and a field nested in it (nested) do not push each other's names.
 *   One label fades in as the other fades out, so where they overlap the
 *   visitor sees a cross-fade, and a name inside a fading ring sits under its
 *   own ring from the first frame instead of out past the larger one's rim.
 * - A ring holds other names off less and less as it grows past a marker and
 *   fades (labelFade), down to nothing. A ring too faint to see pushes no
 *   name around, and no name jumps on the frame it goes.
 */
export function skyLabels(
  view: SkyView,
  layers: LayerSet,
  sizes: ReadonlyMap<string, Viewport>,
  covers: readonly Box[],
): Map<string, Marker> {
  const fields: Field[] = [];
  for (const footprint of FOOTPRINTS) {
    const at = view.worldToScreen(footprint.center);
    if (!at) continue;
    const { radius, prominence } = skyLabel(footprint, view, layers);
    if (prominence === 0) continue;
    const [x, y] = at;
    const diameter = Math.max(18, radius * 1.5);
    const r = diameter / 2;
    if (x + r < 0 || y + r < 0 || x - r > view.width || y - r > view.height) continue;
    // The fade here is the ring's own, not the wait for a larger field's label:
    // a ring that is fading in already holds its full square, so the names
    // around it are settled before anyone can see them.
    const hold = r * labelFade(footprint, view).prominence;
    fields.push({
      footprint,
      marker: { x, y, diameter, prominence, tag: null, leader: null },
      ring: square(x, y, r),
      hold: square(x, y, hold),
    });
  }

  // First in catalog order. When the credits crowd a cluster, try once more
  // from the bottom up so the fields there get first pick of the little room
  // left beside them.
  const names = fields.filter(({ marker: { x, y } }) => x >= 0 && y >= 0 && x <= view.width && y <= view.height);
  let bestCount = -1;
  let bestReach = Infinity;
  for (const bottomFirst of [false, true]) {
    if (bottomFirst) names.sort((a, b) => b.marker.y - a.marker.y);
    const tags = new Map<Field, Box>();
    let reach = 0;
    for (const field of names) {
      const size = sizes.get(field.footprint.image.id);
      if (!size) continue;
      const boxes = [...covers, field.ring];
      for (const other of fields) {
        if (other === field || nested(other.footprint, field.footprint)) continue;
        boxes.push(other.hold);
        const taken = tags.get(other);
        if (taken) boxes.push(taken);
      }
      const tag = placeTag(field.marker, size, view, boxes);
      if (!tag) continue;
      const { x, y, diameter } = field.marker;
      // A large ring can grow past MAX_REACH while fading. Only the space beyond its rim counts.
      const dx = Math.max(tag.left - x, x - tag.right, 0);
      const dy = Math.max(tag.top - y, y - tag.bottom, 0);
      const gap = Math.hypot(dx, dy) - diameter / 2;
      if (gap > MAX_REACH) continue;
      reach = Math.max(reach, gap);
      tags.set(field, tag);
    }
    if (tags.size > bestCount || (tags.size === bestCount && reach < bestReach)) {
      for (const field of names) field.marker.tag = tags.get(field) ?? null;
      bestCount = tags.size;
      bestReach = reach;
    }
    // One touch target away or closer is near enough to skip the second pass.
    if (tags.size === names.length && reach < 44) break;
  }
  for (const { marker } of fields) marker.leader = leader(marker);
  return new Map(fields.map(({ footprint, marker }) => [footprint.image.id, marker]));
}

/**
 * Whether the sky labels clear away to leave an image in view. They do once
 * the view is in an observation, in the compact layout or while comparing:
 * a close-up there can put three nested fields' names over the one nebula the
 * visitor came to see, with little screen to spare around them. On a wide
 * screen that is not comparing they stay, and before an observation is
 * selected they always show, since they are what a visitor aims for.
 */
export function skyLabelsClear(state: { selected: boolean; compact: boolean; comparing: boolean }): boolean {
  return state.selected && (state.compact || state.comparing);
}
