import { createContext, useContext } from 'react';
import type { Texture } from 'three';
import { create } from 'zustand';
import { COMPARE_REFUSED } from '../../shared/brand';
import { CATALOG_BY_ID } from '../../shared/catalog';
import { clampSplit, comparedLayers, type Comparison, type CompareMode, type Side } from '../../shared/compare';
import { footprintOf, framingView, homeView, orderShowing, type Insets } from '../../shared/footprint';
import { ALL_LAYERS, DEFAULT_ORDER, sameOrder, withLayer, type LayerId, type LayerOrder, type LayerSet } from '../../shared/layers';
import { readLink } from '../../shared/link';
import { Blink, type BlinkPress } from '../viewer/blink';
import { SkyControls } from '../viewer/controls';
import { SkyEngine, type FrameSnapshot } from '../viewer/engine';
import { SkyMotion } from '../viewer/motion';
import { renderPlan } from '../viewer/render-plan';
import { SkyRenderer } from '../viewer/renderer';
import { DEFAULT_SURVEY_ID, surveyById } from '../viewer/surveys';
import { SkyStatusTracker, type SkyStatus } from '../viewer/tile-status';
import {
  comparisonShowing,
  forScreen,
  modesFor,
  openingComparison,
  PHONE_QUERY,
  swapSides,
  wholeViewFor,
  withSideLayer,
} from './compare';
import { ViewAddress } from './view-address';

/** Whether the sky has everything it needs. `offline` is a failure while the browser reports no network. */
export type SkyLoadState = SkyStatus | 'offline';

interface ViewerStore {
  /** Throttled copy of the view for the readouts. Null until the first frame. */
  frame: FrameSnapshot | null;
  surveyId: string;
  /** The layers the engine draws: the ones switched on, or both sides while comparing. */
  layers: LayerSet;
  /** The layers the switches show. While comparing they wait, unchanged, for the plain view's return. */
  switchedOn: LayerSet;
  /** The layer order, bottom to top. Unlike the switches it applies while comparing too (see Viewer.setOrder). */
  order: LayerOrder;
  /** The comparison shown, or null for the plain view. */
  compare: Comparison | null;
  /** Blink's state, for its buttons. Only meaningful while the comparison is in blink. */
  blink: BlinkState;
  /** Whether the screen is a phone, by PHONE_QUERY. Phones compare without blink. */
  phone: boolean;
  /** A note for the status stack, such as a link's comparison that could not be shown. Null for none. */
  notice: string | null;
  /** Debounced: changes a few times per load at most, never every frame. */
  skyStatus: SkyLoadState;
  /** The link just copied, for the "Link copied" plate. Clears after COPIED_MS. */
  copiedUrl: string | null;
}

/** What blink's buttons show: whether it plays, and which side is on screen. */
export interface BlinkState {
  playing: boolean;
  showing: Side;
}

export const useViewerStore = create<ViewerStore>(() => ({
  frame: null,
  surveyId: DEFAULT_SURVEY_ID,
  layers: ALL_LAYERS,
  switchedOn: ALL_LAYERS,
  order: DEFAULT_ORDER,
  compare: null,
  blink: { playing: false, showing: 'left' },
  phone: false,
  skyStatus: 'settled',
  copiedUrl: null,
  notice: null,
}));

const READOUT_INTERVAL_MS = 80;
/** How long "Link copied" stays up. */
const COPIED_MS = 2000;
/** How long a notice stays up, long enough to read twice over. */
const NOTICE_MS = 15_000;

/**
 * Owns the engine, its canvas and its input handling, and bridges them to
 * React: it feeds the readout store at a modest rate, and does the writes
 * ViewAddress asks for once the sky stops moving.
 */
export class Viewer {
  readonly engine: SkyEngine;
  readonly motion: SkyMotion;
  readonly controls: SkyControls;
  private readonly renderer: SkyRenderer;
  /** Whether the view is at home, and what the address and the title say. */
  private readonly address: ViewAddress;
  private lastReadout = 0;
  private readonly status = new SkyStatusTracker();
  private statusTimer: ReturnType<typeof setTimeout> | undefined;
  private statusDueAt: number | null = null;
  private copiedTimer: ReturnType<typeof setTimeout> | undefined;
  private noticeTimer: ReturnType<typeof setTimeout> | undefined;
  /** The comparison shown, or null for the plain view. During a drag its split is fractional. */
  private compare: Comparison | null;
  /** The layers switched on in the plain view, kept while comparing. */
  private switchedOn: LayerSet;
  /** Blink's clock. A new one each time comparing starts, so it opens paused on the left. */
  private blink = new Blink();
  /** Wakes the frame loop when blink's next cut falls due. */
  private blinkTimer: ReturnType<typeof setTimeout> | undefined;
  private readonly phone = window.matchMedia(PHONE_QUERY);
  private readonly reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');

  /**
   * `element` takes the pointer and keyboard input for the sky. `canvas` sits
   * inside it and is sized by the stylesheet.
   */
  constructor(
    private readonly element: HTMLElement,
    canvas: HTMLCanvasElement,
  ) {
    const link = readLink(window.location.search);
    const survey = surveyById(link.backdrop);
    this.engine = new SkyEngine(survey);
    this.switchedOn = new Set(link.layers);
    this.engine.setOrder(link.order);
    this.compare = link.compare && forScreen(link.compare, this.phone.matches);
    this.applyComparison();
    // A link that names a view goes there. A bare address opens on the home view.
    if (link.view) this.engine.view.set(link.view);
    this.motion = new SkyMotion(this.engine.view, (moved) => {
      // A move can finish between draws. The address needs to see it while
      // motion is busy, or the view would still count as home.
      if (moved) this.address.frame();
      this.invalidate();
    });
    this.address = new ViewAddress(
      {
        home: link.view === null,
        backdrop: survey.id,
        layers: this.switchedOn,
        order: this.engine.order,
        compare: this.compare,
      },
      {
        view: this.engine.view,
        motion: this.motion,
        writer: {
          // replaceState, not pushState: panning should not fill the back button with stops.
          replace: (query) => window.history.replaceState(null, '', query || window.location.pathname),
          settle: (title) => {
            useViewerStore.setState({ frame: this.engine.snapshot() });
            document.title = title;
          },
        },
      },
    );
    this.controls = new SkyControls(this.motion, element);
    // Last: the renderer measures the canvas at once and reports its size through resize().
    this.renderer = new SkyRenderer(canvas, this.engine.camera, this.engine.root, this.engine.layerGroups, {
      resize: (width, height) => this.resize(width, height),
      frame: (now, dpr, upload) => this.frame(now, dpr, upload),
      restored: () => this.engine.contextRestored(),
      plan: (width) => renderPlan(this.compare && this.blink.drawn(this.compare), this.blink.showing, this.engine.layers, width),
    });
    this.engine.onInvalidate = this.invalidate;
    useViewerStore.setState({ surveyId: survey.id, phone: this.phone.matches });
    this.publishComparison();
    if (link.compareRefused) this.showNotice(COMPARE_REFUSED);
    this.phone.addEventListener('change', this.onPhoneChange);
    this.onMotionPreferenceChange();
    this.reducedMotion.addEventListener('change', this.onMotionPreferenceChange);
    window.addEventListener('popstate', this.onPopState);
    window.addEventListener('online', this.onOnline);
    window.addEventListener('offline', this.updateStatus);
  }

  /** Draw a frame soon. */
  readonly invalidate = (): void => this.renderer.invalidate();

  /**
   * Fit the home view again, if the view is still there. It depends on the
   * viewport's shape and on what the interface covers, so it is refitted on
   * every resize and once the interface is on screen, until the visitor
   * moves. The address needs no update: it names no coordinates while the
   * view is at home (see ViewAddress).
   */
  refitHome(): void {
    if (this.fitHome()) this.invalidate();
  }

  private fitHome(): boolean {
    if (!this.address.refitsHome) return false;
    this.engine.view.set(this.homeView());
    return true;
  }

  /**
   * Called by the renderer when the canvas changes size, first from inside
   * its constructor. It draws a frame after every resize.
   */
  private resize(width: number, height: number): void {
    this.engine.resize(width, height);
    this.fitHome();
  }

  /** Advance input animations and the scene before a frame is drawn. Returns true while another frame is needed. */
  private frame(now: number, dpr: number, upload: (texture: Texture) => boolean): boolean {
    const moving = this.motion.tick(now);
    // True while tiles fade in or wait for upload. Loading progress reaches
    // the UI through the store instead (see updateStatus), debounced off this loop.
    const loading = this.engine.update(now, dpr, upload);
    // After the update, so the tile counts are this frame's. The plan is
    // asked for next, so a cut is drawn in the frame that makes it. Blink
    // cuts to a side only once its tiles are uploaded and faded in, not just
    // arrived. A fresh clock, not the frame's: the update takes time, and a
    // cut that fell due during it must be made now or have a timer set for it.
    const ready = !loading && this.sidesReady();
    if (this.compare?.mode === 'blink' && this.blink.tick(performance.now(), ready)) {
      // A cut may drop the layer a held side kept drawing.
      this.applyComparison();
      this.publishComparison();
    }
    this.wakeForBlink(ready);
    this.afterFrame();
    return moving || loading;
  }

  private afterFrame(): void {
    const now = performance.now();
    if (now - this.lastReadout >= READOUT_INTERVAL_MS) {
      this.lastReadout = now;
      useViewerStore.setState({ frame: this.engine.snapshot() });
    }
    this.updateStatus();
    this.address.frame();
  }

  setSurvey(id: string): void {
    this.address.setBackdrop(this.showSurvey(id));
  }

  /** Show a backdrop by id, falling back as surveyById does. Returns the id shown. */
  private showSurvey(id: string): string {
    const survey = surveyById(id);
    this.engine.setSurvey(survey);
    useViewerStore.setState({ surveyId: survey.id });
    return survey.id;
  }

  /**
   * Switch one layer on or off. The address follows at once. While comparing
   * the switch is kept for the plain view's return, and the sides stay as
   * they are.
   */
  setLayer(layer: LayerId, on: boolean): void {
    this.switchedOn = withLayer(this.switchedOn, layer, on);
    this.applyComparison();
    this.publishComparison();
    this.address.setLayers(this.switchedOn);
  }

  /**
   * Stack the layers in another order, bottom to top. The engine and the
   * address follow at once. Unlike a switch, an order set while comparing
   * is not kept aside: each side draws one layer, so it changes no drawing,
   * but it decides which side's observation the view selects and the page
   * is titled after, as it does for a link that compares (pageMeta in
   * worker/meta.ts).
   */
  setOrder(order: LayerOrder): void {
    if (sameOrder(order, this.engine.order)) return;
    this.engine.setOrder(order);
    this.publishComparison(true);
    this.address.setOrder(this.engine.order);
  }

  /**
   * Show `layer` on one side of the comparison (withSideLayer). A layer on
   * the other side trades places, and blink keeps showing the layer it was.
   * In blink a new layer on the side showing is a cut, and waits for the cap
   * (Blink.compared).
   */
  setSideLayer(side: Side, layer: LayerId): void {
    if (this.compare) this.setComparison(withSideLayer(this.compare, side, layer));
  }

  /**
   * Fly to frame an observation. If its layer is switched off it is switched
   * on first, since flying to an image that is not drawn would show nothing.
   * While comparing, its layer takes a side instead (comparisonShowing). If a
   * larger image from a layer above would hide it and take the selection,
   * its layer moves to the top (orderShowing), for the same reason.
   */
  flyToImage(id: string): void {
    const image = CATALOG_BY_ID.get(id);
    if (!image) return;
    if (this.compare) this.setComparison(comparisonShowing(this.compare, image.layer));
    else if (!this.switchedOn.has(image.layer)) this.setLayer(image.layer, true);
    const footprint = footprintOf(image);
    this.setOrder(orderShowing(footprint, this.engine.view, this.engine.layers, this.engine.order));
    this.motion.flyTo(framingView(footprint, this.engine.view), performance.now());
  }

  /**
   * Start comparing, with the opening comparison for the view
   * (openingComparison): Roman on the right, on the divider at the middle.
   */
  startComparing(): void {
    if (this.compare) return;
    this.clearNotice();
    const { view } = this.engine;
    this.setComparison(openingComparison(view.forward, view.fov, this.engine.stack));
  }

  /** Go back to the plain view, with the layers that were switched on before. */
  stopComparing(): void {
    if (this.compare) this.setComparison(null);
  }

  /**
   * Move the divider, or the fade, to `split` percent of the view for the
   * left side. During a drag the split follows the pointer to a fraction of a
   * percent and the address waits. `final` rounds it to a whole percent and
   * writes the address, once the drag ends or for a key.
   */
  setSplit(split: number, final: boolean): void {
    const compare = this.compare;
    if (!compare || compare.mode === 'blink') return;
    const next = final ? Math.round(clampSplit(split)) : clampSplit(split);
    if (next === compare.split && !final) return;
    this.setComparison({ ...compare, split: next }, final);
  }

  /** Change how the sides are compared. A mode the screen does not offer (modesFor) is ignored. */
  setMode(mode: CompareMode): void {
    const compare = this.compare;
    if (!compare || compare.mode === mode || !modesFor(this.phone.matches).includes(mode)) return;
    this.setComparison({ ...compare, mode });
  }

  /** Trade the sides. The divider stays where it is, and blink keeps showing the same layer. */
  swapSides(): void {
    if (this.compare) this.setComparison(swapSides(this.compare));
  }

  /**
   * A tap on a side's label: on the divider or the fade, that side takes the
   * whole view (wholeViewFor). In blink, that side shows, and blink pauses.
   */
  showSide(side: Side): void {
    const compare = this.compare;
    if (!compare) return;
    if (compare.mode === 'blink') this.blinkPress({ kind: 'show', side });
    else this.setComparison(wholeViewFor(compare, side));
  }

  /** A press on blink's play button or a side, from a click or a key. `repeat` is a held key's repeat, which does nothing. */
  blinkPress(press: BlinkPress, repeat = false): void {
    if (this.compare?.mode !== 'blink') return;
    if (!this.blink.press(press, performance.now(), repeat)) return;
    this.applyComparison();
    this.publishComparison();
    this.wakeForBlink();
    this.invalidate();
  }

  /**
   * Show a comparison, or the plain view for null, and write it to the
   * address unless `write` is false.
   */
  private setComparison(next: Comparison | null, write = true): void {
    const was = this.compare;
    if (next === was) return;
    if (next && !was) this.blink = new Blink();
    // Blink follows a swap, and holds the screen while a new layer on the side showing waits for the cap.
    if (was?.mode === 'blink' && next?.mode === 'blink') this.blink.compared(was, next, performance.now());
    this.compare = next;
    this.applyComparison();
    this.publishComparison();
    this.wakeForBlink();
    if (write) this.address.setCompare(next);
    this.invalidate();
  }

  /**
   * Give the engine the layers the view draws, both sides while comparing,
   * so tiles load for the side out of sight too and a cut or a drag finds
   * them there, and in blink the layer a side still holds (Blink.held). A
   * phone that compares keeps fewer tiles, since it holds two layers' worth.
   */
  private applyComparison(): void {
    const { compare } = this;
    if (compare?.mode !== 'blink') this.blink.stop();
    const held = this.blink.held;
    const sides = compare && comparedLayers(compare);
    this.engine.setLayers(sides ? (held ? [...sides, held] : sides) : this.switchedOn);
    this.engine.setCompact(compare !== null && this.phone.matches);
  }

  /**
   * Tell the store about the comparison, the layers and their order.
   * `reselect` is true when the observation in view may have changed for
   * some other reason than the layers drawn, as a new order can change it.
   */
  private publishComparison(reselect = false): void {
    const state = useViewerStore.getState();
    const blink = { playing: this.blink.playing, showing: this.blink.showing };
    // Until the first frame there is no snapshot to bring up to date.
    const layersChanged = (reselect || state.layers !== this.engine.layers) && state.frame !== null;
    useViewerStore.setState({
      compare: this.compare,
      layers: this.engine.layers,
      switchedOn: this.switchedOn,
      order: this.engine.order,
      blink: state.blink.playing === blink.playing && state.blink.showing === blink.showing ? state.blink : blink,
      // The observation in view is chosen among the layers drawn.
      ...(layersChanged ? { frame: this.engine.snapshot() } : {}),
    });
  }

  /** True once both sides have every tile the view needs, but for ones waiting to retry after failing. */
  private sidesReady(): boolean {
    const compare = this.compare;
    if (!compare) return true;
    return [compare.left, compare.right].every((layer) => {
      const { pending, failing } = this.engine.progress(layer);
      return pending === failing;
    });
  }

  /**
   * Draw a frame when blink's next cut falls due, at once if it already has.
   * A cut that waits on tiles has no time to wake for: their arrival draws
   * the frame. `ready` is whether both sides have the tiles the view needs.
   */
  private wakeForBlink(ready = this.sidesReady()): void {
    clearTimeout(this.blinkTimer);
    const due = this.compare?.mode === 'blink' ? this.blink.dueAt(ready) : null;
    if (due === null) return;
    // Rounded up, since setTimeout drops the fraction, and a frame woken just
    // short of the cut would make no cut.
    this.blinkTimer = setTimeout(this.invalidate, Math.max(0, Math.ceil(due - performance.now())));
  }

  /** Phones compare without blink, so turning a tablet into a phone-sized window leaves blink for the divider. */
  private readonly onPhoneChange = (): void => {
    useViewerStore.setState({ phone: this.phone.matches });
    if (this.compare) this.setComparison(forScreen(this.compare, this.phone.matches));
    this.applyComparison();
  };

  private readonly onMotionPreferenceChange = (): void => {
    this.motion.reducedMotion = this.reducedMotion.matches;
  };

  private showNotice(notice: string): void {
    clearTimeout(this.noticeTimer);
    useViewerStore.setState({ notice });
    this.noticeTimer = setTimeout(() => this.clearNotice(), NOTICE_MS);
  }

  private clearNotice(): void {
    clearTimeout(this.noticeTimer);
    if (useViewerStore.getState().notice !== null) useViewerStore.setState({ notice: null });
  }

  /**
   * Fly back to the overview that shows all six fields. Once there the view
   * is home again: it refits on resize and its address drops the coordinates.
   */
  goHome(): void {
    this.motion.flyTo(this.homeView(), performance.now(), {
      onArrive: () => {
        this.address.arrivedHome();
        // The flight aimed at the home view as it was fitted on takeoff. A
        // resize on the way was not refitted, since the view was not home yet.
        this.fitHome();
      },
    });
  }

  private homeView() {
    return homeView(this.engine.view, this.insets());
  }

  /**
   * What the interface covers, so the home view can keep the fields clear of
   * it. Overlays opt in with a `data-sky-inset` attribute naming their edge.
   */
  private insets(): Insets {
    const stage = this.element.getBoundingClientRect();
    // Room for a marker and the name under it, even where nothing overlaps.
    const insets: Insets = { top: 48, right: 72, bottom: 96, left: 72 };
    for (const node of document.querySelectorAll<HTMLElement>('[data-sky-inset]')) {
      const rect = node.getBoundingClientRect();
      const edge = node.dataset.skyInset;
      // Skip overlays that cannot be worked around (wider than half the screen)
      // and ones that stop short of the middle, where the Milky Way runs.
      if (rect.width === 0 || rect.width > stage.width / 2) continue;
      if (rect.bottom - stage.top < stage.height * 0.4) continue;
      if (edge === 'left') insets.left = Math.max(insets.left, rect.right - stage.left + 56);
      if (edge === 'right') insets.right = Math.max(insets.right, stage.right - rect.left + 56);
    }
    return insets;
  }

  /** The address of the current view, for the share button. */
  shareUrl(): string {
    this.address.writeNow();
    return window.location.href;
  }

  /**
   * Copy the current view's link. Shows "Link copied" for COPIED_MS and
   * returns null, or returns the link when the clipboard refused it, so it
   * can be offered for copying by hand.
   */
  async copyLink(): Promise<string | null> {
    const url = this.shareUrl();
    clearTimeout(this.copiedTimer);
    try {
      await navigator.clipboard.writeText(url);
    } catch {
      // Clipboard access can be refused: no permission, or an insecure origin.
      useViewerStore.setState({ copiedUrl: null });
      return url;
    }
    useViewerStore.setState({ copiedUrl: url });
    this.copiedTimer = setTimeout(() => useViewerStore.setState({ copiedUrl: null }), COPIED_MS);
    return null;
  }

  dispose(): void {
    this.address.dispose();
    clearTimeout(this.copiedTimer);
    clearTimeout(this.statusTimer);
    clearTimeout(this.noticeTimer);
    clearTimeout(this.blinkTimer);
    this.phone.removeEventListener('change', this.onPhoneChange);
    this.reducedMotion.removeEventListener('change', this.onMotionPreferenceChange);
    window.removeEventListener('popstate', this.onPopState);
    window.removeEventListener('online', this.onOnline);
    window.removeEventListener('offline', this.updateStatus);
    this.controls.dispose();
    this.renderer.dispose();
    this.engine.dispose();
  }

  /**
   * Feed the latest tile counts to the status tracker and publish its verdict
   * when it changes. Runs after every frame and again whenever the tracker
   * asks, since frames stop while tiles are in flight.
   */
  private readonly updateStatus = (): void => {
    const now = performance.now();
    const dueAt = this.status.observe(now, this.engine.progress());
    if (dueAt !== this.statusDueAt) {
      clearTimeout(this.statusTimer);
      this.statusDueAt = dueAt;
      if (dueAt !== null) {
        this.statusTimer = setTimeout(() => {
          this.statusDueAt = null;
          this.updateStatus();
        }, dueAt - now);
      }
    }
    const offline = this.status.status === 'failing' && navigator.onLine === false;
    const skyStatus: SkyLoadState = offline ? 'offline' : this.status.status;
    if (useViewerStore.getState().skyStatus !== skyStatus) useViewerStore.setState({ skyStatus });
  };

  /** Back online: retry failed tiles now rather than at the end of their backoff. */
  private readonly onOnline = (): void => {
    this.engine.retryNow();
    this.updateStatus();
  };

  private readonly onPopState = (): void => {
    const next = readLink(window.location.search);
    this.motion.stop();
    this.engine.view.set(next.view ?? this.homeView());
    this.switchedOn = new Set(next.layers);
    this.engine.setOrder(next.order);
    const compare = next.compare && forScreen(next.compare, this.phone.matches);
    // A link never opens playing, so neither does going back to one.
    this.blink = new Blink();
    this.compare = compare;
    this.applyComparison();
    this.publishComparison(true);
    this.wakeForBlink();
    // A notice about the address left behind says nothing true of this one.
    this.clearNotice();
    if (next.compareRefused) this.showNotice(COMPARE_REFUSED);
    // The same reading as the constructor's: no coordinates means the home view.
    this.address.reopened({
      home: next.view === null,
      backdrop: this.showSurvey(next.backdrop),
      layers: this.switchedOn,
      order: this.engine.order,
      compare: this.compare,
    });
    this.invalidate();
  };
}

export const ViewerContext = createContext<Viewer | null>(null);

export function useViewer(): Viewer {
  const viewer = useContext(ViewerContext);
  if (!viewer) throw new Error('useViewer must be used inside ViewerContext');
  return viewer;
}
