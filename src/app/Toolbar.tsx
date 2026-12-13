import { ArrowLeftRightIcon, CheckIcon, Columns2Icon, HouseIcon, LinkIcon, MinusIcon, PlusIcon } from 'lucide-react';
import { useRef, useState, type ReactElement, type ReactNode } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Separator } from '@/components/ui/separator';
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { useMediaQuery } from '@/hooks/use-media-query';
import { cn } from '@/lib/utils';
import {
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
import { LinkCopied, useLinkCopiedPlacement } from './LinkCopied';
import { useViewer, useViewerStore } from './viewer';

function Tip({ label, children }: { label: ReactNode; children: ReactElement }) {
  return (
    <Tooltip>
      <TooltipTrigger render={children} />
      <TooltipContent side="left">{label}</TooltipContent>
    </Tooltip>
  );
}

const CONTROL = 'pointer-coarse:size-11';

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

/** A panel button's shape. Phones stand it upright inside the picker's width: icon over a short label. */
function panelShape(narrow: boolean): string {
  return narrow ? 'h-auto min-h-11 flex-col gap-1 px-1 py-1.5 text-xs leading-none' : 'h-9 gap-2 px-3 pointer-coarse:h-11';
}

export function Toolbar() {
  const viewer = useViewer();
  const surveyId = useViewerStore((state) => state.surveyId);
  // On phones the backdrop picker stands upright, leaving the image panel
  // beside it room for the full lockup.
  const narrow = useMediaQuery('(max-width: 639px)');
  const linkCopied = useLinkCopiedPlacement();
  const copied = useViewerStore((state) => state.copiedUrl !== null);
  // Set when the clipboard refused the link, so it can be copied by hand.
  const [manualUrl, setManualUrl] = useState<string | null>(null);
  const copyButton = useRef<HTMLButtonElement>(null);
  const closeManualCopy = () => {
    setManualUrl(null);
    copyButton.current?.focus();
  };
  // Backdrop hints sit beside the whole picker on wide screens (see below).
  const picker = useRef<HTMLDivElement>(null);

  return (
    // On a short wide screen the zoom controls stand beside the stack rather
    // than under it. In one column, with Compare's controls open on a coarse
    // pointer, they reach about 410px, so a phone held sideways pushed the zoom
    // controls over the attribution and, in a browser with its bars, off the
    // screen. Side by side they need about 250px.
    <div
      data-compare-cover="right"
      className="pointer-events-auto flex flex-col items-end gap-2 short:flex-row-reverse short:items-start"
    >
      {/* Backdrop and link share one width, so the link reads as a peer of the
          backdrop picker rather than a fourth zoom button. */}
      <div className="flex flex-col items-stretch gap-2">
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
          orientation={narrow ? 'vertical' : 'horizontal'}
          aria-label="Sky backdrop"
          className="w-full rounded-lg bg-card shadow-lg shadow-black/40"
        >
          {SURVEYS.map((survey) => (
            <Tooltip key={survey.id}>
              <TooltipTrigger
                render={
                  <ToggleGroupItem value={survey.id} className="flex-1 pointer-coarse:h-11">
                    {survey.label}
                  </ToggleGroupItem>
                }
              />
              {/*
                Wide: the picker lies flat with the link control right under it,
                so a hint below a toggle would cover that control, and one to its
                left would cover the next toggle. It goes left of the whole picker.
                Phones stand the picker upright, so each hint sits beside its toggle.
              */}
              <TooltipContent side="left" anchor={narrow ? undefined : picker}>
                {survey.hint}
              </TooltipContent>
            </Tooltip>
          ))}
        </ToggleGroup>

        <div className="relative">
          <Button
            ref={copyButton}
            variant="ghost"
            aria-label="Copy link to view"
            onClick={async () => setManualUrl(await viewer.copyLink())}
            className={cn(PANEL_BUTTON, panelShape(narrow))}
          >
            <span aria-hidden className="relative size-4">
              <LinkIcon className={cn(COPY_ICON, copied && HIDDEN_ICON)} />
              <CheckIcon className={cn('absolute inset-0', COPY_ICON, !copied && HIDDEN_ICON)} />
            </span>
            <span>{narrow ? 'Copy link' : 'Copy link to view'}</span>
          </Button>
          {linkCopied === 'beside' && <LinkCopied placement="beside" />}
          {/* Overlays the zoom controls rather than widening the column, which
              would squeeze the image panel beside it on phones. */}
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

        <CompareSwitch narrow={narrow} />
      </div>

      <div className="flex flex-col items-center gap-0.5 rounded-lg border bg-card p-1 shadow-lg shadow-black/40">
        <Tip label="Zoom in">
          <Button
            variant="ghost"
            size="icon-lg"
            aria-label="Zoom in"
            className={CONTROL}
            onClick={() => viewer.motion.zoomBy(0.5)}
          >
            <PlusIcon />
          </Button>
        </Tip>
        <Tip label="Zoom out">
          <Button
            variant="ghost"
            size="icon-lg"
            aria-label="Zoom out"
            className={CONTROL}
            onClick={() => viewer.motion.zoomBy(2)}
          >
            <MinusIcon />
          </Button>
        </Tip>
        <Separator className="my-0.5" />
        <Tip label="Show full sky">
          <Button
            variant="ghost"
            size="icon-lg"
            aria-label="Show full sky"
            className={CONTROL}
            onClick={() => viewer.goHome()}
          >
            <HouseIcon />
          </Button>
        </Tip>
      </div>
    </div>
  );
}

/**
 * The way into the compare view and out of it, under the link and the same
 * width. While comparing, the mode switch and Swap sides follow it. A phone's
 * mode switch has no blink (modesFor).
 */
function CompareSwitch({ narrow }: { narrow: boolean }) {
  const viewer = useViewer();
  const compare = useViewerStore((state) => state.compare);
  const phone = useViewerStore((state) => state.phone);
  return (
    <>
      <Tooltip>
        <TooltipTrigger
          render={
            <Button
              variant="ghost"
              aria-pressed={compare !== null}
              onClick={() => (compare ? viewer.stopComparing() : viewer.startComparing())}
              className={cn(compare ? PANEL_PRESSED : PANEL_BUTTON, panelShape(narrow))}
            >
              <Columns2Icon />
              <span>{COMPARE_CONTROL}</span>
            </Button>
          }
        />
        <TooltipContent side="left">{COMPARE_HINT}</TooltipContent>
      </Tooltip>
      {compare && (
        <>
          <ToggleGroup
            value={[compare.mode]}
            onValueChange={(value) => {
              // Pressing the pressed mode would leave none: keep it.
              const next = value[0];
              if (typeof next === 'string' && isCompareMode(next)) viewer.setMode(next);
            }}
            variant="outline"
            size="sm"
            spacing={0}
            orientation={narrow ? 'vertical' : 'horizontal'}
            aria-label={COMPARE_MODE_LABEL}
            className="w-full rounded-lg bg-card shadow-lg shadow-black/40"
          >
            {modesFor(phone).map((mode) => (
              <ToggleGroupItem key={mode} value={mode} className="flex-1 pointer-coarse:h-11">
                {COMPARE_MODE_NAME[mode]}
              </ToggleGroupItem>
            ))}
          </ToggleGroup>
          <Button variant="ghost" onClick={() => viewer.swapSides()} className={cn(PANEL_BUTTON, panelShape(narrow))}>
            <ArrowLeftRightIcon />
            <span>{narrow ? SWAP_SIDES_SHORT : SWAP_SIDES}</span>
          </Button>
        </>
      )}
    </>
  );
}
