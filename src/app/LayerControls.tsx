import { RestrictToVerticalAxis } from '@dnd-kit/abstract/modifiers';
import { Accessibility, type DragEndEvent, type DragOverEvent, type DragStartEvent } from '@dnd-kit/dom';
import { DragDropProvider } from '@dnd-kit/react';
import { isSortable, useSortable } from '@dnd-kit/react/sortable';
import { GripVerticalIcon } from 'lucide-react';
import { Fragment } from 'react';
import { Switch } from '@/components/ui/switch';
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group';
import { cn } from '@/lib/utils';
import {
  LAYER_DRAG_SPOKEN,
  LAYER_NAME,
  LAYER_ORDER_HINT,
  layerPlace,
  LAYERS_HEADING,
  MOVE_LAYER_INSTRUCTIONS,
  moveLayerLabel,
  SIDE_NAME,
  SIDE_PICKER_HINT,
  SIDE_PICKER_LABEL,
} from '../../shared/brand';
import { CATALOG_LAYERS } from '../../shared/catalog';
import type { Comparison, Side } from '../../shared/compare';
import { isLayerId, LAYER_IDS, topFirst, withLayerFromTop, type LayerId } from '../../shared/layers';
import { useViewer, useViewerStore } from './viewer';

const HEADING_ID = 'layers-heading';
const SIDES: readonly Side[] = ['left', 'right'];

/**
 * The panel's layer controls, over the observation list. In the plain view
 * they list the layers top first, each with a move button that drags it to
 * another place in the layer order and the switch that shows or hides it.
 * While comparing, each side draws one layer, so two pickers choose the
 * layer on each side instead, and the switches wait for the plain view.
 */
export function LayerControls() {
  const compare = useViewerStore((state) => state.compare);
  return (
    <section aria-labelledby={HEADING_ID} className="flex flex-col gap-1.5 p-1.5">
      <div className="px-2 pt-1">
        <h2 id={HEADING_ID} className="text-xs font-semibold">
          {LAYERS_HEADING}
        </h2>
        <p className="text-xs leading-relaxed text-muted-foreground">{compare ? SIDE_PICKER_HINT : LAYER_ORDER_HINT}</p>
      </div>
      {compare ? <SidePickers compare={compare} /> : <LayerOrderList />}
    </section>
  );
}

/** What assistive tech hears as a layer is dragged, by its place from the top. */
const ANNOUNCEMENTS = Accessibility.configure({
  screenReaderInstructions: { draggable: MOVE_LAYER_INSTRUCTIONS },
  announcements: {
    dragstart({ operation: { source } }: DragStartEvent) {
      if (!isSortable(source) || !isLayerId(String(source.id))) return;
      return LAYER_DRAG_SPOKEN.pickedUp(source.id as LayerId, layerPlace(source.index, LAYER_IDS.length));
    },
    // Announced before the list moves, so the place is the one the target holds now.
    dragover({ operation: { source, target } }: DragOverEvent) {
      if (!isSortable(source) || !isSortable(target) || source.id === target.id || !isLayerId(String(source.id))) return;
      return LAYER_DRAG_SPOKEN.moved(source.id as LayerId, layerPlace(target.index, LAYER_IDS.length));
    },
    dragend({ operation: { source }, canceled }: DragEndEvent) {
      if (!isSortable(source) || !isLayerId(String(source.id))) return;
      const layer = source.id as LayerId;
      return canceled
        ? LAYER_DRAG_SPOKEN.putBack(layer, layerPlace(source.initialIndex, LAYER_IDS.length))
        : LAYER_DRAG_SPOKEN.dropped(layer, layerPlace(source.index, LAYER_IDS.length));
    },
  },
});

/**
 * The layers top first, as the layer order stacks them. dnd-kit moves the
 * rows while a drag is under way. The order changes once, on the drop, which
 * redraws the sky and writes the address.
 */
function LayerOrderList() {
  const viewer = useViewer();
  const order = useViewerStore((state) => state.order);
  const switchedOn = useViewerStore((state) => state.switchedOn);
  return (
    <DragDropProvider
      plugins={(defaults) => [...defaults, ANNOUNCEMENTS]}
      onDragEnd={({ operation: { source }, canceled }) => {
        if (canceled || !isSortable(source) || source.index === source.initialIndex) return;
        const layer = String(source.id);
        if (!isLayerId(layer)) return;
        // Read now, since the handler may be one from an earlier render.
        viewer.setOrder(withLayerFromTop(useViewerStore.getState().order, layer, source.index));
      }}
    >
      <ul className="flex flex-col gap-0.5">
        {topFirst(order).map((layer, index) => (
          <LayerRow key={layer} layer={layer} index={index} on={switchedOn.has(layer)} />
        ))}
      </ul>
    </DragDropProvider>
  );
}

/**
 * One layer: its move button, its name and its switch. Only the move button
 * drags, so a tap on the name or the switch never starts one, and the rest
 * of the row scrolls the panel on a touch screen. The name labels the
 * switch, so the whole width past the move button toggles it. (dnd-kit calls
 * what drags a handle. Here that word is the divider's.)
 */
function LayerRow({ layer, index, on }: { layer: LayerId; index: number; on: boolean }) {
  const viewer = useViewer();
  const { ref, handleRef: moveButtonRef, isDragging } = useSortable({ id: layer, index, modifiers: [RestrictToVerticalAxis] });
  const switchId = `layer-switch-${layer}`;
  return (
    <li
      ref={ref}
      className={cn(
        'flex items-center gap-1 rounded-md bg-card py-1 ps-0.5 pe-1.5 pointer-coarse:min-h-11',
        isDragging && 'shadow-lg shadow-black/40 ring-1 ring-border',
      )}
    >
      <button
        ref={moveButtonRef}
        type="button"
        aria-label={moveLayerLabel(layer)}
        // touch-none, so a finger on the move button drags the row rather than scrolling the panel.
        className="grid size-7 shrink-0 cursor-grab touch-none place-items-center rounded-md text-muted-foreground transition-[background-color,color] focus-ring hover:bg-accent/50 hover:text-foreground active:cursor-grabbing pointer-coarse:size-10"
      >
        <GripVerticalIcon aria-hidden className="size-4" />
      </button>
      <label htmlFor={switchId} className="min-w-0 flex-1 cursor-pointer truncate text-sm font-medium">
        {LAYER_NAME[layer]}
      </label>
      <Switch id={switchId} checked={on} onCheckedChange={(checked) => viewer.setLayer(layer, checked)} />
    </li>
  );
}

/**
 * A picker for each side's layer, Roman, Hubble and Webb in catalog order so
 * each stays in one place whatever the sides show. Picking the layer the other
 * side shows swaps the sides (withSideLayer), so neither side is ever empty
 * and the two never match.
 */
function SidePickers({ compare }: { compare: Comparison }) {
  const viewer = useViewer();
  return (
    <div className="grid grid-cols-[auto_minmax(0,1fr)] items-center gap-x-2 gap-y-1.5 px-2 pb-1">
      {SIDES.map((side) => (
        <Fragment key={side}>
          <span aria-hidden className="text-xs font-semibold">
            {SIDE_NAME[side]}
          </span>
          <ToggleGroup
            value={[compare[side]]}
            onValueChange={(value) => {
              // Pressing the pressed layer would leave the side empty: keep it.
              const next = value[0];
              if (typeof next === 'string' && isLayerId(next)) viewer.setSideLayer(side, next);
            }}
            variant="outline"
            size="sm"
            spacing={0}
            aria-label={SIDE_PICKER_LABEL[side]}
            className="w-full"
          >
            {CATALOG_LAYERS.map((layer) => (
              <ToggleGroupItem key={layer} value={layer} className="flex-1 pointer-coarse:h-11">
                {LAYER_NAME[layer]}
              </ToggleGroupItem>
            ))}
          </ToggleGroup>
        </Fragment>
      ))}
    </div>
  );
}
