import { CheckIcon, HouseIcon, LinkIcon, MinusIcon, PlusIcon } from 'lucide-react';
import { useEffect, useState, type ReactElement, type ReactNode } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Separator } from '@/components/ui/separator';
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { useMediaQuery } from '@/hooks/use-media-query';
import { cn } from '@/lib/utils';
import { SURVEYS } from '../viewer/surveys';
import { shortShareUrl } from './share-url';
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

export function Toolbar() {
  const viewer = useViewer();
  const surveyId = useViewerStore((state) => state.surveyId);
  // On phones the backdrop picker stands upright, leaving the image panel
  // beside it room for the full lockup.
  const narrow = useMediaQuery('(max-width: 639px)');
  // The link that was just copied, shown in the success plate for 2 seconds.
  const [copied, setCopied] = useState<string | null>(null);
  // Set when the clipboard refused the link, so it can be copied by hand.
  const [manualUrl, setManualUrl] = useState<string | null>(null);

  useEffect(() => {
    if (!copied) return;
    const timer = setTimeout(() => setCopied(null), 2000);
    return () => clearTimeout(timer);
  }, [copied]);

  const share = async () => {
    const url = viewer.shareUrl();
    try {
      await navigator.clipboard.writeText(url);
      setManualUrl(null);
      setCopied(url);
    } catch {
      // Clipboard access can be refused: no permission, or an insecure origin.
      setCopied(null);
      setManualUrl(url);
    }
  };

  return (
    <div className="pointer-events-auto flex flex-col items-end gap-2">
      {/* Backdrop and link share one width, so the link reads as a peer of the
          backdrop picker rather than a fourth zoom button. */}
      <div className="flex flex-col items-stretch gap-2">
        <ToggleGroup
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
              <TooltipContent side={narrow ? 'left' : 'bottom'}>{survey.hint}</TooltipContent>
            </Tooltip>
          ))}
        </ToggleGroup>

        <div className="relative">
          <Button
            variant="ghost"
            aria-label="Copy link to view"
            onClick={share}
            className={cn(
              // Its own panel over the sky. The hover is opaque, unlike the
              // ghost's translucent one, because the sky sits right behind it.
              'w-full rounded-lg border-border bg-card text-foreground shadow-lg shadow-black/40 [--panel-hover:color-mix(in_oklch,var(--card),var(--accent))] hover:bg-(--panel-hover) dark:hover:bg-(--panel-hover)',
              // Phones: icon over a short label, inside the upright picker's width.
              narrow
                ? 'h-auto min-h-11 flex-col gap-1 px-1 py-1.5 text-xs leading-none'
                : 'h-9 gap-2 px-3 pointer-coarse:h-11',
            )}
          >
            {copied ? <CheckIcon /> : <LinkIcon />}
            <span>{narrow ? 'Copy link' : 'Copy link to view'}</span>
          </Button>
          {/* Always in the DOM, so screen readers are already watching it when the text arrives. */}
          <div
            role="status"
            className={cn(
              'pointer-events-none absolute top-1/2 right-full mr-2 flex max-w-[min(17rem,calc(100vw-7rem))] -translate-y-1/2 flex-col gap-0.5 rounded-md bg-background px-2.5 py-1.5 text-xs whitespace-nowrap text-foreground shadow-md shadow-black/40 transition-opacity',
              copied ? 'opacity-100' : 'opacity-0',
            )}
          >
            {copied && (
              <>
                <span className="font-medium">Link copied</span>
                {/* What was sent, for the sender's eyes; not read aloud. */}
                <span aria-hidden="true" className="truncate font-mono text-[0.6875rem] text-muted-foreground tabular-nums">
                  {shortShareUrl(copied, 32)}
                </span>
              </>
            )}
          </div>
          {/* Overlays the zoom controls rather than widening the column, which
              would squeeze the image panel beside it on phones. */}
          {manualUrl && (
            <div
              className="absolute top-full right-0 z-10 mt-2 flex w-64 max-w-[calc(100vw-1.5rem)] flex-col gap-2 rounded-panel border bg-card p-3 shadow-lg shadow-black/40"
              onKeyDown={(event) => {
                if (event.key === 'Escape') setManualUrl(null);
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
                className="font-mono text-xs"
              />
              <Button variant="ghost" size="sm" className="self-end" onClick={() => setManualUrl(null)}>
                Done
              </Button>
            </div>
          )}
        </div>
      </div>

      <div className="flex flex-col items-center gap-0.5 rounded-lg border bg-card p-1 shadow-lg shadow-black/40">
        <Tip label="Zoom in">
          <Button
            variant="ghost"
            size="icon-lg"
            aria-label="Zoom in"
            className={CONTROL}
            onClick={() => viewer.controls.zoomBy(0.5)}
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
            onClick={() => viewer.controls.zoomBy(2)}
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
