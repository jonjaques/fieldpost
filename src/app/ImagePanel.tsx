import { ArrowUpRightIcon, ChevronDownIcon } from 'lucide-react';
import { useState } from 'react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { ScrollArea } from '@/components/ui/scroll-area';
import { cn } from '@/lib/utils';
import { useViewer, useViewerStore } from './viewer';

/** The six Roman fields. Picking one flies there; the one in view shows its details. */
export function ImagePanel() {
  const viewer = useViewer();
  const activeId = useViewerStore((state) => state.frame?.activeImageId ?? null);
  // Start collapsed on phones, where the list would cover most of the sky.
  const [open, setOpen] = useState(() => window.matchMedia('(min-width: 640px)').matches);

  return (
    <section
      aria-label="Roman images"
      data-sky-inset="left"
      className="pointer-events-auto flex max-h-full w-72 max-w-[calc(100vw-5.5rem)] flex-col overflow-hidden rounded-xl border bg-background/75 backdrop-blur-md"
    >
      <header className="flex items-center justify-between gap-2 py-2 pr-2 pl-3">
        <div className="min-w-0">
          <h1 className="truncate text-sm font-semibold tracking-tight">Roman Sky</h1>
          <p className="truncate text-xs text-muted-foreground">First images, 7 December 2026</p>
        </div>
        <Button
          variant="ghost"
          size="icon-sm"
          aria-expanded={open}
          aria-controls="roman-image-list"
          aria-label={open ? 'Hide the image list' : 'Show the image list'}
          onClick={() => setOpen((value) => !value)}
        >
          <ChevronDownIcon className={cn('transition-transform', open && 'rotate-180')} />
        </Button>
      </header>

      {open && (
        <ScrollArea id="roman-image-list" className="min-h-0 border-t">
          <ul className="flex flex-col gap-0.5 p-1.5">
            {viewer.engine.images.map((layer) => {
              const { image } = layer;
              const active = image.id === activeId;
              return (
                <li key={image.id}>
                  <button
                    type="button"
                    aria-current={active ? 'true' : undefined}
                    onClick={() => viewer.flyToImage(image.id)}
                    className={cn(
                      'flex w-full cursor-pointer items-center gap-2.5 rounded-lg p-1.5 text-left outline-none transition-colors hover:bg-muted/60 focus-visible:ring-3 focus-visible:ring-ring/50',
                      active && 'bg-muted/80',
                    )}
                  >
                    <img
                      src={layer.thumbnailUrl}
                      alt=""
                      loading="lazy"
                      className="size-11 shrink-0 rounded-md bg-muted object-cover"
                    />
                    <span className="min-w-0">
                      <span className="block truncate text-sm font-medium">{image.title}</span>
                      <span className="block truncate text-xs text-muted-foreground">
                        {megapixels(image.width * image.height)} · {image.observed}
                      </span>
                    </span>
                  </button>
                  {active && (
                    <div className="flex flex-col gap-2 px-1.5 pt-1 pb-2">
                      <p className="text-xs leading-relaxed text-muted-foreground">{image.blurb}</p>
                      <div className="flex flex-wrap gap-1">
                        {image.filters.map((filter) => (
                          <Badge key={filter} variant="secondary" className="font-mono">
                            {filter}
                          </Badge>
                        ))}
                      </div>
                      <p className="text-[0.6875rem] leading-snug text-muted-foreground">{image.credit}</p>
                      <a
                        href={image.href}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center gap-1 self-start rounded-sm text-xs font-medium underline-offset-4 outline-none hover:underline focus-visible:ring-3 focus-visible:ring-ring/50"
                      >
                        Caption and downloads at NASA
                        <ArrowUpRightIcon className="size-3.5" />
                      </a>
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        </ScrollArea>
      )}
    </section>
  );
}

function megapixels(pixels: number): string {
  return pixels >= 1e9 ? `${(pixels / 1e9).toFixed(1)} gigapixels` : `${Math.round(pixels / 1e6)} megapixels`;
}
