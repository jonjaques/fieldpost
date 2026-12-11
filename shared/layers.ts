/**
 * Layers: one per telescope. Every observation belongs to exactly one, and a
 * visitor switches a whole layer on or off rather than single images.
 *
 * The layers stack in a layer order, which the visitor can change. Wherever
 * observations overlap, a higher layer is drawn over a lower one and is the
 * one a view selects (see stackOrder in shared/footprint.ts). By default
 * Roman sits at the bottom, so that a Hubble or Webb image, much smaller,
 * shows over the Roman field it lies in. Put Roman on top and its field
 * covers them instead.
 *
 * No three.js and no DOM: the client, the Worker and the build all read it.
 */

/** Every layer, in the default layer order, bottom to top. A link names layers by these ids (see shared/link.ts). */
export const LAYER_IDS = ['roman', 'hubble', 'webb'] as const;

/** One telescope's layer: 'roman', 'hubble' or 'webb'. */
export type LayerId = (typeof LAYER_IDS)[number];

/** Which layers are switched on. Never mutated: a change makes a new set. */
export type LayerSet = ReadonlySet<LayerId>;

/**
 * The order the layers stack in, bottom to top. It always holds every layer
 * exactly once, switched on or not, so a layer switched back on returns to
 * the place it had. Never mutated: a change makes a new array.
 */
export type LayerOrder = readonly LayerId[];

/** Every layer on, as a page opens unless its link says otherwise. */
export const ALL_LAYERS: LayerSet = new Set(LAYER_IDS);

/** The layer order a page opens with unless its link says otherwise: Roman at the bottom, Webb on top. */
export const DEFAULT_ORDER: LayerOrder = LAYER_IDS;

/** True when `value` names a layer. */
export function isLayerId(value: string): value is LayerId {
  return (LAYER_IDS as readonly string[]).includes(value);
}

/** A layer's place in an order: 0 for the bottom layer. */
export function layerRank(layer: LayerId, order: LayerOrder = DEFAULT_ORDER): number {
  return order.indexOf(layer);
}

/** True when the set holds every layer, the state a link leaves unwritten. */
export function allLayersOn(layers: LayerSet): boolean {
  return LAYER_IDS.every((layer) => layers.has(layer));
}

/** The set with one layer switched on or off. */
export function withLayer(layers: LayerSet, layer: LayerId, on: boolean): LayerSet {
  const next = new Set(layers);
  if (on) next.add(layer);
  else next.delete(layer);
  return next;
}

/** True when two orders stack the layers the same way. */
export function sameOrder(a: LayerOrder, b: LayerOrder): boolean {
  return a.length === b.length && a.every((layer, i) => layer === b[i]);
}

/**
 * A complete layer order from a list of ids, bottom to top. Ids that name no
 * layer, and repeats, are dropped. Layers the list leaves out go under the
 * ones it names, in the default order among themselves, so a list from a
 * version with fewer layers still stacks what it names as it says, and a new
 * layer starts at the bottom, out of the way.
 */
export function layerOrder(ids: Iterable<string>): LayerOrder {
  const named: LayerId[] = [];
  for (const id of ids) if (isLayerId(id) && !named.includes(id)) named.push(id);
  return [...DEFAULT_ORDER.filter((layer) => !named.includes(layer)), ...named];
}

/**
 * The order with one layer moved to `rank`, its new place counted from the
 * bottom, and the others closed up around it in their order. A rank past
 * either end puts it at that end.
 */
export function withLayerAt(order: LayerOrder, layer: LayerId, rank: number): LayerOrder {
  const rest = order.filter((id) => id !== layer);
  const at = Math.max(0, Math.min(rest.length, Math.round(rank)));
  return [...rest.slice(0, at), layer, ...rest.slice(at)];
}

/**
 * The order top first, as the panel lists it: the layer drawn over the
 * others leads, the way a stack of layers reads in an image editor.
 */
export function topFirst(order: LayerOrder): LayerId[] {
  return [...order].reverse();
}

/** The order with one layer moved to `place`, counted from the top as the panel lists it (0 on top). */
export function withLayerFromTop(order: LayerOrder, layer: LayerId, place: number): LayerOrder {
  return withLayerAt(order, layer, order.length - 1 - place);
}
