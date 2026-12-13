import { useEffect, useLayoutEffect, useRef } from 'react';
import { telescopeAfterTitle } from '../../shared/brand';
import { CATALOG } from '../../shared/catalog';
import { skyLabels, type Box } from './sky-labels';
import { useViewer, useViewerStore } from './viewer';

/**
 * Markers that show where each field sits on the sky. At the scale of a
 * constellation the mosaics are specks one to three degrees across, so without
 * these there would be nothing to aim for. They fade out once a field is large
 * enough on screen to speak for itself. Only switched-on layers are labeled,
 * and a field inside a larger one is labeled once the larger one's label has
 * faded (see skyLabel), so at home only Roman's fields are named.
 *
 * Positions are written straight to the DOM on every frame. Going through
 * React state would re-render the list sixty times a second.
 *
 * The labels are a pointer shortcut only. The observation list offers the same
 * fly-to with the same names, so the layer is hidden from assistive tech and
 * kept out of the Tab order. Otherwise a keyboard user would tab through every
 * name twice and a screen reader would read each one twice.
 */
export function SkyLabels({ compact }: { compact: boolean }) {
  const viewer = useViewer();
  const container = useRef<HTMLDivElement>(null);
  const nodes = useRef(new Map<string, HTMLButtonElement>());
  const lines = useRef(new Map<string, SVGPathElement>());
  // A change of comparison controls can mount a new cover.
  const mode = useViewerStore((state) => state.compare?.mode);
  const phone = useViewerStore((state) => state.phone);

  // The labels sit above the sky, so scrolling over one would otherwise do nothing.
  useEffect(() => {
    if (container.current) return viewer.controls.listenForWheel(container.current);
  }, [viewer]);

  useLayoutEffect(() => {
    const stage = container.current!;
    const labels = [...nodes.current].map(([id, node]) => ({
      id,
      node,
      tag: node.lastElementChild as HTMLElement,
      line: lines.current.get(id)!,
    }));
    const sizes = new Map<string, DOMRectReadOnly>();
    const overlays = [...document.querySelectorAll<HTMLElement>('[data-compare-cover], [data-sky-cover]')];
    // The readout and attribution leave open sky between them on a wide screen.
    const plates = overlays.flatMap((node) => (node.dataset.skyCover === 'bottom' ? [...node.children] : [node]));
    let covers: Box[] = [];
    const measure = () => {
      const origin = stage.getBoundingClientRect();
      for (const { id, tag } of labels) sizes.set(id, tag.getBoundingClientRect());
      covers = plates.flatMap((node) => {
        const rect = node.getBoundingClientRect();
        if (!rect.width || !rect.height) return [];
        return [
          {
            left: rect.left - origin.left,
            top: rect.top - origin.top,
            right: rect.right - origin.left,
            bottom: rect.bottom - origin.top,
          },
        ];
      });
      viewer.invalidate();
    };
    // Transforms move the tags without resizing them. All layout reads stay
    // here, even when a pan calls the frame listener sixty times a second.
    const observer = new ResizeObserver(measure);
    for (const node of [stage, ...plates, ...labels.map(({ tag }) => tag)]) observer.observe(node, { box: 'border-box' });
    // The compare view's floating handle and side labels are covers that move
    // without resizing: a drag, a key, a tap on a label, the panel opening and
    // a longer date all reach them as a new inline `left`, some of them a
    // commit after the resize that caused it. Measure when that changes. A
    // pan leaves it alone, so it costs no layout read.
    const moved = new MutationObserver(measure);
    for (const node of overlays) {
      if (node.dataset.skyCover === 'compare') moved.observe(node, { attributes: true, attributeFilter: ['style'] });
    }

    const unsubscribe = viewer.engine.onFrame((view) => {
      const markers = skyLabels(view, viewer.engine.layers, sizes, covers);
      for (const { id, node, tag, line } of labels) {
        const marker = markers.get(id);
        node.style.visibility = marker ? 'visible' : 'hidden';
        if (!marker?.leader) line.removeAttribute('d');
        if (!marker) continue;
        const { x, y, diameter, prominence } = marker;
        node.style.opacity = String(prominence);
        node.style.transform = `translate3d(${x}px, ${y}px, 0)`;
        node.style.setProperty('--ring', `${diameter}px`);
        tag.style.visibility = marker.tag ? '' : 'hidden';
        if (marker.tag) tag.style.transform = `translate3d(${marker.tag.left - x}px, ${marker.tag.top - y}px, 0)`;
        if (marker.leader) {
          line.style.opacity = String(prominence);
          line.setAttribute('d', marker.leader);
        }
      }
    });
    return () => {
      unsubscribe();
      observer.disconnect();
      moved.disconnect();
    };
  }, [viewer, mode, phone, compact]);

  return (
    <div ref={container} aria-hidden="true" className="pointer-events-none absolute inset-0 overflow-hidden">
      {/* Keep the lines behind every name, including those of other fields. */}
      <svg className="absolute inset-0 size-full stroke-foreground/70">
        {CATALOG.map(({ id }) => (
          <path
            key={id}
            ref={(line) => {
              if (line) lines.current.set(id, line);
              else lines.current.delete(id);
            }}
          />
        ))}
      </svg>
      {CATALOG.map((image) => (
        <button
          key={image.id}
          type="button"
          ref={(node) => {
            if (node) nodes.current.set(image.id, node);
            else nodes.current.delete(image.id);
          }}
          tabIndex={-1}
          // A click would otherwise leave focus on a control that assistive tech cannot see.
          onMouseDown={(event) => event.preventDefault()}
          onClick={() => viewer.flyToImage(image.id)}
          style={{ visibility: 'hidden' }}
          className="group absolute top-0 left-0 size-0 outline-none"
        >
          {/* Only the name takes clicks. The ring lies over the field itself, and a drag that starts there should move the sky. */}
          <span className="absolute top-0 left-0 size-(--ring) -translate-x-1/2 -translate-y-1/2 rounded-full border border-foreground/70 shadow-[0_0_0_1px_rgb(0_0_0/0.45)] transition-colors group-hover:border-foreground" />
          {/* A real box, so the layout measures the whole touch target, even when the name wraps. */}
          <span className="pointer-events-auto absolute top-0 left-0 flex w-max cursor-pointer items-center justify-center max-[360px]:max-w-32 pointer-coarse:min-h-8 pointer-coarse:min-w-11 min-[960px]:pointer-coarse:min-h-11">
            <span className="rounded-sm bg-background px-1.5 py-0.5 text-xs font-semibold text-balance text-foreground transition-[background-color] group-hover:bg-accent">
              {image.title}
              {/* Titles repeat across telescopes, as Orion does, so other layers say whose image it is. */}
              {telescopeAfterTitle(image.layer) && (
                <span className="font-normal text-muted-foreground"> · {telescopeAfterTitle(image.layer)}</span>
              )}
            </span>
          </span>
        </button>
      ))}
    </div>
  );
}
