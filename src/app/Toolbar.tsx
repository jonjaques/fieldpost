import {
  ArrowLeftRightIcon,
  CheckIcon,
  Columns2Icon,
  HouseIcon,
  LinkIcon,
  MinusIcon,
  PlusIcon,
  SlidersHorizontalIcon,
} from 'lucide-react';
import { useRef, useState, type ReactElement, type ReactNode } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Popover, PopoverClose, PopoverContent, PopoverTitle, PopoverTrigger } from '@/components/ui/popover';
import { Separator } from '@/components/ui/separator';
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { cn } from '@/lib/utils';
import {
  COMPARE_CAPTION,
  COMPARE_CONTROL,
  COMPARE_HINT,
  COMPARE_MODE_LABEL,
  COMPARE_MODE_NAME,
  SWAP_SIDES,
  SWAP_SIDES_SHORT,
} from '../../shared/brand';
import { isCompareMode } from '../../shared/compare';
import { SURVEYS } from '../viewer/surveys';
import { modesFor } from './compare';
import { LayerControls } from './LayerControls';
import { LinkCopied } from './LinkCopied';
import { useViewer, useViewerStore } from './viewer';

/**
 * A tooltip that opens away from the control's neighbors. A tooltip stays
 * open while the pointer is on it, so one that opens over the next control
 * takes the click meant for that control.
 */
function Tip({ label, side, children }: { label: ReactNode; side: 'left' | 'top'; children: ReactElement }) {
  return (
    <Tooltip>
      <TooltipTrigger render={children} />
      <TooltipContent side={side}>{label}</TooltipContent>
    </Tooltip>
  );
}

const SEGMENT = 'flex-1 pointer-coarse:h-11';

const COPY_ICON = 'transition-[opacity,scale,filter] duration-300 ease-[cubic-bezier(0.2,0,0,1)] motion-reduce:transition-none';
const HIDDEN_ICON = 'scale-[0.25] opacity-0 blur-[4px]';

/**
 * A button that is its own panel over the sky, as "Copy link to view" is. The
 * hover is opaque, unlike the ghost's translucent one, because the sky sits
 * right behind it.
 */
const PANEL_BUTTON =
  'w-full rounded-lg border-border bg-card text-foreground shadow-lg shadow-black/40 [--panel-hover:color-mix(in_oklch,var(--card),var(--accent))] hover:bg-(--panel-hover) dark:hover:bg-(--panel-hover)';

/**
 * A pressed panel button fills coral like the pressed backdrop, with the ink
 * inset under focus. Its hover is restated with dark:, which the panel's
 * dark:hover would otherwise outrank.
 */
const PANEL_PRESSED =
  'w-full rounded-lg border-primary bg-primary text-primary-foreground shadow-lg shadow-black/40 hover:bg-primary/90 dark:hover:bg-primary/90 hover:text-primary-foreground focus-visible:shadow-[inset_0_0_0_2px_var(--background),0_0_0_5px_var(--background)]';

/**
 * Compare pressed inside the compact tool group: the same coral fill, with no
 * panel of its own. The hover is restated here too, since the ghost's
 * dark:hover would otherwise outrank the fill and leave Night Ink text on
 * dark gray.
 */
const TOOL_PRESSED =
  'aria-pressed:bg-primary aria-pressed:text-primary-foreground aria-pressed:hover:bg-primary/90 dark:aria-pressed:hover:bg-primary/90 aria-pressed:focus-visible:shadow-[inset_0_0_0_2px_var(--background),0_0_0_5px_var(--background)]';

const TOOL_GROUP = 'pointer-events-auto flex items-center rounded-lg border bg-card p-0.5 shadow-lg shadow-black/40';

/** Keep sharing and comparison one press away, even when the choices move into View settings. */
export function Toolbar({ compact }: { compact: boolean }) {
  const viewer = useViewer();
  const comparing = useViewerStore((state) => state.compare !== null);
  const copied = useViewerStore((state) => state.copiedUrl !== null);
  // Set when the clipboard refused the link, so it can be copied by hand.
  const [manualUrl, setManualUrl] = useState<string | null>(null);
  const copyButton = useRef<HTMLButtonElement>(null);
  const closeManualCopy = () => {
    setManualUrl(null);
    copyButton.current?.focus();
  };
  const shape = compact ? 'h-8 gap-1.5 rounded-md px-2 text-xs' : 'h-9 gap-2 px-3 pointer-coarse:h-11';

  return (
    <div
      data-compare-cover="right"
      className={cn('relative shrink-0', compact ? TOOL_GROUP : 'flex flex-col items-end gap-2 [&>*]:pointer-events-auto')}
    >
      {!compact && <Backdrop />}
      <div className={compact ? 'contents' : 'relative w-full'}>
        <Button
          ref={copyButton}
          variant="ghost"
          size={compact ? 'icon' : 'default'}
          aria-label="Copy link to view"
          onClick={async () => setManualUrl(await viewer.copyLink())}
          className={compact ? 'rounded-md' : cn(PANEL_BUTTON, shape)}
        >
          <span aria-hidden className="relative size-4">
            <LinkIcon className={cn(COPY_ICON, copied && HIDDEN_ICON)} />
            <CheckIcon className={cn('absolute inset-0', COPY_ICON, !copied && HIDDEN_ICON)} />
          </span>
          {!compact && <span>Copy link to view</span>}
        </Button>
        {!compact && <LinkCopied placement="beside" />}
        {manualUrl && (
          <div
            className="absolute top-full right-0 z-10 mt-2 flex w-64 max-w-[calc(100vw-1.5rem)] flex-col gap-2 rounded-panel border bg-card p-3 shadow-lg shadow-black/40"
            onKeyDown={(event) => {
              if (event.key === 'Escape') closeManualCopy();
            }}
          >
            <label htmlFor="share-url" className="text-xs text-muted-foreground">
              Copy this URL to share your view.
            </label>
            <Input
              id="share-url"
              readOnly
              autoFocus
              value={manualUrl}
              onFocus={(event) => event.currentTarget.select()}
              className="font-mono text-xs pointer-coarse:min-h-11"
            />
            <Button variant="ghost" size="sm" className="self-end pointer-coarse:min-h-11" onClick={closeManualCopy}>
              Done
            </Button>
          </div>
        )}
      </div>

      <Tooltip>
        <TooltipTrigger
          render={
            <Button
              variant="ghost"
              aria-pressed={comparing}
              onClick={() => (comparing ? viewer.stopComparing() : viewer.startComparing())}
              className={cn(shape, compact ? TOOL_PRESSED : comparing ? PANEL_PRESSED : PANEL_BUTTON)}
            >
              <Columns2Icon className={compact ? 'max-[359px]:hidden' : undefined} />
              <span>{COMPARE_CONTROL}</span>
            </Button>
          }
        />
        <TooltipContent side={compact ? 'bottom' : 'left'}>{COMPARE_HINT}</TooltipContent>
      </Tooltip>
      {compact ? (
        <Popover>
          <PopoverTrigger render={<Button variant="ghost" size="icon" aria-label="View settings" className="rounded-md" />}>
            <SlidersHorizontalIcon />
          </PopoverTrigger>
          <PopoverContent align="end" sideOffset={8} className="gap-2">
            <div className="flex items-center justify-between">
              <PopoverTitle>{comparing ? COMPARE_MODE_LABEL : 'Sky backdrop'}</PopoverTitle>
              <PopoverClose label="Close view settings" />
            </div>
            {comparing && (
              <>
                <CompareModes compact />
                <LayerControls />
                <Separator />
                <h2 className="text-xs font-semibold">Sky backdrop</h2>
              </>
            )}
            <Backdrop />
            {comparing && <p className="text-xs leading-relaxed text-muted-foreground">{COMPARE_CAPTION}</p>}
          </PopoverContent>
        </Popover>
      ) : (
        <>
          {comparing && <CompareModes compact={false} />}
          <ZoomControls horizontal={false} />
        </>
      )}
    </div>
  );
}

function Backdrop() {
  const viewer = useViewer();
  const surveyId = useViewerStore((state) => state.surveyId);
  const picker = useRef<HTMLDivElement>(null);
  return (
    <ToggleGroup
      ref={picker}
      value={[surveyId]}
      onValueChange={(value) => {
        const next = value[0];
        if (typeof next === 'string') viewer.setSurvey(next);
      }}
      variant="outline"
      size="sm"
      spacing={0}
      aria-label="Sky backdrop"
      className="w-full rounded-lg bg-card shadow-lg shadow-black/40"
    >
      {SURVEYS.map((survey) => (
        <Tooltip key={survey.id}>
          <TooltipTrigger
            render={
              <ToggleGroupItem value={survey.id} className={SEGMENT}>
                {survey.label}
              </ToggleGroupItem>
            }
          />
          <TooltipContent side="left" anchor={picker}>{survey.hint}</TooltipContent>
        </Tooltip>
      ))}
    </ToggleGroup>
  );
}

/** Fit zoom and Home along the bottom edge when the right column is folded away. */
export function ZoomControls({ horizontal }: { horizontal: boolean }) {
  const viewer = useViewer();
  const shape = horizontal ? 'size-8 rounded-md' : 'pointer-coarse:size-11';
  // Beside a column and above a row, so a tooltip never lies over the other two buttons.
  const side = horizontal ? 'top' : 'left';
  return (
    <div className={cn(TOOL_GROUP, !horizontal && 'flex-col gap-0.5 p-1')}>
      <Tip label="Zoom in" side={side}>
        <Button
          variant="ghost"
          size="icon-lg"
          aria-label="Zoom in"
          className={shape}
          onClick={() => viewer.motion.zoomBy(0.5)}
        >
          <PlusIcon />
        </Button>
      </Tip>
      <Tip label="Zoom out" side={side}>
        <Button
          variant="ghost"
          size="icon-lg"
          aria-label="Zoom out"
          className={shape}
          onClick={() => viewer.motion.zoomBy(2)}
        >
          <MinusIcon />
        </Button>
      </Tip>
      <Separator
        orientation={horizontal ? 'vertical' : 'horizontal'}
        className={horizontal ? 'mx-0.5 data-vertical:h-5' : 'my-0.5'}
      />
      <Tip label="Show full sky" side={side}>
        <Button
          variant="ghost"
          size="icon-lg"
          aria-label="Show full sky"
          className={shape}
          onClick={() => viewer.goHome()}
        >
          <HouseIcon />
        </Button>
      </Tip>
    </div>
  );
}

function CompareModes({ compact }: { compact: boolean }) {
  const viewer = useViewer();
  const mode = useViewerStore((state) => state.compare?.mode);
  const phone = useViewerStore((state) => state.phone);
  if (!mode) return null;
  return (
    <div className={cn('flex w-full gap-2', !compact && 'flex-col')}>
      <ToggleGroup
        value={[mode]}
        onValueChange={(value) => {
          // Pressing the pressed mode would leave none: keep it.
          const next = value[0];
          if (typeof next === 'string' && isCompareMode(next)) viewer.setMode(next);
        }}
        variant="outline"
        size="sm"
        spacing={0}
        aria-label={COMPARE_MODE_LABEL}
        className="w-full rounded-lg bg-card shadow-lg shadow-black/40"
      >
        {modesFor(phone).map((mode) => (
          <ToggleGroupItem key={mode} value={mode} className={SEGMENT}>
            {COMPARE_MODE_NAME[mode]}
          </ToggleGroupItem>
        ))}
      </ToggleGroup>
      <Button
        variant="ghost"
        aria-label={SWAP_SIDES}
        onClick={() => viewer.swapSides()}
        className={compact ? 'h-auto min-w-11 px-2 text-xs' : cn(PANEL_BUTTON, 'h-9 gap-2 px-3 pointer-coarse:h-11')}
      >
        <ArrowLeftRightIcon />
        {(!compact || phone) && <span>{compact ? SWAP_SIDES_SHORT : SWAP_SIDES}</span>}
      </Button>
    </div>
  );
}
