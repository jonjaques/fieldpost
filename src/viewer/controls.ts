import { DEG, galacticToVec, radecToVec, separation, vecToGalactic, type Vec3 } from '../sky/coords';
import { zoomPath, type ZoomPath } from './flight';
import { MAX_FOV, MIN_FOV, wrapDegrees, type SkyView, type ViewState } from './view';

interface Pointer {
  x: number;
  y: number;
}

interface Flight {
  lonFrom: number;
  lonDelta: number;
  latFrom: number;
  latDelta: number;
  path: ZoomPath;
  /** The widest the path may pull back: FLIGHT_MAX_FOV, or either end if wider. */
  maxFov: number;
  start: number;
  duration: number;
  /** Runs when the flight lands. Not when something cuts it short. */
  onArrive: (() => void) | undefined;
}

const ZOOM_EASE_MS = 90;
/** The widest a fly-to pulls back. The flat-sky path asks for more on the longest trips. */
const FLIGHT_MAX_FOV = MAX_FOV * 0.75;
const INERTIA_DECAY_MS = 320;

/** True when an arrow key pressed on `target` scrolls it, or something it sits in, natively. */
function scrollsWithKey(target: EventTarget | null, key: string): boolean {
  const vertical = key === 'ArrowUp' || key === 'ArrowDown';
  if (!vertical && key !== 'ArrowLeft' && key !== 'ArrowRight') return false;
  for (let node = target instanceof Element ? target : null; node; node = node.parentElement) {
    // More than a pixel of room: fractional layout can leave a stray pixel of overflow.
    const room = vertical ? node.scrollHeight - node.clientHeight : node.scrollWidth - node.clientWidth;
    if (room <= 1) continue;
    const style = getComputedStyle(node);
    const overflow = vertical ? style.overflowY : style.overflowX;
    if (overflow === 'auto' || overflow === 'scroll') return true;
  }
  return false;
}

/**
 * Pointer, wheel, touch and keyboard input for a SkyView, plus the animations
 * that follow from them: eased zoom, drag inertia and fly-to.
 *
 * Dragging holds the sky: the point grabbed stays under the pointer. Zooming
 * keeps the point under the cursor (or between two fingers) fixed.
 */
export class SkyControls {
  private readonly pointers = new Map<number, Pointer>();
  private dragAnchor: Vec3 | null = null;
  private pinch: { distance: number; fov: number; anchor: Vec3 } | null = null;
  private samples: { t: number; x: number; y: number }[] = [];
  private inertia: { vx: number; vy: number } | null = null;
  private zoom: { target: number; anchor: Vec3; x: number; y: number } | null = null;
  private flight: Flight | null = null;
  private lastTick = 0;
  private readonly abort = new AbortController();
  private readonly arrivalListeners = new Set<() => void>();

  constructor(
    private readonly view: SkyView,
    private readonly element: HTMLElement,
    private readonly onChange: () => void,
  ) {
    const options = { signal: this.abort.signal };
    element.addEventListener('pointerdown', this.onPointerDown, options);
    element.addEventListener('pointermove', this.onPointerMove, options);
    element.addEventListener('pointerup', this.onPointerUp, options);
    element.addEventListener('pointercancel', this.onPointerUp, options);
    element.addEventListener('wheel', this.onWheel, { ...options, passive: false });
    element.addEventListener('dblclick', this.onDoubleClick, options);
    window.addEventListener('keydown', this.onKeyDown, options);
    element.style.touchAction = 'none';
    element.style.cursor = 'grab';
  }

  dispose(): void {
    this.abort.abort();
    this.arrivalListeners.clear();
  }

  /** True while the user is dragging or an animation is running. */
  get busy(): boolean {
    return this.pointers.size > 0 || !!this.inertia || !!this.zoom || !!this.flight;
  }

  /** Advance animations. Returns true if another frame is needed. */
  tick(now: number): boolean {
    const dt = this.lastTick ? Math.min(64, now - this.lastTick) : 16;
    this.lastTick = now;
    const { view } = this;

    if (this.flight) {
      const f = this.flight;
      const t = Math.min(1, (now - f.start) / f.duration);
      const e = t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2;
      const { progress, fov } = f.path.at(e);
      view.setGalactic(f.lonFrom + f.lonDelta * progress, f.latFrom + f.latDelta * progress, Math.min(f.maxFov, fov));
      if (t >= 1) {
        this.flight = null;
        f.onArrive?.();
        for (const listener of this.arrivalListeners) listener();
      }
    }

    if (this.zoom) {
      const z = this.zoom;
      const current = Math.log(view.fov);
      const next = current + (z.target - current) * (1 - Math.exp(-dt / ZOOM_EASE_MS));
      const done = Math.abs(z.target - next) < 1e-4;
      view.set({ fov: Math.exp(done ? z.target : next) });
      view.panToKeep(z.anchor, z.x, z.y);
      if (done) this.zoom = null;
    }

    if (this.inertia) {
      const v = this.inertia;
      const cx = view.width / 2;
      const cy = view.height / 2;
      view.panToKeep(view.screenToWorld(cx, cy), cx + v.vx * dt, cy + v.vy * dt);
      const decay = Math.exp(-dt / INERTIA_DECAY_MS);
      v.vx *= decay;
      v.vy *= decay;
      if (Math.hypot(v.vx, v.vy) < 0.01) this.inertia = null;
    }

    const animating = !!this.flight || !!this.zoom || !!this.inertia;
    if (!animating) this.lastTick = 0;
    return animating;
  }

  /**
   * Animate to a view. The trip runs along galactic longitude and latitude, so
   * the horizon stays level the whole way. Position and zoom follow one path
   * (see flight.ts) that pulls back first, crosses at a wide field and closes
   * in at the end, so a deep close-up never whips across the sky.
   *
   * `onArrive` runs if the flight lands, and not if a drag, a zoom or another
   * flight cuts it short.
   */
  flyTo(target: ViewState, options: { durationMs?: number; onArrive?: () => void } = {}): void {
    const { durationMs, onArrive } = options;
    const { view } = this;
    this.stop();
    const [lon, lat] = vecToGalactic(radecToVec(target.ra, target.dec));
    const angle = separation(view.forward, galacticToVec(lon, lat)) / DEG;
    const fov = Math.max(MIN_FOV, Math.min(MAX_FOV, target.fov));
    const path = zoomPath(view.fov, fov, angle);
    // Each unit of path length is the same amount of apparent motion, so the
    // duration follows it, within limits that keep hops brisk and long trips bearable.
    const duration = durationMs ?? Math.max(600, Math.min(3600, 450 + path.length * 260));
    this.flight = {
      lonFrom: view.lon,
      lonDelta: wrapDegrees(lon - view.lon),
      latFrom: view.lat,
      latDelta: lat - view.lat,
      path,
      maxFov: Math.max(FLIGHT_MAX_FOV, view.fov, fov),
      start: performance.now(),
      duration,
      onArrive,
    };
    this.onChange();
  }

  /** Zoom by a factor (below 1 zooms in) about a viewport point, eased. */
  zoomBy(factor: number, x = this.view.width / 2, y = this.view.height / 2): void {
    this.flight = null;
    this.inertia = null;
    const base = this.zoom ? this.zoom.target : Math.log(this.view.fov);
    const target = Math.max(Math.log(MIN_FOV), Math.min(Math.log(MAX_FOV), base + Math.log(factor)));
    this.zoom = { target, anchor: this.view.screenToWorld(x, y), x, y };
    this.onChange();
  }

  /**
   * Zoom with the wheel over another element too, such as an overlay that
   * sits on top of the sky. Returns a function that stops listening.
   */
  listenForWheel(element: HTMLElement): () => void {
    element.addEventListener('wheel', this.onWheel, { signal: this.abort.signal, passive: false });
    return () => element.removeEventListener('wheel', this.onWheel);
  }

  /**
   * Call `listener` each time any fly-to lands, on top of that flight's own
   * `onArrive`. Like it, a flight cut short does not count. Returns a function
   * that stops listening.
   */
  listenForArrival(listener: () => void): () => void {
    this.arrivalListeners.add(listener);
    return () => this.arrivalListeners.delete(listener);
  }

  /** Cancel every running animation. */
  stop(): void {
    this.flight = null;
    this.inertia = null;
    this.zoom = null;
  }

  private local(event: MouseEvent): Pointer {
    const rect = this.element.getBoundingClientRect();
    return { x: event.clientX - rect.left, y: event.clientY - rect.top };
  }

  private readonly onPointerDown = (event: PointerEvent): void => {
    if (event.pointerType === 'mouse' && event.button !== 0) return;
    this.element.setPointerCapture(event.pointerId);
    this.stop();
    this.pointers.set(event.pointerId, this.local(event));
    this.beginGesture();
    this.element.style.cursor = 'grabbing';
    this.onChange();
  };

  private readonly onPointerMove = (event: PointerEvent): void => {
    const pointer = this.pointers.get(event.pointerId);
    if (!pointer) return;
    Object.assign(pointer, this.local(event));
    const { view } = this;

    if (this.pinch && this.pointers.size >= 2) {
      const [a, b] = [...this.pointers.values()] as [Pointer, Pointer];
      const distance = Math.max(1, Math.hypot(a.x - b.x, a.y - b.y));
      view.set({ fov: (this.pinch.fov * this.pinch.distance) / distance });
      view.panToKeep(this.pinch.anchor, (a.x + b.x) / 2, (a.y + b.y) / 2);
    } else if (this.dragAnchor) {
      view.panToKeep(this.dragAnchor, pointer.x, pointer.y);
      const now = performance.now();
      this.samples.push({ t: now, x: pointer.x, y: pointer.y });
      while (this.samples.length > 2 && now - this.samples[0]!.t > 120) this.samples.shift();
    }
    this.onChange();
  };

  private readonly onPointerUp = (event: PointerEvent): void => {
    if (!this.pointers.delete(event.pointerId)) return;
    if (this.element.hasPointerCapture(event.pointerId)) this.element.releasePointerCapture(event.pointerId);

    if (this.pointers.size === 0) {
      this.element.style.cursor = 'grab';
      const first = this.samples[0];
      const last = this.samples[this.samples.length - 1];
      const now = performance.now();
      if (this.dragAnchor && first && last && last.t - first.t > 16 && now - last.t < 60) {
        const vx = (last.x - first.x) / (last.t - first.t);
        const vy = (last.y - first.y) / (last.t - first.t);
        if (Math.hypot(vx, vy) > 0.15) this.inertia = { vx, vy };
      }
      this.dragAnchor = null;
      this.pinch = null;
    } else {
      this.beginGesture();
    }
    this.onChange();
  };

  /** Re-anchor after the set of active pointers changes. */
  private beginGesture(): void {
    const points = [...this.pointers.values()];
    this.samples = [];
    if (points.length >= 2) {
      const [a, b] = points as [Pointer, Pointer];
      this.dragAnchor = null;
      this.pinch = {
        distance: Math.max(1, Math.hypot(a.x - b.x, a.y - b.y)),
        fov: this.view.fov,
        anchor: this.view.screenToWorld((a.x + b.x) / 2, (a.y + b.y) / 2),
      };
    } else if (points.length === 1) {
      this.pinch = null;
      this.dragAnchor = this.view.screenToWorld(points[0]!.x, points[0]!.y);
    }
  }

  private readonly onWheel = (event: WheelEvent): void => {
    event.preventDefault();
    const { x, y } = this.local(event);
    const lines = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? this.view.height : 1;
    // Trackpad pinches arrive as ctrl+wheel with small deltas.
    const rate = event.ctrlKey ? 0.012 : 0.0018;
    const delta = Math.max(-240, Math.min(240, event.deltaY * lines)) * rate;
    this.flight = null;
    this.inertia = null;
    const base = this.zoom ? this.zoom.target : Math.log(this.view.fov);
    const target = Math.max(Math.log(MIN_FOV), Math.min(Math.log(MAX_FOV), base + delta));
    // Keep the existing anchor while the cursor stays put, so a long scroll
    // homes in on one spot instead of drifting with rounding.
    const same = this.zoom && Math.abs(this.zoom.x - x) < 2 && Math.abs(this.zoom.y - y) < 2;
    const anchor = same ? this.zoom!.anchor : this.view.screenToWorld(x, y);
    this.zoom = { target, anchor, x, y };
    this.onChange();
  };

  private readonly onDoubleClick = (event: MouseEvent): void => {
    const { x, y } = this.local(event);
    this.zoomBy(event.shiftKey ? 2.5 : 0.4, x, y);
  };

  private readonly onKeyDown = (event: KeyboardEvent): void => {
    // A focused widget that has already used the key keeps it. The backdrop
    // picker, for one, moves between its options with the arrows.
    if (event.defaultPrevented) return;
    const target = event.target as HTMLElement | null;
    if (target && (target.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName))) return;
    if (event.metaKey || event.ctrlKey || event.altKey) return;
    // So does a list that scrolls. Taking its arrows would leave it out of reach of the keyboard.
    if (scrollsWithKey(event.target, event.key)) return;
    const { view } = this;
    const step = Math.min(view.width, view.height) * 0.18;
    const cx = view.width / 2;
    const cy = view.height / 2;
    const pan = (dx: number, dy: number) => {
      this.stop();
      this.inertia = { vx: dx / INERTIA_DECAY_MS, vy: dy / INERTIA_DECAY_MS };
      this.onChange();
    };
    switch (event.key) {
      case 'ArrowLeft': pan(step, 0); break;
      case 'ArrowRight': pan(-step, 0); break;
      case 'ArrowUp': pan(0, step); break;
      case 'ArrowDown': pan(0, -step); break;
      case '+': case '=': this.zoomBy(0.5, cx, cy); break;
      case '-': case '_': this.zoomBy(2, cx, cy); break;
      default: return;
    }
    event.preventDefault();
  };
}
