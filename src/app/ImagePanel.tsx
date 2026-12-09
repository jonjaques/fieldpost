import { ArrowUpRightIcon, ChevronDownIcon } from 'lucide-react';
import { useState } from 'react';
import { Badge } from '@/components/ui/badge';
import { ScrollArea } from '@/components/ui/scroll-area';
import { cn, TOUCH_TARGET } from '@/lib/utils';
import { COLLECTION, dateLabel } from '../../shared/brand';
import { CATALOG, CATALOG_BY_ID } from '../../shared/catalog';
import { About } from './About';
import { useViewer, useViewerStore } from './viewer';

/** The six Roman fields. Picking one flies there; the one in view shows its details. */
export function ImagePanel() {
  const viewer = useViewer();
  const activeId = useViewerStore((state) => state.frame?.activeImageId ?? null);
  // Start collapsed on phones, where the list would cover most of the sky.
  const [open, setOpen] = useState(() => window.matchMedia('(min-width: 640px)').matches);
  const activeTitle = activeId ? CATALOG_BY_ID.get(activeId)?.title : undefined;
  // Only the thumbnail comes from the tile layers, which know where tiles are served.
  const thumbnails = new Map(viewer.engine.images.map((layer) => [layer.image.id, layer.thumbnailUrl]));

  return (
    <section
      aria-label="Roman first images"
      data-sky-inset="left"
      className="pointer-events-auto flex max-h-full w-78 max-w-[calc(100vw-5.5rem)] flex-col overflow-hidden rounded-panel border bg-card text-card-foreground shadow-lg shadow-black/40"
    >
      <header className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-2 py-2.5 pr-2 pl-3 pointer-coarse:gap-y-4">
        {/*
          The lockup carries outlined lettering, so it needs no font. Its stamp
          is 14px tall at 120px wide, and the padding is the quarter-stamp clear
          space. On the narrowest phones it drops to the 104px minimum.
        */}
        <h1 className="p-1">
          <img
            src="/brand/lockup-dark.svg"
            alt="Fieldpost"
            width={120}
            height={25}
            className="block h-auto w-30 max-[359px]:w-26"
          />
        </h1>
        <About />
        {/*
          The list's one toggle, on a row of its own so a narrow panel squeezes
          the label last. It names the observation in view, because a shared
          link on a phone opens with the list collapsed. The collection name
          shrinks before the title does. The chevron sits in a 28px column, so
          it lines up under the About button. On coarse pointers both this and
          About grow 8px past their edges, so the rows sit 16px apart to keep
          those targets from overlapping.
        */}
        <button
          type="button"
          aria-expanded={open}
          aria-controls="observation-list"
          onClick={() => setOpen((value) => !value)}
          className={cn(
            'col-span-2 flex h-6 w-full min-w-0 cursor-pointer items-center rounded-md ps-1 text-left text-xs text-muted-foreground transition-[background-color] focus-ring hover:bg-accent/50 pointer-coarse:h-7',
            TOUCH_TARGET,
          )}
        >
          <span className="flex min-w-0 flex-1">
            {activeTitle ? (
              <>
                <span className="min-w-0 truncate font-medium text-foreground">{activeTitle}</span>
                <span className="min-w-0 shrink-[1000] truncate whitespace-pre"> · {COLLECTION}</span>
              </>
            ) : (
              <span className="min-w-0 truncate">{COLLECTION}</span>
            )}
          </span>
          <span className="grid w-7 shrink-0 place-items-center text-foreground">
            <ChevronDownIcon aria-hidden className={cn('size-4 transition-transform', open && 'rotate-180')} />
          </span>
        </button>
      </header>

      {open && (
        <ScrollArea id="observation-list" className="min-h-0 border-t">
          <ul className="flex flex-col gap-0.5 p-1.5">
            {CATALOG.map((image) => {
              const active = image.id === activeId;
              return (
                <li key={image.id}>
                  <button
                    type="button"
                    aria-current={active ? 'true' : undefined}
                    onClick={() => viewer.flyToImage(image.id)}
                    className={cn(
                      'flex w-full cursor-pointer items-center gap-2.5 rounded-lg border-s-3 border-transparent py-1.5 ps-1 pe-1.5 text-left transition-[background-color] focus-ring hover:bg-accent/50',
                      active && 'border-primary bg-accent hover:bg-accent',
                    )}
                  >
                    <img
                      src={thumbnails.get(image.id)}
                      alt=""
                      loading="lazy"
                      // A failed thumbnail swaps to a transparent pixel, so the muted swatch
                      // behind it shows instead of a broken-image icon.
                      onError={(event) => {
                        event.currentTarget.src =
                          'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7';
                      }}
                      className="size-11 shrink-0 rounded-md bg-muted object-cover"
                    />
                    <span className="min-w-0">
                      <span className="block truncate text-sm font-semibold">{image.title}</span>
                      <span className="block truncate text-xs text-muted-foreground">
                        {megapixels(image.width * image.height)} · {dateLabel(image.observed, image.released)}
                      </span>
                    </span>
                  </button>
                  {active && (
                    <div className="flex flex-col gap-2 px-2 pt-1.5 pb-2">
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
                        href={image.source.href}
                        target="_blank"
                        rel="noreferrer"
                        className="inline-flex items-center gap-1 self-start rounded-sm text-xs font-medium underline-offset-4 focus-ring hover:underline"
                      >
                        {image.source.label}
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
