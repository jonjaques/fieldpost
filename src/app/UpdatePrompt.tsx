import { RefreshCwIcon } from 'lucide-react';
import { useRef, useState } from 'react';
import { useRegisterSW } from 'virtual:pwa-register/react';
import { Button } from '@/components/ui/button';
import { TOUCH_TARGET } from '@/lib/utils';

/** How often an open window asks whether a new deploy is out. */
const UPDATE_CHECK_MS = 60 * 60 * 1000;

/**
 * Registers the service worker and offers a reload when a new version has
 * installed behind the running one. The new worker waits until the visitor
 * says so, because swapping the app out mid-zoom would lose their flight; the
 * view itself survives, since it lives in the address.
 *
 * It wears the tip plate, like SkyStatus, and sits in the same stack, taking
 * the readout's width so on phones it wraps rather than crowding the
 * attribution. There is no "ready to work offline" notice: most visitors
 * arrive from a link and have no use for it, and the app simply keeps working
 * when the network goes.
 */
export function UpdatePrompt() {
  // Reload in one tab activates the new worker for every tab, and the register
  // helper would then reload them all, mid-flight or not. Only the tab that
  // asked reloads; any other keeps running and offers the reload again.
  const reloadRequested = useRef(false);
  const [takenOver, setTakenOver] = useState(false);
  const {
    needRefresh: [needRefresh, setNeedRefresh],
    updateServiceWorker,
  } = useRegisterSW({
    onNeedReload() {
      if (reloadRequested.current) window.location.reload();
      else setTakenOver(true);
    },
    onRegisteredSW(url, registration) {
      if (!registration) return;
      // Installed apps can stay open for days. Check now and then, and skip
      // the check while offline, where it could only fail. A check that fails
      // anyway, in the fetch or in update(), waits for the next one.
      setInterval(() => {
        if (registration.installing || !navigator.onLine) return;
        void fetch(url, { cache: 'no-store' })
          .then(async (response) => {
            if (response.ok) await registration.update();
          })
          .catch(() => undefined);
      }, UPDATE_CHECK_MS);
    },
  });

  const reload = () => {
    reloadRequested.current = true;
    // Another tab already activated the new worker, so there is nothing left to wait for.
    if (takenOver) window.location.reload();
    else void updateServiceWorker(true);
  };
  const later = () => {
    setNeedRefresh(false);
    setTakenOver(false);
  };

  return (
    // Always in the DOM, so screen readers are already watching it when the text arrives.
    <div role="status" className="pointer-events-auto self-stretch">
      {(needRefresh || takenOver) && (
        // The wider gap on touch screens keeps the two buttons' grown hit areas from overlapping.
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1 rounded-md bg-background py-1 pr-1 pl-3 text-xs text-foreground shadow-md shadow-black/40 animate-in fade-in-0 duration-200 pointer-coarse:gap-x-4 motion-reduce:animate-none">
          <span className="mr-auto">A new version is ready.</span>
          <Button size="xs" className={TOUCH_TARGET} onClick={reload}>
            <RefreshCwIcon aria-hidden />
            Reload
          </Button>
          <Button size="xs" variant="ghost" className={TOUCH_TARGET} onClick={later}>
            Later
          </Button>
        </div>
      )}
    </div>
  );
}
