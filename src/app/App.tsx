import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { TooltipProvider } from '@/components/ui/tooltip';
import { useMediaQuery } from '@/hooks/use-media-query';
import { Attribution } from './Attribution';
import { CompareControls, CompareLine } from './CompareView';
import { ImagePanel } from './ImagePanel';
import { LinkCopied } from './LinkCopied';
import { Readout } from './Readout';
import { SkyLabels } from './SkyLabels';
import { SkyStatus } from './SkyStatus';
import { STAGE_KEYS_ID, StageAnnouncer } from './StageAnnouncer';
import { Toolbar } from './Toolbar';
import { UpdatePrompt } from './UpdatePrompt';
import { Viewer, ViewerContext } from './viewer';

export function App() {
  const stage = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const [viewer, setViewer] = useState<Viewer | null>(null);
  const narrow = useMediaQuery('(max-width: 639px)');

  useEffect(() => {
    if (!stage.current || !canvas.current) return;
    const instance = new Viewer(stage.current, canvas.current);
    setViewer(instance);
    // Handy in the console while developing: fieldpost.engine, fieldpost.motion.
    if (import.meta.env.DEV) Object.assign(window, { fieldpost: instance });
    return () => {
      instance.dispose();
      setViewer(null);
    };
  }, []);

  // The home view keeps the fields clear of the panel, which only renders once
  // the viewer exists. Fit it again now that the panel is laid out.
  useLayoutEffect(() => viewer?.refitHome(), [viewer]);

  return (
    <TooltipProvider delay={300}>
      <main className="fixed inset-0 overflow-hidden bg-black">
        {/*
          The stage takes all pointer input for the sky. UI sits above it as a sibling.
          It is also the keyboard's way into the sky. role="application" rather than
          "region": the stage holds a canvas and nothing to read, and screen readers in
          browse mode would otherwise keep the arrow keys for themselves. Its focus ring
          is drawn inset on ::after, over the canvas, because the stage fills the window.
        */}
        <div
          ref={stage}
          tabIndex={0}
          role="application"
          aria-label="Sky view"
          aria-describedby={STAGE_KEYS_ID}
          className="absolute inset-0 touch-none outline-none select-none after:pointer-events-none after:absolute after:inset-0 focus-visible:after:shadow-[inset_0_0_0_5px_var(--background)] focus-visible:after:outline-2 focus-visible:after:-outline-offset-3 focus-visible:after:outline-ring focus-visible:after:outline-solid"
        >
          <canvas ref={canvas} className="block size-full" />
          <StageAnnouncer viewer={viewer} />
        </div>
        {viewer && (
          <ViewerContext.Provider value={viewer}>
            <SkyLabels />
            {/* The divider's line goes under the interface, and its handle and labels over it. */}
            <CompareLine />
            <div className="pointer-events-none absolute inset-0 flex flex-col justify-between gap-3 p-safe-3 sm:p-safe-4">
              <div className="flex min-h-0 items-start justify-between gap-3">
                <ImagePanel />
                <Toolbar />
              </div>
              <div className="flex items-end justify-between gap-3">
                {/*
                  The status stack. On phones the readout sets the width (w-min), so a
                  long status wraps instead of crowding the attribution.
                */}
                <div className="flex w-min shrink-0 flex-col items-start gap-2 sm:w-max">
                  {narrow && <LinkCopied placement="stack" />}
                  <UpdatePrompt />
                  <SkyStatus />
                  <Readout />
                </div>
                <Attribution />
              </div>
            </div>
            <CompareControls />
          </ViewerContext.Provider>
        )}
      </main>
    </TooltipProvider>
  );
}
