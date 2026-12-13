import { DEG, galacticToVec, radecToVec, separation, vecToGalactic, type Vec3 } from '../sky/coords';
import { MAX_FOV, clampFov, wrapDegrees, type SkyView, type ViewState } from './view';

/** A point of the viewport in CSS pixels from its top-left corner. */
export interface Point {
  x: number;
  y: number;
}

export interface FlightOptions {
  /** How long the trip takes. By default it follows the length of the path. */
  durationMs?: number;
  /** Runs if the flight lands. Not if something cuts it short. */
  onArrive?: () => void;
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
  onArrive: (() => void) | undefined;
}

interface Zoom extends Point {
  /** Field of view in degrees. */
  target: number;
  anchor: Vec3;
}

const ZOOM_EASE_MS = 90;
/** The widest a fly-to pulls back. The flat-sky path asks for more on the longest trips. */
const FLIGHT_MAX_FOV = MAX_FOV * 0.75;
const INERTIA_DECAY_MS = 320;

/**
 * How a SkyView moves: fly-to, eased zoom, dragging, pinching and the inertia
 * a quick drag leaves behind. It knows nothing of the DOM and reads no clock.
 * Whatever depends on time takes the time, in milliseconds on one clock, as an
 * argument: `tick` from the frame loop, the rest from whoever calls them.
 *
 * Dragging holds the sky: the point grabbed stays under the pointer. Zooming
 * keeps the point under the cursor (or between two fingers) fixed.
 *
 * A flight, a nudge and `stop` take the sky out of the hand. A pointer still
 * down lets go, and holds again only once a pointer is pressed afresh. Left
 * holding, it would drag the view back to where it was grabbed, partway
 * through the trip or after it.
 *
 * Every call that starts or changes motion asks for a frame through
 * `onChange`. The frame loop then calls `tick` until it returns false. A
 * move that can finish between frames reports `onChange(true)` with the
 * view already moved and `busy` still true, before any arrival callbacks.
 */
export class SkyMotion {
  /** The pointers holding the sky, as of the last press, drag or release. Empty once they have let go. */
  private held: readonly Point[] = [];
  private dragAnchor: Vec3 | null = null;
  private pinch: { distance: number; fov: number; anchor: Vec3 } | null = null;
  private samples: { t: number; x: number; y: number }[] = [];
  private inertia: { vx: number; vy: number } | null = null;
  private zoom: Zoom | null = null;
  private flight: Flight | null = null;
  private reduced = false;
  private lastTick = 0;
  private readonly arrivalListeners = new Set<() => void>();

  constructor(
    readonly view: SkyView,
    private readonly onChange: (moved?: boolean) => void,
  ) {}

  /** Whether flights, zooms and nudges take one step and drags stop on release. */
  get reducedMotion(): boolean {
    return this.reduced;
  }

  /** Turning it on finishes flights and zooms and stops glides without letting go of a drag or pinch. */
  set reducedMotion(reduced: boolean) {
    if (this.reduced === reduced) return;
    this.reduced = reduced;
    if (!reduced) return;
    this.samples = [];
    this.inertia = null;
    this.lastTick = 0;
    if (this.flight || this.zoom) this.start();
  }

  /** True while a pointer holds the sky or anything is still moving. */
  get busy(): boolean {
    return this.held.length > 0 || !!this.inertia || !!this.zoom || !!this.flight;
  }

  /**
   * Advance the motion to `now`. Returns true if another frame is needed.
   * When a flight lands here it is cleared before its arrival callbacks run,
   * so they, and anything later in the same frame, see `busy` without it.
   */
  tick(now: number): boolean {
    const dt = this.lastTick ? Math.min(64, now - this.lastTick) : 16;
    this.lastTick = now;
    const { view } = this;

    if (this.flight) {
      const f = this.flight;
      // A flight given no duration lands on its first tick. Dividing by it
      // would give NaN when that tick comes at the start time, and send NaN to the view.
      const t = f.duration > 0 ? Math.min(1, (now - f.start) / f.duration) : 1;
      const e = t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2;
      this.placeFlight(f, e);
      if (t >= 1) this.land(f);
    }

    if (this.zoom) {
      const z = this.zoom;
      const target = Math.log(z.target);
      const current = Math.log(view.fov);
      const next = current + (target - current) * (1 - Math.exp(-dt / ZOOM_EASE_MS));
      const done = Math.abs(target - next) < 1e-4;
      this.placeZoom(z, done ? z.target : Math.exp(next));
      if (done) this.zoom = null;
    }

    if (this.inertia) {
      const v = this.inertia;
      this.pan(v.vx * dt, v.vy * dt);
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
   * Fly to a view, starting at `now`. The trip runs along galactic longitude
   * and latitude, so the horizon stays level the whole way. Position and zoom
   * follow one path (see zoomPath) that pulls back first, crosses at a wide
   * field and closes in at the end, so a deep close-up never whips across the sky.
   *
   * The flight lands when it reaches the target, and then runs `onArrive` and
   * every arrival listener. With reduced motion this happens before flyTo
   * returns, even with an explicit duration. A flight cut short by `stop`,
   * a press, a zoom, a nudge or another flight runs neither callback.
   *
   * Pointers held down when it starts let go of the sky (see `stop`), so `busy`
   * is false the moment it lands.
   */
  flyTo(target: ViewState, now: number, options: FlightOptions = {}): void {
    const { durationMs, onArrive } = options;
    const { view } = this;
    this.stop();
    const [lon, lat] = vecToGalactic(radecToVec(target.ra, target.dec));
    const angle = separation(view.forward, galacticToVec(lon, lat)) / DEG;
    const fov = clampFov(target.fov);
    const path = zoomPath(view.fov, fov, angle);
    // Each unit of path length is the same amount of apparent motion, so the
    // duration follows it, within limits that keep hops brisk and long trips bearable.
    const duration = durationMs ?? Math.max(600, Math.min(3600, 450 + path.length * 260));
    this.flight = {
      lonFrom: view.lon,
      // The short way round, across longitude 0 when that is nearer.
      lonDelta: wrapDegrees(lon - view.lon),
      latFrom: view.lat,
      latDelta: lat - view.lat,
      path,
      maxFov: Math.max(FLIGHT_MAX_FOV, view.fov, fov),
      start: now,
      duration,
      onArrive,
    };
    this.start();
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

  /**
   * Zoom by a factor (below 1 zooms in) about a viewport point. Cuts
   * a flight short and stops inertia. A zoom still easing keeps going from
   * its target, so steps add up.
   */
  zoomBy(factor: number, x = this.view.width / 2, y = this.view.height / 2): void {
    this.zoomTo((this.zoom ? this.zoom.target : this.view.fov) * factor, this.view.screenToWorld(x, y), x, y);
  }

  /**
   * Zoom by `delta` in natural log of the field (below 0 zooms in) about the
   * cursor, as one wheel event does. While a zoom eases and the cursor stays
   * within 2 px of the last wheel event, it keeps its anchor, so a long
   * scroll homes in on one spot instead of drifting with rounding.
   */
  wheel(delta: number, x: number, y: number): void {
    const z = this.zoom;
    const same = z && Math.abs(z.x - x) < 2 && Math.abs(z.y - y) < 2;
    const anchor = same ? z.anchor : this.view.screenToWorld(x, y);
    this.zoomTo((z ? z.target : this.view.fov) * Math.exp(delta), anchor, x, y);
  }

  /**
   * Push the view by `dx` and `dy` times the short side of the viewport,
   * in screen directions, as an arrow key does. The view glides to a stop
   * unless motion is reduced. Cancels other motion and releases held pointers.
   */
  nudge(dx: number, dy: number): void {
    const step = Math.min(this.view.width, this.view.height);
    this.stop();
    this.inertia = { vx: (dx * step) / INERTIA_DECAY_MS, vy: (dy * step) / INERTIA_DECAY_MS };
    this.start();
  }

  /**
   * A pointer went down. `pointers` are all those now down, the new one
   * included, and any that had let go. Cancels everything that moves and
   * grabs the sky: one pointer drags, two or more pinch.
   */
  press(pointers: readonly Point[]): void {
    this.stop();
    this.grab(pointers);
    this.onChange();
  }

  /**
   * Pointers that are down moved, at `now`. `pointers` are all of them, in
   * the order of the last press or release. Recent drag positions are kept to
   * judge the speed of the release. Does nothing if they have let go.
   */
  drag(pointers: readonly Point[], now: number): void {
    if (this.held.length === 0) return;
    this.held = pointers;
    const { view } = this;
    const [a, b] = pointers;
    if (this.pinch && a && b) {
      const distance = Math.max(1, Math.hypot(a.x - b.x, a.y - b.y));
      view.set({ fov: (this.pinch.fov * this.pinch.distance) / distance });
      view.panToKeep(this.pinch.anchor, (a.x + b.x) / 2, (a.y + b.y) / 2);
    } else if (this.dragAnchor && a) {
      view.panToKeep(this.dragAnchor, a.x, a.y);
      if (!this.reduced) {
        this.samples.push({ t: now, x: a.x, y: a.y });
        while (this.samples.length > 2 && now - this.samples[0]!.t > 120) this.samples.shift();
      }
    }
    this.onChange(true);
  }

  /**
   * A pointer came up at `now`. `pointers` are those still down. The last
   * one up lets go, gliding on if the drag was still moving quickly. Any
   * left keep holding the sky from where they are. Does nothing if they had
   * let go already.
   */
  release(pointers: readonly Point[], now: number): void {
    if (this.held.length === 0) return;
    if (pointers.length === 0) {
      this.held = pointers;
      const first = this.samples[0];
      const last = this.samples[this.samples.length - 1];
      if (this.dragAnchor && first && last && last.t - first.t > 16 && now - last.t < 60) {
        const vx = (last.x - first.x) / (last.t - first.t);
        const vy = (last.y - first.y) / (last.t - first.t);
        if (Math.hypot(vx, vy) > 0.15) this.inertia = { vx, vy };
      }
      this.dragAnchor = null;
      this.pinch = null;
    } else {
      this.grab(pointers);
    }
    this.onChange();
  }

  /**
   * Stop everything: cut short a flight, stop zoom and inertia, and let go of
   * the sky. `busy` is false afterward. Pointers still down do nothing more
   * until one is pressed, so whoever moves the view next is not dragged back.
   */
  stop(): void {
    this.flight = null;
    this.inertia = null;
    this.zoom = null;
    this.held = [];
    this.dragAnchor = null;
    this.pinch = null;
    this.samples = [];
  }

  /** Ask for the first frame, taking the whole step now if motion is reduced. */
  private start(): void {
    if (!this.reduced) {
      this.onChange();
      return;
    }
    const { flight, zoom, inertia } = this;
    if (flight) {
      this.placeFlight(flight, 1);
      this.land(flight);
      return;
    }
    if (zoom) this.placeZoom(zoom, zoom.target);
    // Only a key can start a glide here. Its full distance is the integral of its decaying speed.
    if (inertia) this.pan(inertia.vx * INERTIA_DECAY_MS, inertia.vy * INERTIA_DECAY_MS);
    this.onChange(true);
    this.inertia = null;
    this.zoom = null;
  }

  private placeFlight(f: Flight, t: number): void {
    const { progress, fov } = f.path.at(t);
    this.view.setGalactic(f.lonFrom + f.lonDelta * progress, f.latFrom + f.latDelta * progress, Math.min(f.maxFov, fov));
  }

  private placeZoom(zoom: Zoom, fov: number): void {
    this.view.set({ fov });
    this.view.panToKeep(zoom.anchor, zoom.x, zoom.y);
  }

  private pan(dx: number, dy: number): void {
    const { view } = this;
    const cx = view.width / 2;
    const cy = view.height / 2;
    view.panToKeep(view.screenToWorld(cx, cy), cx + dx, cy + dy);
  }

  /** The one way a flight ends with its arrival callbacks: cleared first, so `busy` no longer counts it. */
  private land(flight: Flight): void {
    // A slow first frame can be the landing. Report the destination while
    // busy so the share link leaves home even if no earlier frame moved.
    this.onChange(true);
    this.flight = null;
    flight.onArrive?.();
    for (const listener of this.arrivalListeners) listener();
  }

  private zoomTo(fov: number, anchor: Vec3, x: number, y: number): void {
    this.flight = null;
    this.inertia = null;
    this.zoom = { target: clampFov(fov), anchor, x, y };
    this.start();
  }

  /** Re-anchor after the set of held pointers changes. */
  private grab(pointers: readonly Point[]): void {
    this.held = pointers;
    this.samples = [];
    const [a, b] = pointers;
    if (a && b) {
      this.dragAnchor = null;
      this.pinch = {
        distance: Math.max(1, Math.hypot(a.x - b.x, a.y - b.y)),
        fov: this.view.fov,
        anchor: this.view.screenToWorld((a.x + b.x) / 2, (a.y + b.y) / 2),
      };
    } else if (a) {
      this.pinch = null;
      this.dragAnchor = this.view.screenToWorld(a.x, a.y);
    }
  }
}

/** How strongly a flight trades zooming for panning. √2 is the value van Wijk and Nuij found most comfortable. */
const RHO = Math.SQRT2;

interface ZoomPath {
  /**
   * The path's length in van Wijk's units. Proportional to how long the trip
   * should take at an even apparent speed: each unit is a fixed number of
   * screen widths of travel.
   */
  length: number;
  /**
   * Where the camera is at `t` from 0 to 1 along the path: the share of the
   * angular trip covered so far, and the field of view in degrees.
   */
  at(t: number): { progress: number; fov: number };
}

/**
 * The path a fly-to takes through position and zoom together, from a field of
 * `fovFrom` to a field of `fovTo`, both in degrees, across an angular distance
 * of `distance` degrees. It follows van Wijk and Nuij, "Smooth and efficient
 * zooming and panning" (IEEE InfoVis 2003), the same path d3.interpolateZoom
 * follows.
 *
 * Moving the camera a fixed angle sweeps past more screens the narrower the
 * field, so a deep close-up that pans while it zooms out whips the sky past in
 * a blur. This path keeps the apparent speed even instead: it pulls back
 * first, crosses at a wide field, then closes in on the destination. Short
 * hops barely pull back at all, and a pure zoom does not move. flyTo eases
 * the trip in and out along it.
 *
 * The model treats the sky as flat, measuring both the trip and the field in
 * degrees. That holds at every field where the speed matters. For the longest
 * trips the peak field can exceed what the projection can show, which is why
 * a flight caps it at FLIGHT_MAX_FOV.
 */
function zoomPath(fovFrom: number, fovTo: number, distance: number, rho = RHO): ZoomPath {
  const w0 = fovFrom;
  const w1 = fovTo;
  const u1 = distance;
  const rho2 = rho * rho;

  // Nowhere to go but in or out: the closed form divides by the distance.
  if (u1 < 1e-9 * Math.min(w0, w1)) {
    const length = Math.abs(Math.log(w1 / w0)) / rho;
    return {
      length,
      // Land exactly here too: the exponential misses the far end by rounding.
      at: (t) => (t >= 1 ? { progress: 1, fov: w1 } : { progress: t, fov: w0 * Math.exp(Math.log(w1 / w0) * t) }),
    };
  }

  const b0 = (w1 * w1 - w0 * w0 + rho2 * rho2 * u1 * u1) / (2 * w0 * rho2 * u1);
  const b1 = (w1 * w1 - w0 * w0 - rho2 * rho2 * u1 * u1) / (2 * w1 * rho2 * u1);
  // The paper writes these as ln(√(b² + 1) − b), which loses precision when b
  // is large and positive, as it is for a long trip out of a close-up.
  const r0 = -Math.asinh(b0);
  const r1 = -Math.asinh(b1);
  const length = (r1 - r0) / rho;
  const coshR0 = Math.cosh(r0);
  const sinhR0 = Math.sinh(r0);

  return {
    length,
    at(t) {
      const s = t * length;
      const u = (w0 / rho2) * (coshR0 * Math.tanh(rho * s + r0) - sinhR0);
      const fov = (w0 * coshR0) / Math.cosh(rho * s + r0);
      // Land exactly: the closed form drifts by rounding at the far end.
      if (t >= 1) return { progress: 1, fov: w1 };
      // A near-pure zoom across a sliver of sky makes b huge, and u then cancels
      // to rounding noise that can read as several times the trip. Keep it in range.
      return { progress: Math.min(1, Math.max(0, u / u1)), fov };
    },
  };
}
