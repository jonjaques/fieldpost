import { CloudAlertIcon, InfoIcon, LoaderCircleIcon, WifiOffIcon, type LucideIcon } from 'lucide-react';
import { cn } from '@/lib/utils';
import { useViewerStore, type SkyLoadState } from './viewer';

const MESSAGES: Record<Exclude<SkyLoadState, 'settled'>, { text: string; Icon: LucideIcon; spin?: boolean }> = {
  loading: { text: 'Loading the sky…', Icon: LoaderCircleIcon, spin: true },
  failing: { text: 'Some tiles couldn’t load. Retrying.', Icon: CloudAlertIcon },
  offline: { text: 'You’re offline. Retrying when you reconnect.', Icon: WifiOffIcon },
};

/**
 * Says when the sky is still arriving or can't be fetched, so a black stretch
 * of sky never reads as empty space. The status itself is debounced in the
 * viewer (see SkyStatusTracker), so normal panning never shows it.
 *
 * It wears the tip plate (no border, 6.4px), like "Link copied": the readout's
 * bordered plate is for the instrument, and status is the tip that sits on it.
 *
 * Only trouble is read aloud. Loading is shown but not announced: the sky is a
 * picture with nothing to read, and "Loading" after every flight would talk
 * over the observation name StageAnnouncer reads on arrival.
 *
 * A notice from the viewer, such as a link's comparison that could not be
 * shown, goes on its own plate above, and is read aloud.
 */
export function SkyStatus() {
  const status = useViewerStore((state) => state.skyStatus);
  const notice = useViewerStore((state) => state.notice);
  const message = status === 'settled' ? null : MESSAGES[status];
  const plate =
    'flex items-start gap-1.5 rounded-md bg-background px-3 py-1.5 text-xs text-foreground shadow-md shadow-black/40 animate-in fade-in-0 duration-200 motion-reduce:animate-none';
  return (
    // Always in the DOM, so screen readers are already watching it when the text arrives.
    <div role="status" aria-live="polite" className="pointer-events-none flex min-w-44 flex-col items-start gap-2">
      {notice && (
        <p className={plate}>
          <InfoIcon aria-hidden className="mt-0.5 size-3.5 shrink-0 text-muted-foreground" />
          {notice}
        </p>
      )}
      {message && (
        <p key={status} aria-hidden={status === 'loading' ? true : undefined} className={plate}>
          <message.Icon
            aria-hidden
            className={cn(
              'mt-0.5 size-3.5 shrink-0 text-muted-foreground',
              message.spin && 'motion-safe:animate-spin',
            )}
          />
          {message.text}
        </p>
      )}
    </div>
  );
}
