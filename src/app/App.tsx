import { useEffect, useRef, useState } from 'react';
import { TooltipProvider } from '@/components/ui/tooltip';
import { Attribution } from './Attribution';
import { ImagePanel } from './ImagePanel';
import { Readout } from './Readout';
import { SkyCanvas } from './SkyCanvas';
import { SkyLabels } from './SkyLabels';
import { Toolbar } from './Toolbar';
import { Viewer, ViewerContext } from './viewer';

export function App() {
  const stage = useRef<HTMLDivElement>(null);
  const [viewer, setViewer] = useState<Viewer | null>(null);

  useEffect(() => {
    if (!stage.current) return;
    const instance = new Viewer(stage.current);
    setViewer(instance);
    // Handy in the console while developing: romanViewer.engine, romanViewer.controls.
    if (import.meta.env.DEV) Object.assign(window, { romanViewer: instance });
    return () => {
      instance.dispose();
      setViewer(null);
    };
  }, []);

  return (
    <TooltipProvider delay={300}>
      <main className="fixed inset-0 overflow-hidden bg-black">
        {/* The stage takes all pointer input for the sky. UI sits above it as a sibling. */}
        <div ref={stage} className="absolute inset-0 touch-none select-none">
          {viewer && <SkyCanvas viewer={viewer} />}
        </div>
        {viewer && (
          <ViewerContext.Provider value={viewer}>
            <SkyLabels />
            <div className="pointer-events-none absolute inset-0 flex flex-col justify-between gap-3 p-3 sm:p-4">
              <div className="flex min-h-0 items-start justify-between gap-3">
                <ImagePanel />
                <Toolbar />
              </div>
              <div className="flex items-end justify-between gap-3">
                <Readout />
                <Attribution />
              </div>
            </div>
          </ViewerContext.Provider>
        )}
      </main>
    </TooltipProvider>
  );
}
