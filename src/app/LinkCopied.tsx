import { useMediaQuery } from '@/hooks/use-media-query';
import { cn } from '@/lib/utils';
import { shortShareUrl } from './share-url';
import { useViewerStore } from './viewer';

/**
 * Where "Link copied" goes: the status stack on phones, and on a wide screen
 * too short to stack the toolbar (the `short` variant in index.css, which
 * shares this height). Beside the link control is over the image panel on a
 * phone, and over the zoom controls once they move beside the toolbar.
 */
const LINK_COPIED_IN_STACK = '(max-width: 639px), (max-height: 33.75rem)';

/** Which placement of LinkCopied this screen mounts. Mount only that one. */
export function useLinkCopiedPlacement(): 'beside' | 'stack' {
  return useMediaQuery(LINK_COPIED_IN_STACK) ? 'stack' : 'beside';
}

/**
 * The "Link copied" status, with a short form of the link so the sender can
 * see which view went out. It wears the tip plate, like SkyStatus.
 *
 * Wide screens show it beside the link control. Elsewhere it joins the status
 * stack above the readout instead (useLinkCopiedPlacement), the one corner the
 * open panel never reaches. Only one placement is mounted at a time, so there
 * is a single live region.
 */
export function LinkCopied({ placement }: { placement: 'beside' | 'stack' }) {
  const copied = useViewerStore((state) => state.copiedUrl);
  const stack = placement === 'stack';
  return (
    // Always in the DOM, so screen readers are already watching it when the text arrives.
    <div
      role="status"
      className={cn(
        'pointer-events-none',
        stack ? 'self-stretch' : 'absolute top-1/2 right-full mr-2 max-w-[17rem] -translate-y-1/2',
      )}
    >
      {copied && (
        <p className="flex flex-col gap-0.5 rounded-md bg-background px-2.5 py-1.5 text-xs whitespace-nowrap text-foreground shadow-md shadow-black/40 animate-in fade-in-0 duration-200 motion-reduce:animate-none">
          <span className="font-medium">Link copied</span>
          {/*
            What was sent, for the sender's eyes; not read aloud. In the stack it
            takes the readout's width rather than setting it (w-0 min-w-full), so
            the corner never grows into the attribution.
          */}
          <span
            aria-hidden="true"
            className={cn(
              'truncate font-mono text-[0.6875rem] text-muted-foreground tabular-nums',
              stack && 'w-0 min-w-full',
            )}
          >
            {shortShareUrl(copied, stack ? 21 : 32)}
          </span>
        </p>
      )}
    </div>
  );
}
