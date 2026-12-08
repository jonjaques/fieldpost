import { CheckIcon, HouseIcon, LinkIcon, MinusIcon, PlusIcon } from 'lucide-react';
import { useEffect, useState, type ReactElement, type ReactNode } from 'react';
import { Button } from '@/components/ui/button';
import { Separator } from '@/components/ui/separator';
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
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

export function Toolbar() {
  const viewer = useViewer();
  const surveyId = useViewerStore((state) => state.surveyId);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (!copied) return;
    const timer = setTimeout(() => setCopied(false), 1800);
    return () => clearTimeout(timer);
  }, [copied]);

  const share = async () => {
    const url = viewer.shareUrl();
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
    } catch {
      // Clipboard access can be refused. The address bar already holds the link.
      window.prompt('Copy this link', url);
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
        aria-label="Sky backdrop"
        className="rounded-lg bg-background/70 backdrop-blur-md"
      >
        {SURVEYS.map((survey) => (
          <Tooltip key={survey.id}>
            <TooltipTrigger render={<ToggleGroupItem value={survey.id}>{survey.label}</ToggleGroupItem>} />
            <TooltipContent side="bottom">{survey.hint}</TooltipContent>
          </Tooltip>
        ))}
      </ToggleGroup>

      <div className="flex flex-col items-center gap-0.5 rounded-lg border bg-background/70 p-1 backdrop-blur-md">
        <Tip label="Zoom in">
          <Button variant="ghost" size="icon" aria-label="Zoom in" onClick={() => viewer.controls.zoomBy(0.5)}>
            <PlusIcon />
          </Button>
        </Tip>
        <Tip label="Zoom out">
          <Button variant="ghost" size="icon" aria-label="Zoom out" onClick={() => viewer.controls.zoomBy(2)}>
            <MinusIcon />
          </Button>
        </Tip>
        <Separator className="my-0.5" />
        <Tip label="All six fields">
          <Button
            variant="ghost"
            size="icon"
            aria-label="Zoom out to show all six fields"
            onClick={() => viewer.goHome()}
          >
            <HouseIcon />
          </Button>
        </Tip>
        <Separator className="my-0.5" />
        <Tip label={copied ? 'Link copied' : 'Copy a link to this view'}>
          <Button variant="ghost" size="icon" aria-label="Copy a link to this view" onClick={share}>
            {copied ? <CheckIcon /> : <LinkIcon />}
          </Button>
        </Tip>
      </div>
    </div>
  );
}
