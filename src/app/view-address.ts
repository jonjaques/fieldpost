import { viewTitle } from '../../shared/brand';
import { comparedLayers, type Comparison } from '../../shared/compare';
import { observationAt, stackFor } from '../../shared/footprint';
import type { LayerOrder, LayerSet } from '../../shared/layers';
import { writeLink, type LinkState } from '../../shared/link';
import type { SkyView } from '../viewer/view';

/** How long the view must stay still before the address and the title follow it. */
export const SETTLE_MS = 280;

/**
 * The one clock the address waits on. Browser timers in the app (BROWSER_TIMERS),
 * a fake clock in the tests.
 */
export interface Timers {
  /** Run `callback` once, `ms` from now. Returns a function that cancels it. */
  after(ms: number, callback: () => void): () => void;
}

export const BROWSER_TIMERS: Timers = {
  after(ms, callback) {
    const timer = setTimeout(callback, ms);
    return () => clearTimeout(timer);
  },
};

/** The page writes the address asks for. It does none of them itself, so it runs without a DOM. */
export interface AddressWriter {
  /**
   * Replace the address with this query string, never adding a stop to the
   * back button. An empty string means no query at all: write the path
   * alone, or the old query would stay.
   */
  replace(query: string): void;
  /** The view came to rest. Title the page and refresh anything else that waits for rest. */
  settle(title: string): void;
}

export interface ViewAddressOptions {
  /** The view whose address this is. Read, never moved. */
  view: SkyView;
  /** The motion that moves it. Only `busy` is read. */
  motion: { readonly busy: boolean };
  writer: AddressWriter;
  timers?: Timers;
}

/**
 * What the address names besides the camera: `home` when it names no view,
 * since the home view is refitted to every screen, then the backdrop shown,
 * the plain view's layers and their order, and the comparison shown, if any.
 * While comparing, the layers and the order are the plain view's, which the
 * address keeps for when the comparison ends.
 */
export interface AddressState extends Omit<LinkState, 'view'> {
  home: boolean;
}

/**
 * What the address bar and the page title say about the view, and when.
 *
 * The view opens at home when its link names no view, and stays there while
 * the home view is refitted to the screen. It leaves home the first time it
 * moves while motion is busy: a drag, a zoom, a nudge or any flight, the
 * flight home included until it lands. Landing home brings it back.
 *
 * The address is written once the view has stayed still for SETTLE_MS and
 * motion has stopped, and at once when the backdrop, the layers, their order
 * or the comparison change, the back button reopens an address or someone asks for
 * the link. A divider drag reports its comparison only once the drag ends, so
 * the address never chases it. At home it names no
 * coordinates: the home view is refitted to every screen, so a link to it
 * should open fitted to the recipient's. An address the same as the last one
 * written is not written again. The first comparison is with an empty
 * query, so a page opened at home on the default backdrop writes nothing.
 */
export class ViewAddress {
  private state: AddressState;
  /** The view as of the last frame, to tell a moving sky from tiles fading in. */
  private seen = { lon: NaN, lat: NaN, fov: NaN };
  private written = '';
  private cancelSettle: (() => void) | undefined;
  private readonly view: SkyView;
  private readonly motion: { readonly busy: boolean };
  private readonly writer: AddressWriter;
  private readonly timers: Timers;

  /**
   * `opened` is what the link the page opened on names, as the page shows it:
   * `home` when it names no view (readLink(...).view === null), and the
   * backdrop by the id shown. Nothing is written until the first frame
   * settles.
   */
  constructor(opened: AddressState, options: ViewAddressOptions) {
    this.state = { ...opened };
    this.view = options.view;
    this.motion = options.motion;
    this.writer = options.writer;
    this.timers = options.timers ?? BROWSER_TIMERS;
  }

  /**
   * Whether the home view should be fitted to the screen again: the view is
   * still at home and nothing is moving it. A refit leaves it at home.
   */
  get refitsHome(): boolean {
    return this.state.home && !this.motion.busy;
  }

  /**
   * Report that the view may have moved. Two points are safe to call it
   * from. After a drawn frame, once the motion has ticked, a flight home
   * that landed has already called arrivedHome and is no longer busy, so
   * the view stays at home. Mid-move, from SkyMotion's `onChange(true)`,
   * the motion is still busy and no arrival callback has run, so the view
   * counts as away even when the move ends before a frame draws it. A
   * flight home that lands there calls arrivedHome next, which puts the
   * view back at home, and the drawn frame after it finds nothing busy.
   * So nothing in here may assume arrivedHome has already run.
   */
  frame(): void {
    // Frames also draw while tiles load and fade, long after the sky has
    // stopped. Only a change of view restarts the wait.
    const { lon, lat, fov } = this.view;
    if (lon === this.seen.lon && lat === this.seen.lat && fov === this.seen.fov) return;
    if (this.motion.busy) this.state.home = false;
    this.seen = { lon, lat, fov };
    this.waitToSettle();
  }

  /** Pass as the flight home's `onArrive`. A flight cut short never calls it, so it stays away. */
  readonly arrivedHome = (): void => {
    this.state.home = true;
  };

  /** The back button reopened an address. Call it once the view shows it, with what it shows. Writes at once. */
  reopened(state: AddressState): void {
    this.state = { ...state };
    this.write();
    // The camera may not have moved, as when only the layers or the
    // comparison differ, and then no settle would retitle the page.
    if (!this.motion.busy) this.retitle();
  }

  /**
   * The comparison changed, began or ended (null). Writes at once, and
   * retitles the page if the view is at rest, since the title names both
   * sides. Report a divider drag once it ends, not as it goes.
   */
  setCompare(compare: Comparison | null): void {
    this.change({ compare });
  }

  /**
   * The visitor switched layers. Writes at once, and retitles the page if the
   * view is at rest, since the layers decide which observation it is in.
   */
  setLayers(layers: LayerSet): void {
    this.change({ layers });
  }

  /**
   * The visitor reordered the layers. Writes at once, and retitles the page
   * if the view is at rest, since the order decides which observation it is in.
   */
  setOrder(order: LayerOrder): void {
    this.change({ order });
  }

  /** The visitor picked another backdrop. Writes at once. */
  setBackdrop(backdrop: string): void {
    this.state = { ...this.state, backdrop };
    this.write();
  }

  /** Bring the address up to date now, without waiting for the view to settle, as sharing needs. */
  writeNow(): void {
    this.write();
  }

  dispose(): void {
    this.cancelSettle?.();
    this.cancelSettle = undefined;
  }

  private waitToSettle(): void {
    this.cancelSettle?.();
    this.cancelSettle = this.timers.after(SETTLE_MS, this.settle);
  }

  private readonly settle = (): void => {
    this.cancelSettle = undefined;
    if (this.motion.busy) {
      this.waitToSettle();
      return;
    }
    this.retitle();
    this.write();
  };

  /** A change that can change the title: the page is retitled now if the view is at rest, and the address written. */
  private change(part: Partial<AddressState>): void {
    this.state = { ...this.state, ...part };
    if (!this.motion.busy) this.retitle();
    this.write();
  }

  private retitle(): void {
    const { home, compare, layers, order } = this.state;
    const among = compare ? comparedLayers(compare) : layers;
    const observation = observationAt(this.view.forward, this.view.fov, among, stackFor(order));
    // Titled by the same rules as link previews (worker/meta.ts).
    this.writer.settle(viewTitle(home, observation?.image ?? null, compare));
  }

  private write(): void {
    const { home, ...rest } = this.state;
    const query = writeLink({ ...rest, view: home ? null : this.view.state });
    if (query === this.written) return;
    this.written = query;
    this.writer.replace(query);
  }
}
