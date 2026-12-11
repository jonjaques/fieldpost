import { useEffect, useRef } from 'react';
import { telescopeAfterTitle } from '../../shared/brand';
import { CATALOG } from '../../shared/catalog';
import { FOOTPRINTS, skyLabel } from '../../shared/footprint';
import { useViewer } from './viewer';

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
export function SkyLabels() {
  const viewer = useViewer();
  const container = useRef<HTMLDivElement>(null);
  const nodes = useRef(new Map<string, HTMLButtonElement>());

  // The labels sit above the sky, so scrolling over one would otherwise do nothing.
  useEffect(() => {
    if (container.current) return viewer.controls.listenForWheel(container.current);
  }, [viewer]);

  useEffect(() => {
    return viewer.engine.onFrame((view) => {
      for (const footprint of FOOTPRINTS) {
        const node = nodes.current.get(footprint.image.id);
        if (!node) continue;
        const at = view.worldToScreen(footprint.center);
        const { radius, prominence } = skyLabel(footprint, view, viewer.engine.layers);
        const onScreen =
          at && at[0] > -40 && at[1] > -40 && at[0] < view.width + 40 && at[1] < view.height + 40;
        if (!at || !onScreen || prominence === 0) {
          node.style.visibility = 'hidden';
          continue;
        }
        const ring = Math.max(18, radius * 1.5);
        node.style.visibility = 'visible';
        node.style.opacity = String(prominence);
        node.style.transform = `translate3d(${at[0].toFixed(1)}px, ${at[1].toFixed(1)}px, 0)`;
        node.style.setProperty('--ring', `${ring.toFixed(1)}px`);
      }
    });
  }, [viewer]);

  return (
    <div ref={container} aria-hidden="true" className="pointer-events-none absolute inset-0 overflow-hidden">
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
          {/*
            Solid ink behind the name, so it stays legible on the brightest stretch of Milky Way.
            On touch screens an invisible ::after grows the 20px tag to a 44px target. It reaches
            12px up and down, which TOUCH_TARGET's 8px cannot, and the ring stays untouched.
          */}
          <span className="pointer-events-auto absolute top-[calc(var(--ring)/2+6px)] left-0 -translate-x-1/2 cursor-pointer rounded-sm bg-background px-1.5 py-0.5 text-xs font-semibold whitespace-nowrap text-foreground transition-[background-color] group-hover:bg-accent pointer-coarse:after:absolute pointer-coarse:after:-inset-x-2 pointer-coarse:after:-inset-y-3">
            {image.title}
            {/* Titles repeat across telescopes, as Orion does, so other layers say whose image it is. */}
            {telescopeAfterTitle(image.layer) && (
              <span className="font-normal text-muted-foreground"> · {telescopeAfterTitle(image.layer)}</span>
            )}
          </span>
        </button>
      ))}
    </div>
  );
}
