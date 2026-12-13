import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { TooltipProvider } from '@/components/ui/tooltip';
import { useMediaQuery } from '@/hooks/use-media-query';
import { cn } from '@/lib/utils';
import { Attribution } from './Attribution';
import { COMPACT_QUERY } from './compare';
import { CompareControls, CompareLine } from './CompareView';
import { ImagePanel } from './ImagePanel';
import { LinkCopied } from './LinkCopied';
import { Readout, ViewDetails } from './Readout';
import { SkyLabels } from './SkyLabels';
import { skyLabelsClear } from './sky-labels';
import { SkyStatus } from './SkyStatus';
import { STAGE_KEYS_ID, StageAnnouncer } from './StageAnnouncer';
import { Toolbar, ZoomControls } from './Toolbar';
import { UpdatePrompt } from './UpdatePrompt';
import { Viewer, ViewerContext, useViewerStore } from './viewer';

export function App() {
  const stage = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const [viewer, setViewer] = useState<Viewer | null>(null);
  const compact = useMediaQuery(COMPACT_QUERY);
  // A close-up on a phone can put three nested field names over the same
  // nebula. The panel still lists every observation while inspecting one.
  const inspecting = useViewerStore((state) =>
    skyLabelsClear({ selected: !!state.frame?.activeImageId, compact, comparing: !!state.compare }),
  );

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
  useLayoutEffect(() => viewer?.refitHome(), [viewer, compact]);

  const status = (
    <div
      data-sky-cover={compact ? 'status' : undefined}
      className={cn('flex flex-col items-start [&>div:not(:empty)]:mb-2', compact && 'mt-2 w-fit max-w-64')}
    >
      {compact && <LinkCopied placement="stack" />}
      <UpdatePrompt />
      <SkyStatus />
    </div>
  );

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
            <CompareLine />
            {!inspecting && <SkyLabels compact={compact} />}
            <div className={cn('pointer-events-none absolute inset-0 flex flex-col', compact ? 'gap-2 p-safe-2' : 'gap-3 p-safe-4')}>
              <div className="min-h-0 flex-1">
                <div className={cn('flex items-start justify-between gap-2', !compact && 'h-full')}>
                  <ImagePanel key={String(compact)} compact={compact} />
                  <Toolbar compact={compact} />
                </div>
                {compact && status}
              </div>
              <CompareControls compact={compact} />
              <div data-sky-cover="bottom" className="flex shrink-0 items-end justify-between gap-2">
                {compact ? (
                  <ViewDetails />
                ) : (
                  <div className="flex w-max flex-col items-start">
                    {status}
                    <Readout />
                  </div>
                )}
                {compact ? <ZoomControls horizontal /> : <Attribution />}
              </div>
            </div>
          </ViewerContext.Provider>
        )}
      </main>
    </TooltipProvider>
  );
}
