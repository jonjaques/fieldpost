/**
 * Layers: one per telescope. Every observation belongs to exactly one, and a
 * visitor switches a whole layer on or off rather than single images.
 *
 * The order here is the stacking order, bottom to top. Wherever observations
 * overlap, a higher layer is drawn over a lower one and is the one a view
 * selects (see stackOrder in shared/footprint.ts). Roman sits at the bottom so
 * that a Hubble or Webb image, much smaller, shows over the Roman field it
 * lies in. The panel lists the layers in this order too, Roman first.
 *
 * No three.js and no DOM: the client, the Worker and the build all read it.
 */

/** Bottom to top. A link names layers by these ids (see shared/link.ts). */
export const LAYER_IDS = ['roman', 'hubble', 'webb'] as const;

export type LayerId = (typeof LAYER_IDS)[number];

/** Which layers are switched on. Never mutated: a change makes a new set. */
export type LayerSet = ReadonlySet<LayerId>;

/** Every layer on, as a page opens unless its link says otherwise. */
export const ALL_LAYERS: LayerSet = new Set(LAYER_IDS);

/** True when `value` names a layer. */
export function isLayerId(value: string): value is LayerId {
  return (LAYER_IDS as readonly string[]).includes(value);
}

/** A layer's place in the stack: 0 for the bottom layer. */
export function layerRank(layer: LayerId): number {
  return LAYER_IDS.indexOf(layer);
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
