/** How far a layer is from showing everything the current view needs. */
export interface TileProgress {
  /** Tiles on screen that the view wants and that have not arrived yet. */
  pending: number;
  /** Of those, the ones that have failed repeatedly and are waiting to retry. */
  failing: number;
}

/** A tile counts as failing once this many requests for it in a row have failed. */
export const REPEATED_FAILURES = 2;
/** Loading has to last this long before it is worth mentioning. Most pans never get there. */
export const LOADING_DELAY_MS = 400;
/** The sky has to stay complete this long before the status clears, so a brief gap doesn't blink it. */
export const SETTLE_DELAY_MS = 300;

export type SkyStatus = 'settled' | 'loading' | 'failing';

export function addProgress(into: TileProgress, from: Readonly<TileProgress>): TileProgress {
  into.pending += from.pending;
  into.failing += from.failing;
  return into;
}

/**
 * Turns per-frame tile counts into a status that is calm enough to show.
 *
 * Tiles come and go on almost every frame while the sky moves, so the raw
 * counts flicker. Loading is reported only once tiles have been missing for
 * LOADING_DELAY_MS without a break, and the status clears only once the sky
 * has been complete for SETTLE_DELAY_MS. Repeated failures show at once.
 *
 * Frames render on demand, so nothing may arrive to end a wait. `observe`
 * returns the time to call it again if the counts stay the same, or null when
 * no change is due.
 */
export class SkyStatusTracker {
  status: SkyStatus = 'settled';
  private missingSince: number | null = null;
  private completeSince: number | null = null;

  observe(now: number, progress: Readonly<TileProgress>): number | null {
    if (progress.pending === 0) {
      this.missingSince = null;
      if (this.status === 'settled') return null;
      this.completeSince ??= now;
      if (now - this.completeSince < SETTLE_DELAY_MS) return this.completeSince + SETTLE_DELAY_MS;
      this.completeSince = null;
      this.status = 'settled';
      return null;
    }

    this.completeSince = null;
    this.missingSince ??= now;
    if (progress.failing > 0) {
      this.status = 'failing';
      return null;
    }
    // Once anything is showing, keep showing it while tiles are still missing.
    if (this.status !== 'settled' || now - this.missingSince >= LOADING_DELAY_MS) {
      this.status = 'loading';
      return null;
    }
    return this.missingSince + LOADING_DELAY_MS;
  }
}
