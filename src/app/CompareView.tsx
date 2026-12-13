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
import { compareBand, controlLayout, handleCenter, handleTrack, labelPlaces, sideImage, splitAfterKey } from './compare';
import { useViewer, useViewerStore, type Viewer } from './viewer';

// The floating strip starts 22px above the handle's center. Allow 38px
// below that center for both the handle and the labels' touch padding.
const LABELS_TOP = 22 + 38;

/**
 * Marks what the handle and labels keep clear of: the panel
 * (data-compare-cover="left") and the toolbar ("right"), where they reach
 * down to the handle's height.
 */
const COMPARE_COVER = 'data-compare-cover';

/**
 * Marks what sky labels keep clear of (SkyLabels). In a row of its own the
 * whole row is marked. Floating, each control is marked instead, so a name
 * avoids the handle and the side labels and not the empty strip of sky
 * between them and the panels. They move by their inline `left`, which
 * SkyLabels watches, since moving resizes nothing.
 */
const skyCover = (marked: boolean) => (marked ? { 'data-sky-cover': 'compare' } : undefined);

/** Describes what a tap on a side's label does, for assistive tech. */
const WHOLE_VIEW_HINT_ID = 'whole-view-hint';

/** The Ring keyline that keeps a paper line apart from bright stars (DESIGN.md). */
const KEYLINE = 'shadow-[0_0_0_1px_rgb(0_0_0/0.45)]';

interface HandlePosition {
  left: number;
  floating: boolean;
}

function handleStyle(floating: boolean) {
  return cn(
    'pointer-events-auto absolute grid -translate-x-1/2 -translate-y-1/2 place-items-center rounded-full border-foreground bg-background text-foreground focus-ring',
    floating ? 'top-5.5 size-11 border-2' : 'top-4.5 size-8 border after:absolute after:-inset-1',
    KEYLINE,
  );
}

/**
 * The divider crosses the sky under the interface. Fade's track instead
 * follows the handle in its own row (CompareControls).
 */
export function CompareLine() {
  const compare = useViewerStore((state) => state.compare);
  if (compare?.mode !== 'divider') return null;
  const split = clampSplit(compare.split);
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
 * A handle and two side labels. They float in open sky on a large screen,
 * and have their own row above the compact footer.
 *
 * On the divider and the fade the handle is a slider. Only it drags, and it
 * holds the sky's controls meanwhile (SkyControls.hold), so a drag anywhere
 * else pans and a second finger never pinches. A tap on a side's label gives
 * that side the whole view, the way to compare without dragging. In blink
 * the handle's place holds play and pause, and the labels choose the side.
 */
export function CompareControls({ compact }: { compact: boolean }) {
  const compare = useViewerStore((state) => state.compare);
  return compare ? <Controls compare={compare} compact={compact} /> : null;
}

function Controls({ compare, compact }: { compare: Comparison; compact: boolean }) {
  const viewer = useViewer();
  // Each frame the readout gets also renames the sides, as the view moves.
  useViewerStore((state) => state.frame);
  const stage = useRef<HTMLDivElement>(null);
  const left = useRef<HTMLButtonElement>(null);
  const right = useRef<HTMLButtonElement>(null);
  const blinking = compare.mode === 'blink';
  const size = useSizes(stage, left, right, blinking, compact);
  const { band, layout } = size;
  const floating = layout === 'floating';
  const sky = { start: -size.offset, end: size.width - size.offset };
  const track = handleTrack(compare.mode, sky, band);
  const travel = track.end - track.start;

  // Blink has no line: its play button and labels sit in the middle of the band.
  const x = blinking ? (band.start + band.end) / 2 : track.start + (clampSplit(compare.split) / 100) * travel;
  const position = { left: handleCenter(x, band), floating };
  const { leftEnd, rightStart } = labelPlaces(x, band, size.left, size.right);
  const { forward, fov } = viewer.engine.view;
  const label = (side: Side, ref: RefObject<HTMLButtonElement | null>, at: number) => (
    <SideLabel
      key={side}
      ref={ref}
      side={side}
      compare={compare}
      date={sideDate(sideImage(compare, side, forward, fov))}
      position={floating ? at : undefined}
    />
  );

  return (
    // Measured before anything shows, so the labels never flash in the wrong place.
    <div
      ref={stage}
      {...skyCover(!floating)}
      className={cn(
        'pointer-events-none shrink-0',
        floating
          ? 'absolute inset-x-0 top-[calc(64%-22px)] h-23'
          : 'relative flex justify-between gap-2',
        layout === 'stacked' && 'grid grid-cols-2 justify-items-center pt-10',
      )}
      style={{ visibility: size.width ? undefined : 'hidden' }}
    >
      {compare.mode === 'fade' && (
        <div
          aria-hidden
          {...skyCover(floating)}
          className={cn('absolute h-0.5 -translate-y-1/2 bg-foreground/60', floating ? 'top-5.5' : 'top-4.5', KEYLINE)}
          style={{ left: track.start, width: Math.max(0, travel) }}
        />
      )}
      {blinking ? <BlinkButton {...position} /> : <Handle compare={compare} travel={travel} {...position} />}
      {label('left', left, leftEnd - size.left)}
      {label('right', right, rightStart)}
      <span id={WHOLE_VIEW_HINT_ID} hidden>
        {WHOLE_VIEW_HINT}
      </span>
    </div>
  );
}

/**
 * The page's width, where the controls start in it, both labels' widths and
 * the band they may use (see compareBand), kept up to date as any of them
 * changes, the panel opening and closing included. `blinking` is there
 * because the labels are new elements in blink, without their tooltips, and
 * need observing afresh.
 *
 * The page is the nearest `main`, which the divider's line and the canvas
 * fill, and `compact` is the page's own answer (COMPACT_QUERY). The window's
 * innerWidth is not used: a pinch zoom shrinks it on iOS while the line
 * stays put, so the handle would leave the line and drag at the wrong scale.
 */
function useSizes(
  stage: RefObject<HTMLElement | null>,
  left: RefObject<HTMLElement | null>,
  right: RefObject<HTMLElement | null>,
  blinking: boolean,
  compact: boolean,
) {
  const [size, setSize] = useState({ width: 0, offset: 0, left: 0, right: 0, band: { start: 0, end: 0 } });
  // Until the first measure the width is 0. Nothing shows before then.
  const layout = controlLayout(compact, size.width);
  useLayoutEffect(() => {
    const main = stage.current?.closest('main');
    const covers = [...document.querySelectorAll<HTMLElement>(`[${COMPARE_COVER}]`)];
    const measure = () => {
      const node = stage.current;
      if (!node || !main) return;
      const rect = node.getBoundingClientRect();
      const page = main.getBoundingClientRect();
      // The layout this width calls for. When it differs from the one drawn,
      // the next render draws it and this effect measures the labels again.
      const measured = controlLayout(compact, page.width);
      const reaching = covers.flatMap((cover) => {
        const box = cover.getBoundingClientRect();
        if (box.width === 0 || box.bottom < rect.top || box.top > rect.bottom) return [];
        const edge = cover.getAttribute(COMPARE_COVER) === 'right' ? ('right' as const) : ('left' as const);
        return [{ edge, start: box.left - rect.left, end: box.right - rect.left }];
      });
      const widths = { left: left.current?.offsetWidth ?? 0, right: right.current?.offsetWidth ?? 0 };
      const band = compareBand(measured, rect.width, widths, reaching);
      // Both rects are in the same coordinates, whichever viewport the browser measures from.
      const next = { width: page.width, offset: rect.left - page.left, ...widths, band };
      setSize((prev) =>
        prev.width === next.width &&
        prev.offset === next.offset &&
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
    for (const node of [main, stage.current, left.current, right.current, ...covers]) {
      if (node) observer.observe(node);
    }
    return () => observer.disconnect();
  }, [stage, left, right, blinking, compact, layout]);
  return { ...size, layout };
}

/**
 * The divider's handle, a slider to assistive tech that reads both sides'
 * shares (splitValue). The arrows move it in steps, Home and End to either
 * edge (splitAfterKey). A drag keeps the handle where it was taken rather
 * than jumping its middle to the pointer.
 */
function Handle({ compare, travel, left, floating }: HandlePosition & { compare: Comparison; travel: number }) {
  const viewer = useViewer();
  const drag = useRef<{ pointer: number; origin: number; step: number; split: number; release: () => void } | null>(null);
  // A handle that goes mid-drag, as when the back button ends the comparison, lets the sky go.
  useEffect(() => () => drag.current?.release(), []);

  const onPointerDown = (event: PointerEvent<HTMLDivElement>) => {
    if (travel <= 0 || drag.current || (event.pointerType === 'mouse' && event.button !== 0)) return;
    // No text selection and no compatibility mouse events. Focus stays where
    // it was: focusing the handle from script would show the keyboard's ring.
    event.preventDefault();
    event.currentTarget.setPointerCapture(event.pointerId);
    // Hold the scale for the whole gesture. A label can change width if
    // the sky is still moving when the drag starts.
    const step = 100 / travel;
    drag.current = {
      pointer: event.pointerId,
      origin: compare.split - event.clientX * step,
      step,
      split: compare.split,
      release: viewer.controls.hold(),
    };
  };

  const onPointerMove = (event: PointerEvent<HTMLDivElement>) => {
    const current = drag.current;
    if (!current || event.pointerId !== current.pointer) return;
    current.split = clampSplit(current.origin + event.clientX * current.step);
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
      {...skyCover(floating)}
      className={cn(handleStyle(floating), 'cursor-ew-resize touch-none')}
      style={{ left }}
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
function BlinkButton({ left, floating }: HandlePosition) {
  const viewer = useViewer();
  const playing = useViewerStore((state) => state.blink.playing);
  return (
    <button
      type="button"
      aria-label={playing ? BLINK_PAUSE : BLINK_PLAY}
      onClick={() => viewer.blinkPress({ kind: 'toggle' })}
      onKeyDown={(event) => pressByKey(event, viewer, { kind: 'toggle' })}
      onKeyUp={cancelSpaceClick}
      {...skyCover(floating)}
      className={cn(handleStyle(floating), 'cursor-pointer transition-[background-color] hover:bg-accent')}
      style={{ left }}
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
  position,
}: {
  ref: RefObject<HTMLButtonElement | null>;
  side: Side;
  compare: Comparison;
  date: string;
  position: number | undefined;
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
      {...skyCover(position !== undefined)}
      className={cn(
        'pointer-events-auto flex cursor-pointer rounded-sm bg-background px-1.5 py-0.5 text-xs font-semibold text-foreground transition-[background-color] focus-ring hover:bg-accent',
        'aria-pressed:bg-primary aria-pressed:text-primary-foreground aria-pressed:hover:bg-primary/90',
        position === undefined
          ? 'min-h-9 flex-col items-center justify-center px-2 leading-tight'
          : 'absolute items-baseline whitespace-nowrap pointer-coarse:after:absolute pointer-coarse:after:inset-x-0 pointer-coarse:after:-inset-y-3',
      )}
      style={position === undefined ? undefined : { left: position, top: LABELS_TOP }}
    >
      {LAYER_NAME[sideLayer(compare, side)]}
      <span className="font-normal text-muted-foreground in-aria-pressed:text-primary-foreground">
        <span className={position === undefined ? 'sr-only' : 'whitespace-pre'}>{' · '}</span>
        {date}
      </span>
    </button>
  );
  if (blinking) return button;
  return (
    <Tooltip>
      <TooltipTrigger render={button} />
      {/* Toward open sky: below the floating labels, and above the compact row, which has the footer under it. */}
      <TooltipContent side={position === undefined ? 'top' : 'bottom'}>{WHOLE_VIEW_HINT}</TooltipContent>
    </Tooltip>
  );
}
