import { ChevronsLeftRightIcon, PauseIcon, PlayIcon } from 'lucide-react';
import { useEffect, useLayoutEffect, useRef, useState, type KeyboardEvent, type PointerEvent, type RefObject } from 'react';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { cn } from '@/lib/utils';
import {
  BLINK_PAUSE,
  BLINK_PLAY,
  COMPARE_MODE_NAME,
  LAYER_NAME,
  sideDate,
  splitValue,
  WHOLE_VIEW_HINT,
} from '../../shared/brand';
import { clampSplit, sideLayer, type Comparison, type Side } from '../../shared/compare';
import type { BlinkPress } from '../viewer/blink';
import { compareBand, handleCenter, labelPlaces, sideImage, splitAfterKey } from './compare';
import { useViewer, useViewerStore, type Viewer } from './viewer';

/**
 * How far down the screen the handle sits. Below the middle, where framing an
 * observation puts it, so the handle never covers what the visitor came to
 * see, and above the readout and the attribution.
 */
const HANDLE_TOP = '64%';
/** The side labels sit under the handle: half its 44px, then a gap. */
const LABELS_TOP = `calc(${HANDLE_TOP} + 30px)`;
/** The handle's share of the screen's height, as HANDLE_TOP. */
const HANDLE_AT = 0.64;
/** How far the handle and labels reach above and below the handle's middle, tooltips aside. */
const ROW_ABOVE = 22;
const ROW_BELOW = 50;

/**
 * Marks what the handle and labels keep clear of: the panel
 * (data-compare-cover="left") and the toolbar ("right"), where they reach
 * down to the handle's height.
 */
const COMPARE_COVER = 'data-compare-cover';

/** Describes what a tap on a side's label does, for assistive tech. */
const WHOLE_VIEW_HINT_ID = 'whole-view-hint';

/** The Ring keyline that keeps a paper line apart from bright stars (DESIGN.md). */
const KEYLINE = 'shadow-[0_0_0_1px_rgb(0_0_0/0.45)]';

/**
 * The divider's line, or the fade's track. It goes under the panel and the
 * toolbar, so they stay readable where it crosses them, and takes no input:
 * only the handle drags (CompareControls).
 */
export function CompareLine() {
  const compare = useViewerStore((state) => state.compare);
  if (!compare || compare.mode === 'blink') return null;
  const split = clampSplit(compare.split);
  if (compare.mode === 'fade') {
    return (
      <div
        aria-hidden
        className={cn('pointer-events-none absolute inset-x-3 h-0.5 -translate-y-1/2 bg-foreground/60', KEYLINE)}
        style={{ top: HANDLE_TOP }}
      />
    );
  }
  // At either end one side has the whole view, and a line at the edge would only look like a frame.
  if (split <= 0 || split >= 100) return null;
  return (
    <div
      aria-hidden
      className={cn('pointer-events-none absolute inset-y-0 w-0.5 -translate-x-1/2 bg-foreground', KEYLINE)}
      style={{ left: `${split}%` }}
    />
  );
}

/**
 * The compare view's controls over the sky: the handle and a label for each
 * side. It sits above the panel and the toolbar, so the handle can always be
 * taken, even pushed to an edge.
 *
 * On the divider and the fade the handle is a slider. Only it drags, and it
 * holds the sky's controls meanwhile (SkyControls.hold), so a drag anywhere
 * else pans and a second finger never pinches. A tap on a side's label gives
 * that side the whole view, the way to compare without dragging. In blink
 * the handle's place holds play and pause, and the labels choose the side.
 */
export function CompareControls() {
  const compare = useViewerStore((state) => state.compare);
  return compare ? <Controls compare={compare} /> : null;
}

function Controls({ compare }: { compare: Comparison }) {
  const viewer = useViewer();
  // Each frame the readout gets also renames the sides, as the view moves.
  useViewerStore((state) => state.frame);
  const stage = useRef<HTMLDivElement>(null);
  const left = useRef<HTMLButtonElement>(null);
  const right = useRef<HTMLButtonElement>(null);
  const blinking = compare.mode === 'blink';
  const size = useSizes(stage, left, right, blinking);
  const { band } = size;

  // Blink has no line: its play button and labels sit in the middle of the band.
  const x = blinking ? (band.start + band.end) / 2 : (clampSplit(compare.split) / 100) * size.width;
  const { leftEnd, rightStart } = labelPlaces(x, band, size.left, size.right);
  const { forward, fov } = viewer.engine.view;
  const label = (side: Side, ref: RefObject<HTMLButtonElement | null>, at: number) => (
    <SideLabel
      key={side}
      ref={ref}
      side={side}
      compare={compare}
      date={sideDate(sideImage(compare, side, forward, fov))}
      style={{ left: at, top: LABELS_TOP }}
    />
  );

  return (
    // Measured before anything shows, so the labels never flash in the wrong place.
    <div ref={stage} className="pointer-events-none absolute inset-0" style={{ visibility: size.width ? undefined : 'hidden' }}>
      {blinking ? (
        <BlinkButton left={handleCenter(x, band)} />
      ) : (
        <Handle compare={compare} stage={stage} left={handleCenter(x, band)} />
      )}
      {label('left', left, leftEnd - size.left)}
      {label('right', right, rightStart)}
      <span id={WHOLE_VIEW_HINT_ID} hidden>
        {WHOLE_VIEW_HINT}
      </span>
    </div>
  );
}

/**
 * The stage's width, both labels' widths and the band they may use (see
 * compareBand), kept up to date as any of them changes, the panel opening
 * and closing included. `blinking` is there because the labels are new
 * elements in blink, without their tooltips, and need observing afresh.
 */
function useSizes(
  stage: RefObject<HTMLElement | null>,
  left: RefObject<HTMLElement | null>,
  right: RefObject<HTMLElement | null>,
  blinking: boolean,
) {
  const [size, setSize] = useState({ width: 0, left: 0, right: 0, band: { start: 0, end: 0 } });
  useLayoutEffect(() => {
    const covers = [...document.querySelectorAll<HTMLElement>(`[${COMPARE_COVER}]`)];
    const measure = () => {
      const node = stage.current;
      if (!node) return;
      const rect = node.getBoundingClientRect();
      const middle = rect.top + rect.height * HANDLE_AT;
      const reaching = covers.flatMap((cover) => {
        const box = cover.getBoundingClientRect();
        if (box.width === 0 || box.bottom < middle - ROW_ABOVE || box.top > middle + ROW_BELOW) return [];
        const edge = cover.getAttribute(COMPARE_COVER) === 'right' ? ('right' as const) : ('left' as const);
        return [{ edge, start: box.left - rect.left, end: box.right - rect.left }];
      });
      const widths = { left: left.current?.offsetWidth ?? 0, right: right.current?.offsetWidth ?? 0 };
      const band = compareBand(rect.width, reaching, widths.left + widths.right);
      const next = { width: rect.width, ...widths, band };
      setSize((prev) =>
        prev.width === next.width &&
        prev.left === next.left &&
        prev.right === next.right &&
        prev.band.start === band.start &&
        prev.band.end === band.end
          ? prev
          : next,
      );
    };
    measure();
    const observer = new ResizeObserver(measure);
    for (const node of [stage.current, left.current, right.current, ...covers]) if (node) observer.observe(node);
    return () => observer.disconnect();
  }, [stage, left, right, blinking]);
  return size;
}

/**
 * The divider's handle, a slider to assistive tech that reads both sides'
 * shares (splitValue). The arrows move it in steps, Home and End to either
 * edge (splitAfterKey). A drag keeps the handle where it was taken rather
 * than jumping its middle to the pointer.
 */
function Handle({ compare, stage, left }: { compare: Comparison; stage: RefObject<HTMLElement | null>; left: number }) {
  const viewer = useViewer();
  const drag = useRef<{ pointer: number; offset: number; split: number; release: () => void } | null>(null);
  // A handle that goes mid-drag, as when the back button ends the comparison, lets the sky go.
  useEffect(() => () => drag.current?.release(), []);

  const splitAt = (clientX: number, offset: number) => {
    const rect = stage.current!.getBoundingClientRect();
    return clampSplit(((clientX + offset - rect.left) / rect.width) * 100);
  };

  const onPointerDown = (event: PointerEvent<HTMLDivElement>) => {
    if (drag.current || (event.pointerType === 'mouse' && event.button !== 0)) return;
    // No text selection and no compatibility mouse events. Focus stays where
    // it was: focusing the handle from script would show the keyboard's ring.
    event.preventDefault();
    event.currentTarget.setPointerCapture(event.pointerId);
    const rect = stage.current!.getBoundingClientRect();
    const line = rect.left + (clampSplit(compare.split) / 100) * rect.width;
    drag.current = {
      pointer: event.pointerId,
      offset: line - event.clientX,
      split: compare.split,
      release: viewer.controls.hold(),
    };
  };

  const onPointerMove = (event: PointerEvent<HTMLDivElement>) => {
    const current = drag.current;
    if (!current || event.pointerId !== current.pointer) return;
    current.split = splitAt(event.clientX, current.offset);
    viewer.setSplit(current.split, false);
  };

  const onPointerEnd = (event: PointerEvent<HTMLDivElement>) => {
    const current = drag.current;
    if (!current || event.pointerId !== current.pointer) return;
    drag.current = null;
    current.release();
    // The address changes once, when the drag ends.
    viewer.setSplit(current.split, true);
  };

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const next = splitAfterKey(compare.split, event.key);
    if (next === null) return;
    // Taken, so the sky's own arrow keys leave it alone (SkyControls).
    event.preventDefault();
    viewer.setSplit(next, true);
  };

  return (
    <div
      role="slider"
      tabIndex={0}
      aria-label={COMPARE_MODE_NAME[compare.mode]}
      aria-orientation="horizontal"
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={Math.round(clampSplit(compare.split))}
      aria-valuetext={splitValue(compare)}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerEnd}
      onPointerCancel={onPointerEnd}
      onLostPointerCapture={onPointerEnd}
      onKeyDown={onKeyDown}
      className={cn(
        'pointer-events-auto absolute grid size-11 -translate-x-1/2 -translate-y-1/2 cursor-ew-resize touch-none place-items-center rounded-full border-2 border-foreground bg-background text-foreground focus-ring',
        KEYLINE,
      )}
      style={{ left, top: HANDLE_TOP }}
    >
      <ChevronsLeftRightIcon aria-hidden className="size-5" />
    </div>
  );
}

/**
 * A key on one of blink's buttons presses on its way down, and a held key's
 * repeats reach Blink, which ignores them, rather than each becoming a click.
 * The key's own click is cancelled, here for Enter and in cancelSpaceClick
 * for Space. A click from a pointer or from assistive tech presses through
 * onClick as usual.
 */
function pressByKey(event: KeyboardEvent, viewer: Viewer, press: BlinkPress): void {
  if (event.key !== 'Enter' && event.key !== ' ') return;
  event.preventDefault();
  viewer.blinkPress(press, event.repeat);
}

/** Space clicks on its way up. The press already happened on the way down (pressByKey). */
function cancelSpaceClick(event: KeyboardEvent): void {
  if (event.key === ' ') event.preventDefault();
}

/** Play and pause, in the handle's place while blinking. Paused until pressed: a link never opens playing. */
function BlinkButton({ left }: { left: number }) {
  const viewer = useViewer();
  const playing = useViewerStore((state) => state.blink.playing);
  return (
    <button
      type="button"
      aria-label={playing ? BLINK_PAUSE : BLINK_PLAY}
      onClick={() => viewer.blinkPress({ kind: 'toggle' })}
      onKeyDown={(event) => pressByKey(event, viewer, { kind: 'toggle' })}
      onKeyUp={cancelSpaceClick}
      className={cn(
        'pointer-events-auto absolute grid size-11 -translate-x-1/2 -translate-y-1/2 cursor-pointer place-items-center rounded-full border-2 border-foreground bg-background text-foreground transition-[background-color] focus-ring hover:bg-accent',
        KEYLINE,
      )}
      style={{ left, top: HANDLE_TOP }}
    >
      {playing ? <PauseIcon aria-hidden className="size-5" /> : <PlayIcon aria-hidden className="size-5" />}
    </button>
  );
}

/**
 * A side's label: its telescope and the date of its image under the view, on
 * solid ink like a sky label. On the divider and the fade a tap gives that
 * side the whole view. In blink it is a toggle that shows that side, filled
 * coral while it shows.
 */
function SideLabel({
  ref,
  side,
  compare,
  date,
  style,
}: {
  ref: RefObject<HTMLButtonElement | null>;
  side: Side;
  compare: Comparison;
  date: string;
  style: { left: number; top: string };
}) {
  const viewer = useViewer();
  const showing = useViewerStore((state) => state.blink.showing);
  const blinking = compare.mode === 'blink';
  const button = (
    <button
      ref={ref}
      type="button"
      aria-pressed={blinking ? showing === side : undefined}
      aria-describedby={blinking ? undefined : WHOLE_VIEW_HINT_ID}
      onClick={() => viewer.showSide(side)}
      onKeyDown={blinking ? (event) => pressByKey(event, viewer, { kind: 'show', side }) : undefined}
      onKeyUp={blinking ? cancelSpaceClick : undefined}
      className={cn(
        'pointer-events-auto absolute flex cursor-pointer items-baseline rounded-sm bg-background px-1.5 py-0.5 text-xs font-semibold whitespace-nowrap text-foreground transition-[background-color] focus-ring hover:bg-accent',
        'aria-pressed:bg-primary aria-pressed:text-primary-foreground aria-pressed:hover:bg-primary/90',
        // Grows the 20px tag to a 44px target on touch screens, as a sky label's
        // name does. Not TOUCH_TARGET, whose `relative` would undo `absolute`.
        'pointer-coarse:after:absolute pointer-coarse:after:-inset-x-2 pointer-coarse:after:-inset-y-3',
      )}
      style={style}
    >
      {LAYER_NAME[sideLayer(compare, side)]}
      <span className="font-normal whitespace-pre text-muted-foreground in-aria-pressed:text-primary-foreground">
        {' · '}
        {date}
      </span>
    </button>
  );
  if (blinking) return button;
  return (
    <Tooltip>
      <TooltipTrigger render={button} />
      <TooltipContent side="bottom">{WHOLE_VIEW_HINT}</TooltipContent>
    </Tooltip>
  );
}
