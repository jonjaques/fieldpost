import { createContext, useContext } from 'react';
import type { Texture } from 'three';
import { create } from 'zustand';
import { CATALOG_BY_ID } from '../../shared/catalog';
import { footprintOf, framingView, homeView, type Insets } from '../../shared/footprint';
import { ALL_LAYERS, withLayer, type LayerId, type LayerSet } from '../../shared/layers';
import { readLink } from '../../shared/link';
import { SkyControls } from '../viewer/controls';
import { SkyEngine, type FrameSnapshot } from '../viewer/engine';
import { SkyMotion } from '../viewer/motion';
import { renderPlan } from '../viewer/render-plan';
import { SkyRenderer } from '../viewer/renderer';
import { DEFAULT_SURVEY_ID, surveyById } from '../viewer/surveys';
import { SkyStatusTracker, type SkyStatus } from '../viewer/tile-status';
import { ViewAddress } from './view-address';

/** Whether the sky has everything it needs. `offline` is a failure while the browser reports no network. */
export type SkyLoadState = SkyStatus | 'offline';

interface ViewerStore {
  /** Throttled copy of the view for the readouts. Null until the first frame. */
  frame: FrameSnapshot | null;
  surveyId: string;
  /** The layers switched on, as the engine has them. */
  layers: LayerSet;
  /** Debounced: changes a few times per load at most, never every frame. */
  skyStatus: SkyLoadState;
  /** The link just copied, for the "Link copied" plate. Clears after COPIED_MS. */
  copiedUrl: string | null;
}

export const useViewerStore = create<ViewerStore>(() => ({
  frame: null,
  surveyId: DEFAULT_SURVEY_ID,
  layers: ALL_LAYERS,
  skyStatus: 'settled',
  copiedUrl: null,
}));

const READOUT_INTERVAL_MS = 80;
/** How long "Link copied" stays up. */
const COPIED_MS = 2000;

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
    this.engine.setLayers(link.layers);
    // A link that names a view goes there. A bare address opens on the home view.
    if (link.view) this.engine.view.set(link.view);
    this.motion = new SkyMotion(this.engine.view, () => this.invalidate());
    this.address = new ViewAddress(
      { home: link.view === null, backdrop: survey.id, layers: this.engine.layers },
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
      plan: (width) => renderPlan(null, 'left', this.engine.layers, width),
    });
    this.engine.onInvalidate = this.invalidate;
    useViewerStore.setState({ surveyId: survey.id, layers: this.engine.layers });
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

  /** Switch one layer on or off. The address follows at once. */
  setLayer(layer: LayerId, on: boolean): void {
    this.address.setLayers(this.showLayers(withLayer(this.engine.layers, layer, on)));
  }

  /** Show these layers and tell the store. Returns the set the engine keeps. */
  private showLayers(layers: LayerSet): LayerSet {
    this.engine.setLayers(layers);
    useViewerStore.setState({ layers: this.engine.layers, frame: this.engine.snapshot() });
    return this.engine.layers;
  }

  /**
   * Fly to frame an observation. If its layer is switched off it is switched
   * on first, since flying to an image that is not drawn would show nothing.
   */
  flyToImage(id: string): void {
    const image = CATALOG_BY_ID.get(id);
    if (!image) return;
    if (!this.engine.layers.has(image.layer)) this.setLayer(image.layer, true);
    this.motion.flyTo(framingView(footprintOf(image), this.engine.view), performance.now());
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
    // The same reading as the constructor's: no coordinates means the home view.
    this.address.reopened(next.view === null, this.showSurvey(next.backdrop), this.showLayers(next.layers));
    this.invalidate();
  };
}

export const ViewerContext = createContext<Viewer | null>(null);

export function useViewer(): Viewer {
  const viewer = useContext(ViewerContext);
  if (!viewer) throw new Error('useViewer must be used inside ViewerContext');
  return viewer;
}
