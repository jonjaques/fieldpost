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
  const [copied, setCopied] = useState(false);
  // Set when the clipboard refused the link, so it can be copied by hand.
  const [manualUrl, setManualUrl] = useState<string | null>(null);

  useEffect(() => {
    if (!copied) return;
    const timer = setTimeout(() => setCopied(false), 2000);
    return () => clearTimeout(timer);
  }, [copied]);

  const share = async () => {
    const url = viewer.shareUrl();
    try {
      await navigator.clipboard.writeText(url);
      setManualUrl(null);
      setCopied(true);
    } catch {
      // Clipboard access can be refused: no permission, or an insecure origin.
      setCopied(false);
      setManualUrl(url);
    }
  };

  return (
    <div className="pointer-events-auto flex flex-col items-end gap-2">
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
        className="rounded-lg bg-card shadow-lg shadow-black/40"
      >
        {SURVEYS.map((survey) => (
          <Tooltip key={survey.id}>
            <TooltipTrigger
              render={
                <ToggleGroupItem value={survey.id} className="pointer-coarse:h-11">
                  {survey.label}
                </ToggleGroupItem>
              }
            />
            <TooltipContent side={narrow ? 'left' : 'bottom'}>{survey.hint}</TooltipContent>
          </Tooltip>
        ))}
      </ToggleGroup>

      <div className="relative flex flex-col items-center gap-0.5 rounded-lg border bg-card p-1 shadow-lg shadow-black/40">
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
        <Separator className="my-0.5" />
        <Tip label="Copy link to view">
          <Button variant="ghost" size="icon-lg" aria-label="Copy link to view" className={CONTROL} onClick={share}>
            {copied ? <CheckIcon /> : <LinkIcon />}
          </Button>
        </Tip>
        {/* Always in the DOM, so screen readers are already watching it when the text arrives. */}
        <p
          role="status"
          className={cn(
            'pointer-events-none absolute right-full bottom-1 mr-2 rounded-md bg-background px-2.5 py-1.5 text-xs font-medium whitespace-nowrap text-foreground shadow-md shadow-black/40 transition-opacity',
            copied ? 'opacity-100' : 'opacity-0',
          )}
        >
          {copied ? 'Link copied' : ''}
        </p>
      </div>

      {manualUrl && (
        <div
          className="flex w-64 flex-col gap-2 rounded-panel border bg-card p-3 shadow-lg shadow-black/40"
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
  );
}
