import { describe, expect, test } from 'bun:test';
import { LOADING_DELAY_MS, SETTLE_DELAY_MS, SkyStatusTracker } from '../src/viewer/tile-status';

const none = { pending: 0, failing: 0 };
const missing = { pending: 5, failing: 0 };
const broken = { pending: 5, failing: 2 };

describe('SkyStatusTracker', () => {
  test('stays quiet through loading that finishes quickly', () => {
    const tracker = new SkyStatusTracker();
    expect(tracker.observe(0, missing)).toBe(LOADING_DELAY_MS);
    expect(tracker.observe(200, missing)).toBe(LOADING_DELAY_MS);
    expect(tracker.status).toBe('settled');
    expect(tracker.observe(350, none)).toBeNull();
    expect(tracker.status).toBe('settled');
  });

  test('a gap in loading restarts the wait, so panning never shows it', () => {
    const tracker = new SkyStatusTracker();
    for (let t = 0; t < 2000; t += 300) {
      tracker.observe(t, missing);
      tracker.observe(t + 100, none);
    }
    expect(tracker.status).toBe('settled');
  });

  test('reports loading once it has lasted long enough', () => {
    const tracker = new SkyStatusTracker();
    const due = tracker.observe(0, missing)!;
    expect(tracker.observe(due, missing)).toBeNull();
    expect(tracker.status).toBe('loading');
  });

  test('holds the status through a brief gap and clears once the sky is complete', () => {
    const tracker = new SkyStatusTracker();
    tracker.observe(0, missing);
    tracker.observe(LOADING_DELAY_MS, missing);
    const due = tracker.observe(1000, none);
    expect(due).toBe(1000 + SETTLE_DELAY_MS);
    expect(tracker.status).toBe('loading');
    tracker.observe(1100, missing);
    expect(tracker.status).toBe('loading');
    tracker.observe(1200, none);
    expect(tracker.observe(1200 + SETTLE_DELAY_MS, none)).toBeNull();
    expect(tracker.status).toBe('settled');
  });

  test('reports repeated failures at once and falls back to loading when they recover', () => {
    const tracker = new SkyStatusTracker();
    expect(tracker.observe(0, broken)).toBeNull();
    expect(tracker.status).toBe('failing');
    tracker.observe(50, missing);
    expect(tracker.status).toBe('loading');
  });
});
