import { describe, expect, test } from 'bun:test';
import { zoomPath } from '../src/viewer/flight';

function sample(path: ReturnType<typeof zoomPath>, steps = 200) {
  return Array.from({ length: steps + 1 }, (_, i) => path.at(i / steps));
}

describe('zoomPath', () => {
  test('starts and lands exactly on both views', () => {
    const path = zoomPath(0.01, 0.5, 60);
    expect(path.at(0).progress).toBeCloseTo(0, 12);
    expect(path.at(0).fov).toBeCloseTo(0.01, 12);
    expect(path.at(1)).toEqual({ progress: 1, fov: 0.5 });
  });

  test('a close-up pulls back before it travels, then closes in', () => {
    // From one Roman pixel per screen pixel to a field 60° away.
    const points = sample(zoomPath(0.01, 0.5, 60));
    const peak = points.reduce((best, point) => (point.fov > best.fov ? point : best));
    expect(peak.fov).toBeGreaterThan(30);
    // By the time the field has widened 100-fold, the camera has covered under 1% of the trip.
    const widened = points.find((point) => point.fov >= 1)!;
    expect(widened.progress).toBeLessThan(0.01);
    // And it is still within a few fields of the destination when it starts closing in for good.
    const arriving = points.findLast((point) => point.fov >= 5)!;
    expect((1 - arriving.progress) * 60).toBeLessThan(5 * 3);
  });

  test('progress never runs backward', () => {
    const points = sample(zoomPath(0.004, 120, 170));
    for (let i = 1; i < points.length; i++) {
      expect(points[i]!.progress).toBeGreaterThanOrEqual(points[i - 1]!.progress - 1e-12);
    }
  });

  test('apparent speed stays even along the way', () => {
    // van Wijk and Nuij's measure of apparent motion: ds = √((ρ·du)² + (dw/ρ)²) / w.
    const rho = Math.SQRT2;
    const distance = 40;
    const points = sample(zoomPath(0.02, 0.3, distance), 400);
    const speeds = points.slice(1).map((point, i) => {
      const prev = points[i]!;
      const w = (point.fov + prev.fov) / 2;
      const du = (point.progress - prev.progress) * distance;
      const dw = point.fov - prev.fov;
      return Math.hypot(rho * du, dw / rho) / w;
    });
    const mean = speeds.reduce((a, b) => a + b) / speeds.length;
    for (const speed of speeds) expect(Math.abs(speed / mean - 1)).toBeLessThan(0.02);
  });

  test('a pure zoom stays put and scales evenly', () => {
    const path = zoomPath(100, 1, 0);
    expect(path.length).toBeCloseTo(Math.log(100) / Math.SQRT2, 12);
    expect(path.at(0.5).fov).toBeCloseTo(10, 9);
  });

  test('a short hop barely changes the field', () => {
    const points = sample(zoomPath(1, 1, 0.2));
    const peak = Math.max(...points.map((point) => point.fov));
    expect(peak).toBeLessThan(1.05);
  });
});
