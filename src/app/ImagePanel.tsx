import { ArrowUpRightIcon, ChevronDownIcon } from 'lucide-react';
import { useRef, useState, type ReactNode } from 'react';
import { Badge } from '@/components/ui/badge';
import { Popover, PopoverClose, PopoverContent, PopoverTitle, PopoverTrigger } from '@/components/ui/popover';
import { ScrollArea } from '@/components/ui/scroll-area';
import { cn, TOUCH_TARGET } from '@/lib/utils';
import { COLLECTION, COMPARE_CAPTION, dateLabel, LAYER_NAME, LICENSED_UNDER } from '../../shared/brand';
import { CATALOG, CATALOG_BY_ID, CATALOG_LAYERS, type CatalogImage } from '../../shared/catalog';
import type { LayerId } from '../../shared/layers';
import { About } from './About';
import { LayerControls } from './LayerControls';
import { useViewer, useViewerStore } from './viewer';

/**
 * The layer controls (LayerControls), then the observations, grouped by
 * layer: Roman, then Hubble, then Webb, in catalog order whatever the layer
 * order. Picking an observation flies there; the one in view shows its
 * details.
 */
export function ImagePanel({ compact }: { compact: boolean }) {
  const viewer = useViewer();
  const activeId = useViewerStore((state) => state.frame?.activeImageId ?? null);
  // Start collapsed on phones, where the list would cover most of the sky.
  const [open, setOpen] = useState(!compact);
  const list = useRef<HTMLDivElement>(null);
  const active = activeId ? CATALOG_BY_ID.get(activeId) : undefined;
  // While comparing, the two sides decide which layers are visible.
  const layersDrawn = useViewerStore((state) => state.layers);
  const compare = useViewerStore((state) => state.compare);
  // Only the thumbnail comes from the tile layers, which know where tiles are served.
  const thumbnails = new Map(viewer.engine.images.map((layer) => [layer.image.id, layer.thumbnailUrl]));

  const pick = (id: string) => {
    viewer.flyToImage(id);
    if (compact) setOpen(false);
  };
  // A flex item can shrink inside the panel's max-height, so the list scrolls
  // even on a short screen. In compact comparison the side pickers live with
  // the mode and Swap in View settings.
  const body = (
    <ScrollArea className="flex min-h-0 flex-col border-t">
      {(!compare || !compact) && <LayerControls />}
      {compare && !compact && (
        <p className="border-t px-3 py-2 text-xs leading-relaxed text-muted-foreground">{COMPARE_CAPTION}</p>
      )}
      <div
        ref={list}
        id="observation-list"
        // A row behind the sticky heading still counts as in view.
        // Allow 28px for the heading and 6px at either edge for the ring.
        className="flex flex-col gap-1.5 border-t p-1.5 [&_:is(button,a)]:scroll-mt-8.5 [&_:is(button,a)]:scroll-mb-1.5"
        onFocus={({ target }) => {
          if (target.matches(':focus-visible')) target.scrollIntoView({ block: 'nearest' });
        }}
      >
        {CATALOG_LAYERS.map((layer) => (
          <LayerGroup
            key={layer}
            layer={layer}
            drawn={layersDrawn.has(layer)}
            activeId={activeId}
            thumbnails={thumbnails}
            onPick={pick}
          />
        ))}
      </div>
    </ScrollArea>
  );

  if (compact) {
    return (
      <Popover open={open} onOpenChange={setOpen}>
        <h1 data-compare-cover="left" className="min-w-0">
          <PopoverTrigger
            aria-label={active ? `Observations, ${active.title}, ${LAYER_NAME[active.layer]}` : 'Fieldpost observations'}
            className="pointer-events-auto flex min-h-9.5 max-w-full cursor-pointer items-center gap-2 rounded-lg border bg-card px-2 py-1 text-left shadow-lg shadow-black/40 focus-ring hover:bg-accent"
          >
            {active ? (
              <span className="min-w-0 text-xs leading-tight text-balance">
                <span className="block font-semibold">{active.title}</span>
                <span className="text-muted-foreground">{LAYER_NAME[active.layer]}</span>
              </span>
            ) : (
              <img src="/brand/lockup-dark.svg" alt="Fieldpost" width={104} height={22} className="min-w-0" />
            )}
            <ChevronDownIcon aria-hidden className={cn('size-4 shrink-0 transition-transform motion-reduce:transition-none', open && 'rotate-180')} />
          </PopoverTrigger>
        </h1>
        <PopoverContent
          align="start"
          sideOffset={8}
          initialFocus={() => {
            // Opening an observation by name should reveal its details, even
            // when its row is several screens down the list.
            const current = list.current?.querySelector<HTMLElement>('[aria-current="true"]');
            current?.scrollIntoView({ block: 'start' });
            return current ?? true;
          }}
          className="w-78 max-w-[min(var(--available-width),100vw-1rem)] gap-0 overflow-hidden p-0"
        >
          <div className="flex shrink-0 items-center gap-3 py-2 pr-2 pl-3">
            <PopoverTitle className="mr-auto">Observations</PopoverTitle>
            <About />
            <PopoverClose label="Close observations" />
          </div>
          {body}
        </PopoverContent>
      </Popover>
    );
  }

  return (
    <section
      aria-label="Observations"
      data-sky-inset="left"
      data-compare-cover="left"
      className="pointer-events-auto flex max-h-full w-78 flex-col overflow-hidden rounded-panel border bg-card text-card-foreground shadow-lg shadow-black/40"
    >
      <header className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-2 py-2.5 pr-2 pl-3 pointer-coarse:gap-y-4">
        {/*
          The stamp is 14px tall at 120px wide. The padding gives it a quarter
          of its height as clear space.
        */}
        <h1 className="p-1">
          <img
            src="/brand/lockup-dark.svg"
            alt="Fieldpost"
            width={120}
            height={25}
            className="block h-auto w-30"
          />
        </h1>
        <About />
        {/*
          The telescope can take a second line, since the same title can
          name several images.
          The chevron sits in a 28px column under the About button. On coarse
          pointers both targets grow 8px past their edges, so the rows sit
          16px apart to keep them from overlapping.
        */}
        <button
          type="button"
          aria-expanded={open}
          aria-controls="observation-list"
          onClick={() => setOpen((value) => !value)}
          className={cn(
            'col-span-2 flex min-h-6 w-full min-w-0 cursor-pointer items-center rounded-md ps-1 text-left text-xs text-muted-foreground transition-[background-color] focus-ring hover:bg-accent/50 pointer-coarse:min-h-7',
            TOUCH_TARGET,
          )}
        >
          {active ? (
            <ObservationLine detail={active.layer === 'roman' ? COLLECTION : LAYER_NAME[active.layer]}>
              <span className="font-medium text-balance text-foreground">{active.title}</span>
            </ObservationLine>
          ) : (
            <span className="min-w-0 flex-1">{COLLECTION}</span>
          )}
          <span className="grid w-7 shrink-0 place-items-center text-foreground">
            <ChevronDownIcon aria-hidden className={cn('size-4 transition-transform', open && 'rotate-180')} />
          </span>
        </button>
      </header>

      {open && body}
    </section>
  );
}

/**
 * One layer's observations under a header that names the telescope. The
 * header sticks to the top of the list while its rows scroll under it, so a
 * long list still says whose observations are in view. A layer that is not
 * drawn, switched off or on neither side, keeps its rows listed and readable.
 * Picking one switches its layer back on (Viewer.flyToImage), or while
 * comparing puts it on a side.
 */
function LayerGroup({
  layer,
  drawn,
  activeId,
  thumbnails,
  onPick,
}: {
  layer: LayerId;
  drawn: boolean;
  activeId: string | null;
  thumbnails: ReadonlyMap<string, string>;
  onPick: (id: string) => void;
}) {
  const headingId = `layer-heading-${layer}`;
  return (
    <section aria-labelledby={headingId}>
      <h2
        id={headingId}
        className="sticky top-0 z-10 truncate rounded-md bg-card px-2 py-1.5 text-xs font-semibold text-muted-foreground"
      >
        {LAYER_NAME[layer]}
        {!drawn && <span className="font-normal"> · Hidden</span>}
      </h2>
      <ul className="flex flex-col gap-0.5 pt-1.5">
        {CATALOG.filter((image) => image.layer === layer).map((image) => (
          <ObservationRow
            key={image.id}
            image={image}
            active={image.id === activeId}
            drawn={drawn}
            thumbnail={thumbnails.get(image.id)}
            onPick={onPick}
          />
        ))}
      </ul>
    </section>
  );
}

function ObservationRow({
  image,
  active,
  drawn,
  thumbnail,
  onPick,
}: {
  image: CatalogImage;
  active: boolean;
  drawn: boolean;
  thumbnail: string | undefined;
  onPick: (id: string) => void;
}) {
  return (
    <li>
      <button
        type="button"
        aria-current={active ? 'true' : undefined}
        onClick={() => onPick(image.id)}
        className={cn(
          'flex w-full cursor-pointer items-center gap-2.5 rounded-lg border-s-3 border-transparent py-1.5 ps-1 pe-1.5 text-left transition-[background-color] focus-ring hover:bg-accent/50',
          active && 'border-primary bg-accent hover:bg-accent',
        )}
      >
        <img
          src={thumbnail}
          alt=""
          loading="lazy"
          // A failed thumbnail swaps to a transparent pixel, so the muted swatch
          // behind it shows instead of a broken-image icon.
          onError={(event) => {
            event.currentTarget.src = 'data:image/gif;base64,R0lGODlhAQABAIAAAAAAAP///yH5BAEAAAAALAAAAAABAAEAAAIBRAA7';
          }}
          className={cn('size-11 shrink-0 rounded-md bg-muted object-cover', !drawn && 'opacity-60')}
        />
        <span className="min-w-0">
          <span className="block text-sm font-semibold text-balance">{image.title}</span>{' '}
          <ObservationLine detail={dateLabel(image.observed, image.released)}>
            {megapixels(image.width * image.height)}
          </ObservationLine>
        </span>
      </button>
      {active && <ObservationDetails image={image} />}
    </li>
  );
}

/**
 * A date or telescope stays together when it wraps. The dot sits in the
 * gap, outside the line's edge when the detail starts a line of its own.
 */
function ObservationLine({ children, detail }: { children: ReactNode; detail: string }) {
  return (
    <span className="flex min-w-0 flex-1 flex-wrap gap-x-3 overflow-x-clip text-xs text-muted-foreground">
      {children}
      <span className="relative">
        <span className="absolute -start-2">{' · '}</span>
        {detail}
      </span>
    </span>
  );
}

/**
 * The selected observation's details. The credit is the source's, verbatim.
 * An ESA image also links its license and says what Fieldpost changed, as
 * CC BY 4.0 asks.
 */
function ObservationDetails({ image }: { image: CatalogImage }) {
  const link =
    'inline-flex items-center gap-1 self-start rounded-sm text-xs font-medium underline-offset-4 focus-ring hover:underline pointer-coarse:min-h-11';
  return (
    <div className="flex flex-col gap-2 px-2 pt-1.5 pb-2">
      <p className="text-xs leading-relaxed text-muted-foreground">{image.blurb}</p>
      <div className="flex flex-wrap items-center gap-1">
        <span className="me-1 text-xs text-muted-foreground">{image.instrument}</span>
        {image.filters.map((filter) => (
          <Badge key={filter} variant="secondary" className="font-mono">
            {filter}
          </Badge>
        ))}
      </div>
      <p className="text-[0.6875rem] leading-snug text-muted-foreground">{image.credit}</p>
      {image.license.href && (
        <p className="text-[0.6875rem] leading-snug text-muted-foreground">
          {LICENSED_UNDER}{' '}
          <a
            href={image.license.href}
            target="_blank"
            rel="noreferrer license"
            className="inline-flex items-center rounded-sm font-medium text-foreground underline underline-offset-2 focus-ring pointer-coarse:min-h-11 pointer-coarse:min-w-11"
          >
            {image.license.name}
          </a>
        </p>
      )}
      {image.edits && <p className="text-[0.6875rem] leading-snug text-muted-foreground">{image.edits}</p>}
      <a href={image.source.href} target="_blank" rel="noreferrer" className={link}>
        {image.source.label}
        <ArrowUpRightIcon aria-hidden className="size-3.5 shrink-0" />
      </a>
    </div>
  );
}

function megapixels(pixels: number): string {
  return pixels >= 1e9 ? `${(pixels / 1e9).toFixed(1)} gigapixels` : `${Math.round(pixels / 1e6)} megapixels`;
}
