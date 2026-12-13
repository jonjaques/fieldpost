import { Popover } from '@base-ui/react/popover';
import { useRef, type RefObject } from 'react';
import { POPUP_FADE } from '@/components/ui/popover';
import { cn, TOUCH_TARGET } from '@/lib/utils';
import { LAYER_NAME } from '../../shared/brand';
import { CATALOG_BY_ID } from '../../shared/catalog';
import { formatAngle, formatDec, formatRa } from '../sky/coords';
import { useViewerStore } from './viewer';

/** Where the view is pointed and how wide it is, in the units astronomers use. */
export function Readout() {
  const frame = useViewerStore((state) => state.frame);
  const plate = useRef<HTMLDListElement>(null);
  if (!frame) return <div />;

  // Finer zoom earns more digits: tenths of an arcsecond once the field is under a degree.
  // The value column is held at the fine width (14ch, as in "05h 35m 17.31s"), so
  // the plate keeps its size when the precision changes.
  const fine = frame.fov < 1;
  return (
    <dl ref={plate} className="pointer-events-auto grid shrink-0 grid-cols-[auto_minmax(14ch,auto)] items-baseline gap-x-3 gap-y-0.5 rounded-lg border bg-background px-3 py-2 font-mono text-xs leading-normal whitespace-nowrap text-foreground tabular-nums shadow-lg shadow-black/40">
      <dt className="text-muted-foreground">RA</dt>
      <dd>{formatRa(frame.ra, fine ? 2 : 0)}</dd>
      <dt className="text-muted-foreground">Dec</dt>
      <dd>{formatDec(frame.dec, fine ? 1 : 0)}</dd>
      <dt className="text-muted-foreground">Field</dt>
      <dd>{formatAngle(frame.fov)}</dd>
      {frame.nativeScale !== null && (
        <>
          <dt className="text-muted-foreground">
            <ZoomKey plate={plate} telescope={LAYER_NAME[CATALOG_BY_ID.get(frame.activeImageId ?? '')?.layer ?? 'roman']} />
          </dt>
          <dd>{formatZoom(frame.nativeScale)}</dd>
        </>
      )}
    </dl>
  );
}

/**
 * The Zoom key, with what its percentage means in an infotip. A title attribute
 * reached only mouse users, so this is a popover that also opens on hover. It
 * opens on tap, on Enter or Space from the keyboard, and screen readers announce
 * it as a button. The dotted underline is the cue that the key explains itself.
 * It stays in Mist, because coral is only for active state.
 *
 * The tip sits above the whole plate, not beside the key, so it never covers
 * the value it explains. That takes Base UI's own parts: the shared
 * PopoverContent has no way to pass an anchor. It wears the tooltip's plate.
 */
function ZoomKey({ plate, telescope }: { plate: RefObject<HTMLDListElement | null>; telescope: string }) {
  return (
    <Popover.Root>
      <Popover.Trigger
        openOnHover
        className={cn(
          TOUCH_TARGET,
          'focus-ring cursor-help rounded-sm underline decoration-dotted underline-offset-2 hover:text-foreground pointer-coarse:after:-inset-y-3',
        )}
      >
        Zoom
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Positioner anchor={plate} side="top" align="start" sideOffset={8} className="isolate z-50">
          <Popover.Popup
            className={cn(
              'max-w-[calc(100vw-2rem)] rounded-md bg-background px-3 py-1.5 text-xs text-foreground shadow-md shadow-black/40 outline-hidden',
              POPUP_FADE,
            )}
          >
            100% is one {telescope} pixel per screen pixel
          </Popover.Popup>
        </Popover.Positioner>
      </Popover.Portal>
    </Popover.Root>
  );
}

/** Zoom relative to the selected image's own pixels: 100% is one image pixel per screen pixel. */
function formatZoom(scale: number): string {
  const percent = scale * 100;
  if (percent >= 10) return `${percent.toFixed(0)}%`;
  if (percent >= 1) return `${percent.toFixed(1)}%`;
  return 'under 1%';
}
