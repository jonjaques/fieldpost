import { sideLayer, type Comparison, type Side } from '../../shared/compare';
import type { LayerId } from '../../shared/layers';

/**
 * The most cuts blink makes in any one second. WCAG 2.3.1 allows no more than
 * three flashes a second and makes no exception for content the visitor
 * controls, so every cut counts as a flash, whether blink is playing, a
 * press asked for it or the side showing took a new layer. WCAG counts a
 * flash as a pair of opposing changes, so counting each cut as one leaves
 * room for a cut that reaches the screen a frame late, after a stall,
 * without the screen ever passing the limit.
 */
export const MAX_CUTS_PER_SECOND = 3;

/**
 * The shortest gap between two cuts, so three in a second are spread across
 * it rather than bunched. Rounded up to a whole millisecond, so the sum of a
 * time and the gap cannot round to just under it.
 */
export const MIN_CUT_GAP_MS = Math.ceil(1000 / MAX_CUTS_PER_SECOND);

/**
 * How long each side shows while blink plays: one cut every 0.8 s, well
 * under the cap, slow enough to read each side and quick enough that a star
 * that moves or changes stands out.
 */
export const BLINK_INTERVAL_MS = 800;

/**
 * What a press asks blink to do: start or stop playing, or show one side.
 * The page's buttons and keys both come here.
 */
export type BlinkPress = { kind: 'toggle' } | { kind: 'show'; side: Side };

/**
 * Blink's clock: which side is showing, whether it is playing, and when it
 * may cut next. No DOM and no clock of its own: every call takes the time.
 *
 * It never cuts more than MAX_CUTS_PER_SECOND times in any one second, nor
 * twice within MIN_CUT_GAP_MS. A cut asked for sooner waits until it is
 * allowed. A held key's repeats are ignored, so holding a key down cannot
 * flash the sky.
 *
 * It opens paused on the left side, since a link never opens playing. While
 * playing, it cuts every BLINK_INTERVAL_MS, but only once both sides have the
 * tiles the view needs, so it never cuts to a side still loading. A press on a
 * side shows that side and stops playing. A new layer on the side showing is
 * a cut too, so it waits for the cap like the others (see `compared`).
 */
export class Blink {
  showing: Side = 'left';
  playing = false;
  /** The times of the latest cuts, oldest first, at most MAX_CUTS_PER_SECOND of them. */
  private cuts: number[] = [];
  /** A side a press asked for, waiting for the cap to allow the cut. */
  private wanted: Side | null = null;
  /** While playing, when the next cut falls due, cap and tiles allowing. */
  private nextAt = 0;
  /** The layer the side showing still draws while a change of its layer waits for the cap. */
  private holding: LayerId | null = null;

  /**
   * A press on a button or a key. Returns true when anything changed. A
   * repeat of a held key changes nothing.
   */
  press(press: BlinkPress, now: number, repeat = false): boolean {
    if (repeat) return false;
    if (press.kind === 'toggle') {
      this.playing = !this.playing;
      this.wanted = null;
      // The first cut follows the press at once, as far as the cap allows.
      if (this.playing) this.nextAt = now;
      return true;
    }
    const changed = this.playing || this.wanted !== null || press.side !== this.showing;
    this.playing = false;
    this.wanted = press.side === this.showing ? null : press.side;
    this.tick(now, true);
    return changed;
  }

  /**
   * The comparison changed from `was` to `next`, both in blink.
   *
   * Sides that trade places (swapSides in src/app/compare.ts) keep the same
   * layer on screen, so the side showing follows it and nothing is cut. A
   * cut still waiting goes to the layer it was asked for.
   *
   * A new layer on the side showing, from a side picker or a pick in the
   * panel, replaces the whole screen, so it is a cut like any other: it
   * counts toward the cap, and until the cap allows it that side keeps
   * drawing the layer it had (`held`). Picking that layer back drops the cut.
   * A new layer on the side out of sight is no cut.
   */
  compared(was: Comparison, next: Comparison, now: number): void {
    if (next.left === was.right && next.right === was.left) {
      const other = (side: Side): Side => (side === 'left' ? 'right' : 'left');
      this.showing = other(this.showing);
      if (this.wanted !== null) this.wanted = other(this.wanted);
      return;
    }
    const onScreen = this.holding ?? sideLayer(was, this.showing);
    this.holding = sideLayer(next, this.showing) === onScreen ? null : onScreen;
    if (this.holding !== null && now >= this.allowedAt()) this.cut(this.showing, now);
  }

  /**
   * The layer the side showing still draws while a new layer for it waits
   * for the cap, or null. The engine must keep drawing it until then.
   */
  get held(): LayerId | null {
    return this.holding;
  }

  /** The comparison as blink draws it: with the held layer, if any, on the side showing. */
  drawn(comparison: Comparison): Comparison {
    return this.holding === null ? comparison : { ...comparison, [this.showing]: this.holding };
  }

  /** Stop playing, and drop any cut still waiting, as on leaving blink. */
  stop(): void {
    this.playing = false;
    this.wanted = null;
    this.holding = null;
  }

  /**
   * Cut if a cut is due and allowed. `ready` is true once both sides have
   * every tile the view needs. Only playing waits for it: a press, or a new
   * layer on the side showing, asked to see that side as it is. Returns true
   * when it cut.
   */
  tick(now: number, ready: boolean): boolean {
    if (now < this.allowedAt()) return false;
    if (this.wanted !== null) {
      this.cut(this.wanted, now);
      this.wanted = null;
      return true;
    }
    if (this.playing && now >= this.nextAt && ready) {
      this.cut(this.showing === 'left' ? 'right' : 'left', now);
      this.nextAt = now + BLINK_INTERVAL_MS;
      return true;
    }
    if (this.holding === null) return false;
    this.cut(this.showing, now);
    return true;
  }

  /**
   * When `tick` may next cut, for the page to wake up then, or null when no
   * cut is waiting on the clock. `ready` is what the page would pass to
   * `tick`: while playing and not ready, the next cut waits on tiles rather
   * than on the clock, and their arrival draws the frame that cuts.
   */
  dueAt(ready = true): number | null {
    if (this.wanted !== null || this.holding !== null) return this.allowedAt();
    if (!this.playing || !ready) return null;
    return Math.max(this.nextAt, this.allowedAt());
  }

  /** The earliest time the cap allows another cut. */
  private allowedAt(): number {
    const last = this.cuts.at(-1);
    let at = last === undefined ? -Infinity : last + MIN_CUT_GAP_MS;
    // Strictly more than a second after the cut MAX_CUTS_PER_SECOND back, so
    // no window of one second, its ends included, can hold one cut too many.
    if (this.cuts.length >= MAX_CUTS_PER_SECOND) {
      at = Math.max(at, this.cuts[this.cuts.length - MAX_CUTS_PER_SECOND]! + 1000 + 1);
    }
    return at;
  }

  /** Cut to `side`, with its own layer: a held layer leaves the screen in any cut. */
  private cut(side: Side, now: number): void {
    this.showing = side;
    this.holding = null;
    this.cuts.push(now);
    if (this.cuts.length > MAX_CUTS_PER_SECOND) this.cuts.shift();
  }
}
