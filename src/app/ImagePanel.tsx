import { ArrowUpRightIcon, ChevronDownIcon } from 'lucide-react';
import { useState } from 'react';
import { Badge } from '@/components/ui/badge';
import { ScrollArea } from '@/components/ui/scroll-area';
import { Switch } from '@/components/ui/switch';
import { cn, TOUCH_TARGET } from '@/lib/utils';
import { COLLECTION, COMPARE_CAPTION, comparingNote, dateLabel, LAYER_NAME, LICENSED_UNDER } from '../../shared/brand';
import { CATALOG, CATALOG_BY_ID, CATALOG_LAYERS, type CatalogImage } from '../../shared/catalog';
import type { LayerId } from '../../shared/layers';
import { About } from './About';
import { useViewer, useViewerStore } from './viewer';

/**
 * The observations, grouped by layer: Roman, then Hubble, then Webb, each
 * under a header with the switch for that layer. Picking an observation flies
 * there; the one in view shows its details.
 */
export function ImagePanel() {
  const viewer = useViewer();
  const activeId = useViewerStore((state) => state.frame?.activeImageId ?? null);
  // Start collapsed on phones, where the list would cover most of the sky.
  const [open, setOpen] = useState(() => window.matchMedia('(min-width: 640px)').matches);
  const active = activeId ? CATALOG_BY_ID.get(activeId) : undefined;
  // Rows are dimmed by the layers drawn, both sides while comparing, and the
  // switches show the layers switched on, which wait while comparing.
  const layersDrawn = useViewerStore((state) => state.layers);
  const switchedOn = useViewerStore((state) => state.switchedOn);
  const compare = useViewerStore((state) => state.compare);
  // Only the thumbnail comes from the tile layers, which know where tiles are served.
  const thumbnails = new Map(viewer.engine.images.map((layer) => [layer.image.id, layer.thumbnailUrl]));

  return (
    <section
      aria-label="Observations"
      data-sky-inset="left"
      data-compare-cover="left"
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
          shrinks before the title does. A Hubble or Webb observation is named
          with its telescope instead, since it is not one of Roman's first images. The chevron sits in a 28px column, so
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
            {active ? (
              <>
                <span className="min-w-0 truncate font-medium text-foreground">{active.title}</span>
                <span className="min-w-0 shrink-[1000] truncate whitespace-pre">
                  {' · '}
                  {active.layer === 'roman' ? COLLECTION : LAYER_NAME[active.layer]}
                </span>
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

      {/*
        Everything under the header scrolls as one, so on a short screen the
        compare caption never pushes the list out of reach, and the header's
        toggle stays put. The caption says which differences are the
        telescopes' own. It sits outside the list so a phone, whose list starts
        collapsed, shows it too.

        The scroll area is a flex column because its viewport is height: 100%,
        which a panel sized only by max-height cannot resolve. As a block, the
        viewport took the whole list's height and the panel clipped it, so the
        list never scrolled. As a flex item, it shrinks to the room left.
      */}
      {(compare || open) && (
        <ScrollArea className="flex min-h-0 flex-col border-t">
          {compare && <p className="px-3 py-2 text-xs leading-relaxed text-muted-foreground">{COMPARE_CAPTION}</p>}
          {open && (
            <div id="observation-list" className={cn('flex flex-col gap-1.5 p-1.5', compare && 'border-t')}>
              {compare && (
                <p id={COMPARING_NOTE_ID} className="px-2 pt-1 text-xs leading-relaxed text-muted-foreground">
                  {comparingNote(compare)}
                </p>
              )}
              {CATALOG_LAYERS.map((layer) => (
                <LayerGroup
                  key={layer}
                  layer={layer}
                  on={switchedOn.has(layer)}
                  drawn={layersDrawn.has(layer)}
                  comparing={compare !== null}
                  activeId={activeId}
                  thumbnails={thumbnails}
                />
              ))}
            </div>
          )}
        </ScrollArea>
      )}
    </section>
  );
}

/** The note over the list while comparing, which the paused switches point to. */
const COMPARING_NOTE_ID = 'comparing-note';

/**
 * One layer's observations under a header that names the telescope and holds
 * its switch. The header sticks to the top of the list while its rows scroll
 * under it, so the switch stays in reach on a phone. Its label covers the
 * header's width, and the header is 44px tall on coarse pointers, so the
 * whole row is the switch's hit area. A switched-off layer's rows stay
 * listed, dimmed; picking one switches the layer back on (Viewer.flyToImage).
 *
 * While comparing, the sides decide what is drawn, so the switch waits,
 * disabled, at the plain view's setting, and the rows of a layer on neither
 * side are dimmed. Picking one puts its layer on a side instead.
 */
function LayerGroup({
  layer,
  on,
  drawn,
  comparing,
  activeId,
  thumbnails,
}: {
  layer: LayerId;
  on: boolean;
  drawn: boolean;
  comparing: boolean;
  activeId: string | null;
  thumbnails: ReadonlyMap<string, string>;
}) {
  const viewer = useViewer();
  const switchId = `layer-switch-${layer}`;
  const headingId = `layer-heading-${layer}`;
  return (
    <section aria-labelledby={headingId}>
      <div className="sticky top-0 z-10 flex items-center gap-2 rounded-md bg-card py-1.5 ps-2 pe-1.5 pointer-coarse:min-h-11">
        <h2 id={headingId} className="flex min-w-0 flex-1">
          <label
            htmlFor={switchId}
            className={cn('min-w-0 flex-1 truncate text-xs font-semibold', comparing ? 'cursor-default' : 'cursor-pointer')}
          >
            {LAYER_NAME[layer]}
          </label>
        </h2>
        <Switch
          id={switchId}
          checked={on}
          disabled={comparing}
          aria-describedby={comparing ? COMPARING_NOTE_ID : undefined}
          onCheckedChange={(checked) => viewer.setLayer(layer, checked)}
        />
      </div>
      <ul className="flex flex-col gap-0.5">
        {CATALOG.filter((image) => image.layer === layer).map((image) => (
          <ObservationRow
            key={image.id}
            image={image}
            active={image.id === activeId}
            dimmed={!drawn}
            thumbnail={thumbnails.get(image.id)}
          />
        ))}
      </ul>
    </section>
  );
}

function ObservationRow({
  image,
  active,
  dimmed,
  thumbnail,
}: {
  image: CatalogImage;
  active: boolean;
  dimmed: boolean;
  thumbnail: string | undefined;
}) {
  const viewer = useViewer();
  return (
    <li>
      <button
        type="button"
        aria-current={active ? 'true' : undefined}
        onClick={() => viewer.flyToImage(image.id)}
        className={cn(
          'flex w-full cursor-pointer items-center gap-2.5 rounded-lg border-s-3 border-transparent py-1.5 ps-1 pe-1.5 text-left transition-[background-color,opacity] focus-ring hover:bg-accent/50',
          active && 'border-primary bg-accent hover:bg-accent',
          dimmed && 'opacity-60',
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
          className="size-11 shrink-0 rounded-md bg-muted object-cover"
        />
        <span className="min-w-0">
          <span className="block truncate text-sm font-semibold">{image.title}</span>
          <span className="block truncate text-xs text-muted-foreground">
            {megapixels(image.width * image.height)} · {dateLabel(image.observed, image.released)}
          </span>
        </span>
      </button>
      {active && <ObservationDetails image={image} />}
    </li>
  );
}

/**
 * The selected observation's details. The credit is the source's, verbatim.
 * An ESA image also links its license and says what Fieldpost changed, as
 * CC BY 4.0 asks.
 */
function ObservationDetails({ image }: { image: CatalogImage }) {
  const link =
    'inline-flex items-center gap-1 self-start rounded-sm text-xs font-medium underline-offset-4 focus-ring hover:underline';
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
            className="rounded-sm font-medium text-foreground underline underline-offset-2 focus-ring"
          >
            {image.license.name}
          </a>
        </p>
      )}
      {image.edits && <p className="text-[0.6875rem] leading-snug text-muted-foreground">{image.edits}</p>}
      <a href={image.source.href} target="_blank" rel="noreferrer" className={link}>
        {image.source.label}
        <ArrowUpRightIcon className="size-3.5" />
      </a>
    </div>
  );
}

function megapixels(pixels: number): string {
  return pixels >= 1e9 ? `${(pixels / 1e9).toFixed(1)} gigapixels` : `${Math.round(pixels / 1e6)} megapixels`;
}
