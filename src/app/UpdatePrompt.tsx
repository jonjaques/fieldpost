import { RefreshCwIcon } from 'lucide-react';
import { useRegisterSW } from 'virtual:pwa-register/react';
import { Button } from '@/components/ui/button';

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
  const {
    needRefresh: [needRefresh, setNeedRefresh],
    updateServiceWorker,
  } = useRegisterSW({
    onRegisteredSW(url, registration) {
      if (!registration) return;
      // Installed apps can stay open for days. Check now and then, and skip
      // the check while offline, where it could only fail.
      setInterval(() => {
        if (registration.installing || !navigator.onLine) return;
        void fetch(url, { cache: 'no-store' }).then(
          async (response) => {
            if (response.ok) await registration.update();
          },
          () => undefined,
        );
      }, UPDATE_CHECK_MS);
    },
  });

  return (
    // Always in the DOM, so screen readers are already watching it when the text arrives.
    <div role="status" className="pointer-events-auto self-stretch">
      {needRefresh && (
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1 rounded-md bg-background py-1 pr-1 pl-3 text-xs text-foreground shadow-md shadow-black/40 animate-in fade-in-0 duration-200 motion-reduce:animate-none">
          <span className="mr-auto">A new version is ready.</span>
          <Button size="xs" onClick={() => void updateServiceWorker(true)}>
            <RefreshCwIcon aria-hidden />
            Reload
          </Button>
          <Button size="xs" variant="ghost" onClick={() => setNeedRefresh(false)}>
            Later
          </Button>
        </div>
      )}
    </div>
  );
}
