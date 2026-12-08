import { createContext, useContext } from 'react';
import type { Texture } from 'three';
import { create } from 'zustand';
import { viewTitle } from '../../shared/brand';
import { CATALOG_BY_ID } from '../../shared/catalog';
import type { Insets } from '../../shared/footprint';
import { linkView } from '../../shared/view-query';
import { SkyControls } from '../viewer/controls';
import { SkyEngine, type FrameSnapshot } from '../viewer/engine';
import { SkyMotion } from '../viewer/motion';
import { SkyRenderer } from '../viewer/renderer';
import { DEFAULT_SURVEY_ID, surveyById } from '../viewer/surveys';
import { SkyStatusTracker, type SkyStatus } from '../viewer/tile-status';
import { formatUrl, parseUrl } from './url-state';

/** Whether the sky has everything it needs. `offline` is a failure while the browser reports no network. */
export type SkyLoadState = SkyStatus | 'offline';

interface ViewerStore {
  /** Throttled copy of the view for the readouts. Null until the first frame. */
  frame: FrameSnapshot | null;
  surveyId: string;
  /** Debounced: changes a few times per load at most, never every frame. */
  skyStatus: SkyLoadState;
  /** The link just copied, for the "Link copied" plate. Clears after COPIED_MS. */
  copiedUrl: string | null;
}

export const useViewerStore = create<ViewerStore>(() => ({
  frame: null,
  surveyId: DEFAULT_SURVEY_ID,
  skyStatus: 'settled',
  copiedUrl: null,
}));

const READOUT_INTERVAL_MS = 80;
const SETTLE_MS = 280;
/** How long "Link copied" stays up. */
const COPIED_MS = 2000;

/**
 * Owns the engine, its canvas and its input handling, and bridges them to
 * React: it feeds the readout store at a modest rate and writes the view to
 * the URL once the sky stops moving.
 */
export class Viewer {
  readonly engine: SkyEngine;
  readonly motion: SkyMotion;
  readonly controls: SkyControls;
  private readonly renderer: SkyRenderer;
  private lastReadout = 0;
  private settleTimer: ReturnType<typeof setTimeout> | undefined;
  private writtenUrl = '';
  private dpr = 1;
  /** The view as of the last frame, to tell a moving sky from tiles fading in. */
  private seen = { lon: NaN, lat: NaN, fov: NaN };
  /** True until the opening view has been fitted to the real viewport. */
  private atHome: boolean;
  private readonly status = new SkyStatusTracker();
  private statusTimer: ReturnType<typeof setTimeout> | undefined;
  private statusDueAt: number | null = null;
  private copiedTimer: ReturnType<typeof setTimeout> | undefined;

  /**
   * `element` takes the pointer and keyboard input for the sky. `canvas` sits
   * inside it and is sized by the stylesheet.
   */
  constructor(
    private readonly element: HTMLElement,
    canvas: HTMLCanvasElement,
  ) {
    const initial = parseUrl(window.location.search);
    const survey = surveyById(initial.surveyId);
    this.engine = new SkyEngine(survey);
    // A link that names a view goes there. A bare address opens on the home view.
    this.atHome = Object.keys(initial.view).length === 0;
    if (!this.atHome) this.engine.view.set(linkView(initial.view));
    this.motion = new SkyMotion(this.engine.view, () => this.invalidate());
    this.controls = new SkyControls(this.motion, element);
    // Last: the renderer measures the canvas at once and reports its size through resize().
    this.renderer = new SkyRenderer(canvas, this.engine.camera, this.engine.root, {
      resize: (width, height) => this.resize(width, height),
      frame: (now, dpr, upload) => this.frame(now, dpr, upload),
    });
    this.engine.onInvalidate = this.invalidate;
    useViewerStore.setState({ surveyId: survey.id });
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
   * view is at home (see writeUrl).
   */
  refitHome(): void {
    if (this.fitHome()) this.invalidate();
  }

  private fitHome(): boolean {
    if (!this.atHome || this.motion.busy) return false;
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
    this.afterFrame(dpr);
    return moving || loading;
  }

  private afterFrame(dpr: number): void {
    this.dpr = dpr;
    const now = performance.now();
    if (now - this.lastReadout >= READOUT_INTERVAL_MS) {
      this.lastReadout = now;
      useViewerStore.setState({ frame: this.engine.snapshot(dpr) });
    }
    this.updateStatus();
    // Frames also render while tiles load and fade, long after the sky has
    // stopped. Only a change of view restarts the wait.
    const { lon, lat, fov } = this.engine.view;
    if (lon !== this.seen.lon || lat !== this.seen.lat || fov !== this.seen.fov) {
      if (this.motion.busy) this.atHome = false;
      this.seen = { lon, lat, fov };
      clearTimeout(this.settleTimer);
      this.settleTimer = setTimeout(this.settle, SETTLE_MS);
    }
  }

  setSurvey(id: string): void {
    const survey = surveyById(id);
    this.engine.setSurvey(survey);
    useViewerStore.setState({ surveyId: survey.id });
    this.writeUrl();
  }

  flyToImage(id: string): void {
    const view = this.engine.viewForImage(id);
    if (view) this.motion.flyTo(view, performance.now());
  }

  /**
   * Fly back to the overview that shows all six fields. Once there the view
   * is home again: it refits on resize and its address drops the coordinates.
   */
  goHome(): void {
    this.motion.flyTo(this.homeView(), performance.now(), {
      onArrive: () => {
        this.atHome = true;
      },
    });
  }

  private homeView() {
    return this.engine.homeView(this.insets());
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
    this.writeUrl();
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
    clearTimeout(this.settleTimer);
    clearTimeout(this.copiedTimer);
    clearTimeout(this.statusTimer);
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

  private readonly settle = (): void => {
    if (this.motion.busy) {
      this.settleTimer = setTimeout(this.settle, SETTLE_MS);
      return;
    }
    const frame = this.engine.snapshot(this.dpr);
    useViewerStore.setState({ frame });
    this.writeUrl();
    this.writeTitle(frame.activeImageId);
  };

  /** Title the page for what is in view, by the same rules as link previews (worker/meta.ts). */
  private writeTitle(activeImageId: string | null): void {
    const active = activeImageId ? CATALOG_BY_ID.get(activeImageId) : undefined;
    document.title = viewTitle(this.atHome, active?.title ?? null);
  }

  private writeUrl(): void {
    // The home view is written without coordinates. It is refitted on every
    // resize, so any written here would go stale, and a link to it should open
    // on the home view fitted to the recipient's own screen.
    const url = formatUrl(this.atHome ? null : this.engine.view.state, this.engine.survey.id);
    if (url === this.writtenUrl) return;
    this.writtenUrl = url;
    // replaceState, not pushState: panning should not fill the back button with stops.
    // An empty query has to be spelled as the path, or the old query would stay.
    window.history.replaceState(null, '', url || window.location.pathname);
  }

  private readonly onPopState = (): void => {
    const next = parseUrl(window.location.search);
    this.motion.stop();
    // Read the address the way the constructor does: no coordinates means the
    // home view, and no bg means the default backdrop.
    this.atHome = Object.keys(next.view).length === 0;
    this.engine.view.set(this.atHome ? this.homeView() : linkView(next.view));
    this.setSurvey(next.surveyId ?? DEFAULT_SURVEY_ID);
    this.invalidate();
  };
}

export const ViewerContext = createContext<Viewer | null>(null);

export function useViewer(): Viewer {
  const viewer = useContext(ViewerContext);
  if (!viewer) throw new Error('useViewer must be used inside ViewerContext');
  return viewer;
}
