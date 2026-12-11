import { useEffect, useRef } from 'react';
import { arrivalAnnouncement } from '../../shared/brand';
import { observationAt } from '../../shared/footprint';
import type { Viewer } from './viewer';

/** The stage's `aria-describedby` target: how to move the sky from the keyboard. */
export const STAGE_KEYS_ID = 'sky-stage-keys';

/** Long enough for screen readers to register the cleared region before the name arrives. */
const ANNOUNCE_DELAY_MS = 100;

/**
 * What the sky stage says to assistive tech, none of it drawn on screen: the
 * keyboard instructions, and the name of the observation the view lands on
 * after a fly-to (arrivalAnnouncement).
 *
 * The announcement waits for the flight to land instead of following the
 * view, so it speaks once per trip and never once per frame. A trip that is
 * cut short says nothing.
 */
export function StageAnnouncer({ viewer }: { viewer: Viewer | null }) {
  const status = useRef<HTMLParagraphElement>(null);

  useEffect(() => {
    if (!viewer) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const stop = viewer.motion.listenForArrival(() => {
      const { view } = viewer.engine;
      const observation = observationAt(view.forward, view.fov, viewer.engine.layers, viewer.engine.stack);
      const node = status.current;
      // The trip home lands between fields, and has nothing to name.
      if (!observation || !node) return;
      // Empty the region first, so flying to the same observation again is announced again.
      node.textContent = '';
      clearTimeout(timer);
      timer = setTimeout(() => {
        node.textContent = arrivalAnnouncement(observation.image);
      }, ANNOUNCE_DELAY_MS);
    });
    return () => {
      stop();
      clearTimeout(timer);
    };
  }, [viewer]);

  return (
    <>
      <p id={STAGE_KEYS_ID} className="sr-only">
        Arrow keys pan the sky. Plus and minus zoom in and out.
      </p>
      {/* Always in the DOM, so screen readers are already watching it when the name arrives. */}
      <p ref={status} role="status" className="sr-only" />
    </>
  );
}
