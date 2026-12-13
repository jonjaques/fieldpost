import { afterEach, beforeEach, describe, expect, spyOn, test, type Mock } from 'bun:test';
import { DEG, galacticToVec, separation, vecToRadec } from '../src/sky/coords';
import { SkyMotion, type Point } from '../src/viewer/motion';
import { MAX_FOV, MIN_FOV, SkyView, wrapDegrees, type ViewState } from '../src/viewer/view';

const FLIGHT_MAX_FOV = MAX_FOV * 0.75;
const FRAME = 16;

// The motion runs on the time it is given. Any read of a global clock fails the test that made it.
let clocks: Mock<() => number>[] = [];
beforeEach(() => {
  const trap = () => {
    throw new Error('SkyMotion read a global clock');
  };
  clocks = [spyOn(performance, 'now').mockImplementation(trap), spyOn(Date, 'now').mockImplementation(trap)];
});
afterEach(() => {
  for (const clock of clocks) clock.mockRestore();
});

function setup(lon = 30, lat = 0, fov = 10) {
  const view = new SkyView();
  view.resize(1200, 800);
  view.setGalactic(lon, lat, fov);
  let changes = 0;
  const motion = new SkyMotion(view, () => changes++);
  return { view, motion, changes: () => changes };
}

/** A target given in galactic coordinates, as flyTo takes it. */
function galactic(lon: number, lat: number, fov: number): ViewState {
  const [ra, dec] = vecToRadec(galacticToVec(lon, lat));
  return { ra, dec, fov };
}

interface Sample {
  now: number;
  lon: number;
  lat: number;
  fov: number;
}

/** Tick every `step` ms from `from` until the motion rests, recording the view after each tick. */
function run(motion: SkyMotion, from: number, step = FRAME, limit = 10000): Sample[] {
  const samples: Sample[] = [];
  for (let now = from; ; now += step) {
    const more = motion.tick(now);
    const { lon, lat, fov } = motion.view;
    samples.push({ now, lon, lat, fov });
    if (!more) return samples;
    if (samples.length > limit) throw new Error('never came to rest');
  }
}

function expectAt(view: SkyView, anchor: ReturnType<SkyView['screenToWorld']>, x: number, y: number, digits = 6) {
  const at = view.worldToScreen(anchor)!;
  expect(at[0]).toBeCloseTo(x, digits);
  expect(at[1]).toBeCloseTo(y, digits);
}

describe('a flight', () => {
  const trips: [string, [number, number, number], [number, number, number]][] = [
    ['a short hop', [30, 0, 1], [30.3, 0.2, 1]],
    ['a long trip out of a close-up', [30, 0, 0.01], [200, 40, 0.5]],
    ['a pure zoom', [30, 10, 100], [30, 10, 1]],
  ];
  for (const [name, [lon0, lat0, fov0], [lon, lat, fov]] of trips) {
    test(`lands exactly on its target: ${name}`, () => {
      const { view, motion } = setup(lon0, lat0, fov0);
      motion.flyTo(galactic(lon, lat, fov), 1000);
      expect(motion.busy).toBe(true);
      run(motion, 1000);
      expect(motion.busy).toBe(false);
      expect(view.fov).toBe(fov);
      expect(separation(view.forward, galacticToVec(lon, lat))).toBeLessThan(1e-9);
    });
  }

  test('caps the field at FLIGHT_MAX_FOV on the longest trips', () => {
    const { motion } = setup(0, 0, 0.01);
    motion.flyTo(galactic(170, 0, 0.01), 0);
    const peak = Math.max(...run(motion, 0).map((s) => s.fov));
    // The flat-sky path asks for more than this here, so the cap is what holds it.
    expect(peak).toBe(FLIGHT_MAX_FOV);
  });

  test('goes wider than FLIGHT_MAX_FOV only as far as an end that is wider', () => {
    const { motion } = setup(0, 0, 0.004);
    motion.flyTo(galactic(170, 0, 140), 0);
    const samples = run(motion, 0);
    expect(Math.max(...samples.map((s) => s.fov))).toBeLessThanOrEqual(140);
    expect(samples.at(-1)!.fov).toBe(140);

    const out = setup(0, 0, 145).motion;
    out.flyTo(galactic(170, 0, 0.01), 0);
    expect(Math.max(...run(out, 0).map((s) => s.fov))).toBeLessThanOrEqual(145);
  });

  /** When the flight lands, to the millisecond. */
  function landing(motion: SkyMotion, target: ViewState, durationMs?: number): number {
    let landed = NaN;
    motion.flyTo(target, 0, { durationMs, onArrive: () => (landed = now) });
    let now = 1;
    for (; now < 10000 && motion.tick(now); now++);
    return landed;
  }

  test('takes 450 ms plus 260 ms per unit of path length', () => {
    // A pure zoom from 100° to 1° has a path length of ln(100) / √2.
    const expected = 450 + (Math.log(100) / Math.SQRT2) * 260;
    expect(landing(setup(30, 10, 100).motion, galactic(30, 10, 1))).toBe(Math.ceil(expected));
  });

  test('takes no less than 600 ms and no more than 3600 ms', () => {
    expect(landing(setup(30, 0, 1).motion, galactic(30.01, 0, 1))).toBe(600);
    expect(landing(setup(0, 0, 0.004).motion, galactic(175, 0, 0.004))).toBe(3600);
  });

  test('takes durationMs when it is given', () => {
    expect(landing(setup(30, 0, 1).motion, galactic(90, 0, 1), 1234)).toBe(1234);
  });

  test('with no duration, lands on its first tick, even one at the start time', () => {
    const { view, motion } = setup(30, 0, 10);
    let arrived = 0;
    motion.flyTo(galactic(60, 5, 2), 1000, { durationMs: 0, onArrive: () => arrived++ });
    expect(motion.tick(1000)).toBe(false);
    expect(arrived).toBe(1);
    expect(view.fov).toBe(2);
    expect(separation(view.forward, galacticToVec(60, 5))).toBeLessThan(1e-9);
  });

  test('apparent speed stays even along the path', () => {
    // van Wijk and Nuij's measure of apparent motion: ds = √((ρ·du)² + (dw/ρ)²) / w.
    const rho = Math.SQRT2;
    const distance = 40;
    const duration = 4000;
    const { view, motion } = setup(30, 0, 0.02);
    motion.flyTo(galactic(30 + distance, 0, 0.3), 0, { durationMs: duration });
    // The flight eases in and out along the path, so sample at the times that split the path evenly.
    const timeAt = (along: number) =>
      (along < 0.5 ? Math.cbrt(along / 4) : 1 - Math.cbrt(2 * (1 - along)) / 2) * duration;
    const steps = 400;
    const points = Array.from({ length: steps + 1 }, (_, i) => {
      motion.tick(timeAt(i / steps));
      return { u: wrapDegrees(view.lon - 30), fov: view.fov };
    });
    const speeds = points.slice(1).map((point, i) => {
      const prev = points[i]!;
      const w = (point.fov + prev.fov) / 2;
      return Math.hypot(rho * (point.u - prev.u), (point.fov - prev.fov) / rho) / w;
    });
    const mean = speeds.reduce((a, b) => a + b) / speeds.length;
    for (const speed of speeds) expect(Math.abs(speed / mean - 1)).toBeLessThan(0.02);
  });

  test('crosses longitude 0 the short way', () => {
    const { motion } = setup(350, 0, 5);
    motion.flyTo(galactic(10, 0, 5), 0);
    for (const s of run(motion, 0)) {
      const along = wrapDegrees(s.lon - 350);
      expect(along).toBeGreaterThanOrEqual(-1e-9);
      expect(along).toBeLessThanOrEqual(20 + 1e-9);
    }
  });

  test('never runs backward', () => {
    const { motion } = setup(0, -20, 0.004);
    motion.flyTo(galactic(160, 30, 120), 0);
    const samples = run(motion, 0, 4);
    // Share of the latitude change covered, which is the share of the trip.
    const progress = samples.map((s) => (s.lat + 20) / 50);
    for (let i = 1; i < progress.length; i++) expect(progress[i]!).toBeGreaterThanOrEqual(progress[i - 1]! - 1e-12);
    expect(progress.at(-1)).toBeCloseTo(1, 12);
  });

  test('pulls back from a close-up before it travels, then closes in', () => {
    // From one Roman pixel per screen pixel to a field 60° away.
    const { motion } = setup(30, 0, 0.01);
    motion.flyTo(galactic(90, 0, 0.5), 0);
    const samples = run(motion, 0, 4).map((s) => ({ ...s, progress: wrapDegrees(s.lon - 30) / 60 }));
    expect(Math.max(...samples.map((s) => s.fov))).toBeGreaterThan(30);
    // By the time the field has widened 100-fold, the camera has covered under 1% of the trip.
    expect(samples.find((s) => s.fov >= 1)!.progress).toBeLessThan(0.01);
    // And it is still within a few fields of the destination when it starts closing in for good.
    expect((1 - samples.findLast((s) => s.fov >= 5)!.progress) * 60).toBeLessThan(5 * 3);
  });

  test('a short hop barely changes the field', () => {
    const { motion } = setup(30, 0, 1);
    motion.flyTo(galactic(30.2, 0, 1), 0);
    expect(Math.max(...run(motion, 0).map((s) => s.fov))).toBeLessThan(1.05);
  });

  test('a pure zoom stays put', () => {
    const { view, motion } = setup(30, 10, 100);
    const center = view.forward;
    motion.flyTo(galactic(30, 10, 1), 0);
    for (let now = 0; motion.tick(now); now += FRAME) expect(separation(view.forward, center)).toBeLessThan(1e-9);
  });
});

describe('landing', () => {
  test('runs onArrive and the arrival listeners once each, with busy already false', () => {
    const { motion } = setup();
    const seen: string[] = [];
    motion.listenForArrival(() => seen.push(`listener busy=${motion.busy}`));
    motion.flyTo(galactic(60, 5, 2), 0, { onArrive: () => seen.push(`onArrive busy=${motion.busy}`) });
    let last = true;
    let now = 0;
    for (; last; now += FRAME) last = motion.tick(now);
    // The frame that lands reads busy as false too, after tick returns.
    expect(motion.busy).toBe(false);
    expect(seen).toEqual(['onArrive busy=false', 'listener busy=false']);
    run(motion, now + 1000);
    expect(seen).toHaveLength(2);
  });

  test('a listener that stops listening hears no more', () => {
    const { motion } = setup();
    let heard = 0;
    const stop = motion.listenForArrival(() => heard++);
    motion.flyTo(galactic(40, 0, 10), 0);
    run(motion, 0);
    stop();
    motion.flyTo(galactic(50, 0, 10), 5000);
    run(motion, 5000);
    expect(heard).toBe(1);
  });

  const interruptions: [string, (motion: SkyMotion) => void][] = [
    ['stop()', (m) => m.stop()],
    ['a grab', (m) => m.press([{ x: 100, y: 100 }])],
    ['a wheel zoom', (m) => m.wheel(-0.2, 300, 300)],
    ['zoomBy', (m) => m.zoomBy(0.5)],
  ];
  for (const [name, interrupt] of interruptions) {
    test(`a flight cut short by ${name} runs neither callback`, () => {
      const { motion } = setup();
      let arrived = 0;
      motion.listenForArrival(() => arrived++);
      motion.flyTo(galactic(60, 5, 2), 0, { onArrive: () => arrived++ });
      motion.tick(0);
      motion.tick(200);
      interrupt(motion);
      motion.release([], 300);
      run(motion, 216);
      expect(arrived).toBe(0);
    });
  }

  test('a flight cut short by another flight runs neither callback, and the new one lands', () => {
    const { motion } = setup();
    let first = 0;
    let second = 0;
    let listener = 0;
    motion.listenForArrival(() => listener++);
    motion.flyTo(galactic(60, 5, 2), 0, { onArrive: () => first++ });
    motion.tick(0);
    motion.tick(200);
    motion.flyTo(galactic(20, -5, 3), 200, { onArrive: () => second++ });
    run(motion, 216);
    expect([first, second, listener]).toEqual([0, 1, 1]);
  });
});

describe('reduced motion', () => {
  test('lands immediately, releasing a held pointer before the arrival callbacks', () => {
    const { motion, view, changes } = setup(30, 0, 0.01);
    motion.reducedMotion = true;
    motion.press([{ x: 500, y: 300 }]);
    const seen: string[] = [];
    motion.listenForArrival(() => seen.push(`listener busy=${motion.busy}`));
    motion.flyTo(galactic(200, 40, 0.5), 1000, {
      onArrive: () => seen.push(`arrived at ${view.fov} busy=${motion.busy}`),
    });
    expect(seen).toEqual(['arrived at 0.5 busy=false', 'listener busy=false']);
    motion.drag([{ x: 800, y: 300 }], 1010);
    expect(separation(view.forward, galacticToVec(200, 40))).toBeLessThan(1e-9);
    expect(changes()).toBe(2);
    expect(motion.tick(1016)).toBe(false);
    expect(seen).toHaveLength(2);
  });

  test('applies wheel and stepped zoom at the anchor and arrow keys in full steps', () => {
    const { motion, view, changes } = setup();
    motion.reducedMotion = true;
    const anchor = view.screenToWorld(400, 300);
    motion.wheel(-0.5, 400, 300);
    expect(view.fov).toBeCloseTo(10 * Math.exp(-0.5), 12);
    expectAt(view, anchor, 400, 300);
    motion.zoomBy(0.5, 400, 300);
    expect(view.fov).toBeCloseTo(5 * Math.exp(-0.5), 12);
    expectAt(view, anchor, 400, 300);
    const center = view.forward;
    motion.nudge(0, -0.18);
    expectAt(view, center, 600, 400 - 0.18 * 800);
    expect(changes()).toBe(3);
    expect(motion.busy).toBe(false);
    expect(motion.tick(1000)).toBe(false);
  });

  test('keeps a pinch and the following drag under the fingers, then stops on release', () => {
    const { motion, view } = setup();
    const anchor = view.screenToWorld(600, 400);
    motion.press([{ x: 500, y: 400 }, { x: 700, y: 400 }]);
    motion.reducedMotion = true;
    motion.drag([{ x: 400, y: 300 }, { x: 800, y: 300 }], 10);
    expect(view.fov).toBe(5);
    expectAt(view, anchor, 600, 300);
    motion.release([{ x: 400, y: 300 }], 20);
    const held = view.screenToWorld(400, 300);
    motion.drag([{ x: 420, y: 300 }], 30);
    motion.drag([{ x: 480, y: 350 }], 60);
    expect(motion.busy).toBe(true);
    motion.release([], 61);
    expect(motion.busy).toBe(false);
    expect(motion.tick(100)).toBe(false);
    expectAt(view, held, 480, 350);
  });

  test('switching on lands a flight in progress once, and switching off restores flights', () => {
    const { motion, view } = setup();
    let arrivals = 0;
    motion.listenForArrival(() => arrivals++);
    motion.flyTo(galactic(60, 5, 2), 0);
    expect(motion.tick(200)).toBe(true);
    motion.reducedMotion = true;
    expect(arrivals).toBe(1);
    expect(view.fov).toBe(2);
    expect(separation(view.forward, galacticToVec(60, 5))).toBeLessThan(1e-9);
    expect(motion.tick(216)).toBe(false);
    motion.reducedMotion = false;
    motion.flyTo(galactic(40, 0, 1), 500);
    expect(motion.tick(600)).toBe(true);
    expect(arrivals).toBe(1);
    run(motion, 616);
    expect(arrivals).toBe(2);
  });

  test('switching on finishes an anchored zoom and stops a glide where it is', () => {
    const { motion, view } = setup();
    const anchor = view.screenToWorld(400, 300);
    motion.zoomBy(0.5, 400, 300);
    expect(motion.tick(100)).toBe(true);
    motion.reducedMotion = true;
    expect(view.fov).toBe(5);
    expectAt(view, anchor, 400, 300);
    expect(motion.busy).toBe(false);
    motion.reducedMotion = false;
    motion.nudge(0.18, 0);
    expect(motion.tick(200)).toBe(true);
    const stopped = view.state;
    motion.reducedMotion = true;
    expect(motion.busy).toBe(false);
    expect(motion.tick(216)).toBe(false);
    expect(view.state).toEqual(stopped);
  });
});

describe('zoom', () => {
  test('a stepped zoom holds the point under the cursor and ends exactly on the target', () => {
    const { view, motion, changes } = setup(30, 0, 10);
    const anchor = view.screenToWorld(900, 200);
    motion.zoomBy(0.5, 900, 200);
    expect(changes()).toBe(1);
    // A second step while the first eases adds to its target.
    motion.zoomBy(0.5, 900, 200);
    const samples = run(motion, 0, FRAME, 1000);
    expect(samples.length).toBeGreaterThan(3);
    expect(view.fov).toBe(2.5);
    expectAt(view, anchor, 900, 200);
  });

  test('the anchor stays put through every frame of the ease', () => {
    const { view, motion } = setup(30, 0, 10);
    const anchor = view.screenToWorld(250, 600);
    motion.zoomBy(3, 250, 600);
    for (let now = 0; motion.tick(now); now += FRAME) expectAt(view, anchor, 250, 600);
    expect(view.fov).toBe(30);
  });

  test('a stepped zoom stops at MIN_FOV and MAX_FOV', () => {
    const near = setup(30, 0, 0.01);
    near.motion.zoomBy(1e-6);
    run(near.motion, 0);
    expect(near.view.fov).toBe(MIN_FOV);

    const far = setup(30, 0, 100);
    far.motion.zoomBy(1e6);
    run(far.motion, 0);
    expect(far.view.fov).toBe(MAX_FOV);
  });

  test('a wheel zoom holds the point under the cursor and retargets from the pending zoom', () => {
    const { view, motion } = setup(30, 0, 10);
    const anchor = view.screenToWorld(400, 300);
    motion.wheel(-0.5, 400, 300);
    motion.tick(0);
    expectAt(view, anchor, 400, 300);
    motion.wheel(-0.5, 400, 300);
    for (let now = FRAME; motion.tick(now); now += FRAME) expectAt(view, anchor, 400, 300);
    expect(view.fov).toBeCloseTo(10 * Math.exp(-1), 12);
  });

  test('a wheel zoom keeps its anchor while the cursor stays within 2 px', () => {
    const { view, motion } = setup(30, 0, 10);
    const anchor = view.screenToWorld(400, 300);
    motion.wheel(-0.5, 400, 300);
    motion.tick(0);
    motion.wheel(-0.5, 401, 300);
    run(motion, FRAME);
    // The first point grabbed, not the one now under the cursor, ends up there.
    expectAt(view, anchor, 401, 300);
  });

  test('a wheel zoom takes a new anchor once the cursor moves on', () => {
    const { view, motion } = setup(30, 0, 10);
    motion.wheel(-0.5, 400, 300);
    motion.tick(0);
    const next = view.screenToWorld(405, 300);
    motion.wheel(-0.5, 405, 300);
    run(motion, FRAME);
    expectAt(view, next, 405, 300);
  });

  test('a wheel zoom stops at MIN_FOV and MAX_FOV', () => {
    const { view, motion } = setup(30, 0, 1);
    for (let i = 0; i < 40; i++) motion.wheel(-0.432, 600, 400);
    run(motion, 0);
    expect(view.fov).toBe(MIN_FOV);
    for (let i = 0; i < 40; i++) motion.wheel(0.432, 600, 400);
    run(motion, 0);
    expect(view.fov).toBe(MAX_FOV);
  });

  test('a zoom stops inertia but leaves a held pointer holding', () => {
    const { motion } = setup();
    motion.nudge(0.18, 0);
    motion.zoomBy(0.5);
    motion.tick(0);
    run(motion, FRAME);
    expect(motion.busy).toBe(false);
    motion.press([{ x: 10, y: 10 }]);
    motion.zoomBy(0.5);
    run(motion, 0);
    expect(motion.busy).toBe(true);
  });
});

describe('a grab', () => {
  /** Drag one pointer right from (400, 400) at `speed` px/ms, sampling every 8 ms for `ms` ms from `t0`. */
  function drag(motion: SkyMotion, t0: number, ms: number, speed: number): Point {
    let at = { x: 400, y: 400 };
    motion.press([at]);
    for (let t = 0; t <= ms; t += 8) {
      at = { x: 400 + speed * t, y: 400 };
      motion.drag([at], t0 + t);
    }
    return at;
  }

  test('holds the grabbed point under the pointer', () => {
    const { view, motion } = setup();
    const anchor = view.screenToWorld(500, 300);
    motion.press([{ x: 500, y: 300 }]);
    expect(motion.busy).toBe(true);
    for (const [x, y] of [[520, 310], [700, 450], [300, 100]] as const) {
      motion.drag([{ x, y }], 0);
      expectAt(view, anchor, x, y);
    }
    motion.release([], 1000);
    expect(motion.busy).toBe(false);
  });

  test('a grab stops a zoom and inertia as well as a flight', () => {
    const { motion } = setup();
    motion.zoomBy(0.5);
    motion.press([{ x: 10, y: 10 }]);
    motion.release([], 0);
    expect(motion.busy).toBe(false);
    expect(motion.tick(0)).toBe(false);
  });

  test('a quick release glides on and comes to rest', () => {
    const { view, motion } = setup();
    const before = view.lon;
    drag(motion, 1000, 48, 1);
    const lon = view.lon;
    motion.release([], 1048 + 10);
    expect(motion.busy).toBe(true);
    const samples = run(motion, 2000);
    expect(motion.busy).toBe(false);
    // The glide carries on the way the drag went.
    expect(Math.sign(wrapDegrees(samples.at(-1)!.lon - lon))).toBe(Math.sign(wrapDegrees(lon - before)));
    expect(Math.abs(wrapDegrees(samples.at(-1)!.lon - lon))).toBeGreaterThan(0.1);
  });

  test('a slow release does not glide', () => {
    const { motion } = setup();
    drag(motion, 1000, 48, 0.1);
    motion.release([], 1048 + 10);
    expect(motion.busy).toBe(false);
  });

  test('a stale release does not glide', () => {
    const { motion } = setup();
    drag(motion, 1000, 48, 1);
    motion.release([], 1048 + 60);
    expect(motion.busy).toBe(false);
  });

  test('a release from a single sample does not glide', () => {
    const { motion } = setup();
    motion.press([{ x: 400, y: 400 }]);
    motion.drag([{ x: 600, y: 400 }], 1000);
    motion.release([], 1001);
    expect(motion.busy).toBe(false);
  });

  test('judges the release by the last 120 ms of the drag', () => {
    const { motion } = setup();
    // A fast start then a long pause: the old samples fall out.
    let at = { x: 400, y: 400 };
    motion.press([at]);
    for (let t = 0; t <= 400; t += 8) {
      at = { x: t < 40 ? 400 + 5 * t : 600 + 0.01 * t, y: 400 };
      motion.drag([at], 1000 + t);
    }
    motion.release([], 1400 + 5);
    expect(motion.busy).toBe(false);
  });
});

describe('a pinch', () => {
  test('scales the field by the ratio of finger distances and holds its anchor', () => {
    const { view, motion } = setup(30, 0, 10);
    const a = { x: 500, y: 400 };
    const b = { x: 700, y: 400 };
    motion.press([a]);
    motion.press([a, b]);
    const anchor = view.screenToWorld(600, 400);
    motion.drag([{ x: 400, y: 300 }, { x: 800, y: 300 }], 0);
    expect(view.fov).toBeCloseTo(5, 12);
    expectAt(view, anchor, 600, 300);
    // Lifting one finger leaves the other dragging from where it is.
    motion.release([{ x: 400, y: 300 }], 10);
    const held = view.screenToWorld(400, 300);
    motion.drag([{ x: 450, y: 350 }], 20);
    expectAt(view, held, 450, 350);
    expect(view.fov).toBeCloseTo(5, 12);
    motion.release([], 30);
    expect(motion.busy).toBe(false);
  });
});

describe('letting go', () => {
  const TARGET = galactic(60, 5, 2);
  const onTarget = (view: SkyView) => separation(view.forward, galacticToVec(60, 5)) < 1e-9 && view.fov === 2;

  test('a flight takes the sky from a pointer that is down: its moves no longer pull the view', () => {
    const { view, motion, changes } = setup(30, 0, 10);
    motion.press([{ x: 400, y: 400 }]);
    motion.drag([{ x: 420, y: 400 }], 990);
    let arrived = 0;
    motion.flyTo(TARGET, 1000, { onArrive: () => arrived++ });
    // The finger stays down and keeps moving the whole way.
    for (let now = 1000; motion.tick(now); now += FRAME) {
      const before = view.state;
      motion.drag([{ x: 420 + (now - 1000) / 4, y: 400 }], now);
      expect(view.state).toEqual(before);
    }
    expect(arrived).toBe(1);
    expect(onTarget(view)).toBe(true);
    // Landed means at rest, though the finger is still down.
    expect(motion.busy).toBe(false);
    // Nor does it drag the view back afterward, ask for frames or leave a glide when it lifts.
    const asked = changes();
    motion.drag([{ x: 900, y: 100 }], 9000);
    motion.drag([{ x: 100, y: 700 }], 9008);
    motion.release([], 9010);
    expect(onTarget(view)).toBe(true);
    expect(motion.busy).toBe(false);
    expect(changes()).toBe(asked);
    expect(motion.tick(9020)).toBe(false);
  });

  test('a fresh press takes hold again, with every pointer that is down', () => {
    const { view, motion } = setup(30, 0, 10);
    const a = { x: 500, y: 400 };
    motion.press([a]);
    let arrived = 0;
    motion.flyTo(TARGET, 0, { onArrive: () => arrived++ });
    motion.tick(0);
    motion.tick(200);
    // A second finger comes down beside the one that had let go.
    motion.press([a, { x: 700, y: 400 }]);
    const anchor = view.screenToWorld(600, 400);
    const fov = view.fov;
    motion.drag([{ x: 400, y: 300 }, { x: 800, y: 300 }], 210);
    expect(view.fov).toBeCloseTo(fov / 2, 12);
    expectAt(view, anchor, 600, 300);
    motion.release([], 220);
    run(motion, 230);
    expect(arrived).toBe(0);
  });

  test('lifting one of two fingers during a flight does not take hold again', () => {
    const { view, motion } = setup(30, 0, 10);
    const a = { x: 500, y: 400 };
    motion.press([a]);
    motion.press([a, { x: 700, y: 400 }]);
    motion.flyTo(TARGET, 0);
    motion.tick(0);
    motion.release([a], 10);
    for (let now = FRAME; motion.tick(now); now += FRAME) motion.drag([{ x: 500 + now, y: 400 }], now);
    expect(onTarget(view)).toBe(true);
    expect(motion.busy).toBe(false);
  });

  test('stop lets go: nothing is busy, and a pointer still down no longer drags', () => {
    const { view, motion } = setup(30, 0, 10);
    motion.press([{ x: 400, y: 400 }]);
    motion.drag([{ x: 450, y: 400 }], 0);
    motion.stop();
    expect(motion.busy).toBe(false);
    const before = view.state;
    motion.drag([{ x: 800, y: 200 }], 10);
    expect(view.state).toEqual(before);
    expect(motion.busy).toBe(false);
  });

  test('a nudge lets go, so the next move of a held pointer does not undo it', () => {
    const { view, motion } = setup(30, 0, 10);
    motion.press([{ x: 400, y: 400 }]);
    motion.nudge(0.18, 0);
    run(motion, 0);
    expect(motion.busy).toBe(false);
    const nudged = view.state;
    motion.drag([{ x: 401, y: 400 }], 5000);
    expect(view.state).toEqual(nudged);
  });
});

describe('a nudge', () => {
  test('glides about the given share of the short side and comes to rest', () => {
    const { view, motion, changes } = setup(30, 0, 10);
    const start = view.forward;
    motion.nudge(0.18, 0);
    expect(changes()).toBe(1);
    run(motion, 0);
    expect(motion.busy).toBe(false);
    // The old center has moved right by about 0.18 of the 800 px short side.
    const [x, y] = view.worldToScreen(start)!;
    expect(Math.abs(x - 600 - 0.18 * 800)).toBeLessThan(0.18 * 800 * 0.1);
    expect(y).toBeCloseTo(400, 3);
  });

  test('cuts a flight short and cancels a zoom', () => {
    const { view, motion } = setup(30, 0, 10);
    let arrived = 0;
    motion.flyTo(galactic(60, 0, 1), 0, { onArrive: () => arrived++ });
    motion.zoomBy(0.5);
    motion.nudge(0, 0.18);
    run(motion, 0);
    expect(arrived).toBe(0);
    expect(view.fov).toBe(10);
  });
});

describe('tick', () => {
  test('takes the first step after rest as 16 ms and caps a step at 64 ms', () => {
    // An inertia step moves the center by v·dt, so the distance shows the dt used.
    const step = (gap: number | null) => {
      const { view, motion } = setup(30, 0, 10);
      motion.nudge(0.18, 0);
      const start = view.forward;
      if (gap === null) motion.tick(5000);
      else {
        motion.tick(1000);
        const after = view.forward;
        motion.tick(1000 + gap);
        return (separation(after, view.forward) / DEG / 10) * 800;
      }
      return (separation(start, view.forward) / DEG / 10) * 800;
    };
    const v = (0.18 * 800) / 320;
    expect(step(null)).toBeCloseTo(v * 16, 0);
    const decayed = v * Math.exp(-16 / 320);
    expect(step(1000)).toBeCloseTo(decayed * 64, 0);
    expect(step(32)).toBeCloseTo(decayed * 32, 0);
  });
});
