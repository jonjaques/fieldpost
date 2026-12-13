# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users

- **Curious public.** Space fans who arrive from news coverage or a shared link around the Roman first-image release (7 December 2026). Many arrive on phones with no astronomy background. They want to see the pictures and get a sense of where these objects are in the sky.
- **Astronomy enthusiasts and science communicators.** People who care that each image sits at its true position and rotation, and who read the coordinate readout and compare backdrop surveys.
- **Educators and press.** People who frame one specific view, such as an object or a detail at a chosen zoom, and send it to a class, an article or a post.

## Product Purpose

Fieldpost is a sky atlas for the Nancy Grace Roman Space Telescope. It shows Roman's images at their true places on an all-sky backdrop. Visitors can zoom from most of a hemisphere down to single Roman pixels, and the address bar always holds a link to the current view.

It is successful when:

- people frame a view and send it on, and the link opens on that exact frame for whoever receives it;
- visitors leave knowing where an object is on the sky and how large it is, as well as how it looks up close.

## Positioning

Fieldpost puts each Roman image on the full sky instead of showing it in its own isolated zoom viewer. Each mosaic is drawn as a flat quad on its gnomonic tangent plane, with no resampling. The math runs in float64 so the deepest zoom stays exact. Every view can be shared as a link that restores its center, field of view, backdrop and selection.

Fieldpost is an **independent, unofficial project**. It uses public-domain NASA imagery and must never present itself as a NASA, STScI or mission product. Agency and survey names identify only the data sources.

## Operating Context

- The usual entry is a shared link from social media, chat, an article or a lesson. Link previews (title, coordinates, field of view, brand share card) are part of how the product is first met.
- Sessions are short and exploratory: drag, scroll or pinch to zoom, switch the backdrop, pick an observation from the list, copy a link.
- Usage spikes around Roman releases. Mobile and coarse-pointer use is expected.

## Capabilities and Constraints

- **Catalog:** three layers, one per telescope. The Roman layer is the six first-release mosaics, totaling 17.9 gigapixels: Milky Way Core, Orion Nebula, Large Magellanic Cloud, Carina Nebula Complex, Fornax A and Abell 3128. The Hubble and Webb layers hold images of the same fields from ESA's archives, under CC BY 4.0. Their records are in `shared/catalog.ts` and `shared/esa-observations.json`. The catalog is expected to grow with later Roman releases, so future work must not hard-code six.
- **Scope:** Fieldpost stays a focused viewer. It has no accounts, no uploads and no user-generated content. New capability should serve finding, understanding or sharing a view of the sky.
- **Backdrops:** HiPS surveys from CDS: 2MASS color (default, near-infrared like Roman), DSS2 and Gaia DR3.
- **Sharing:** the view lives in the query string: `ra`, `dec` and `fov` for the place and zoom, `bg` for the backdrop, `layers` for the layers switched on, `order` for the order they stack in, and `cmp`, `mode` and `split` for a comparison. Every parameter has a default and unknown ones are ignored. Previously shared links must keep working. The Worker writes link-preview metadata for crawlers, and every preview uses the brand's fallback card. There are no per-view rendered images.
- **Terminology:** use "observation" for one Roman image, "backdrop" for the all-sky survey, "first images" for the release collection, and "view" for a framed camera state.
- **Stack:** Cloudflare Worker with static assets, and tiles in R2. Vite, React 19, three.js, Tailwind v4 and shadcn/Base UI components, with bun as the package manager.

## Brand Commitments

- The Fieldpost brand kit is binding. [docs/brand.md](docs/brand.md) holds the copy table and rules, and [shared/brand.ts](shared/brand.ts) holds the approved strings.
- Use the descriptor verbatim: "A sky atlas for the Nancy Grace Roman Space Telescope". The optional promotional line is "Send a piece of the sky."
- Use the full telescope name on first mention in prose and "Roman" afterward. Actions are in sentence case. Keep release dates distinct from exposure dates. Pull names, dates, filters and credits from the observation record.
- Leave imagery and scientific color mappings alone. Keep each footprint at its true sky position and rotation.
- The lockups, stamp, favicons and share card are in `public/` and `public/brand/`. The wordmark is outlined DejaVu Serif, and its notice ships in `public/brand/notices.txt`.

## Evidence on Hand

- The six Roman mosaics and their per-image NASA credit lines (NASA, STScI, Caltech/IPAC), plus survey credits for 2MASS, DSS2 and Gaia DR3.
- The brand kit's share card (`public/brand/share-default.png`) and lockups.
- Technical measurements in the README, such as tile counts, sizes and request counts for a deep view.
- **Absent:** usage numbers, testimonials, press coverage and endorsements. Never fabricate them, and never imply endorsement by NASA or the mission.

## Product Principles

1. **True to the sky.** Position, rotation and scale are facts. Never distort or recolor the science to make a better picture.
2. **The link is the product.** Any framed view must be shareable, restorable and readable as a preview. Never break an existing link.
3. **Context before close-up.** Help people see where an object sits and how big it is, not only how it looks at full zoom.
4. **Focused, and ready to grow.** Keep the product a viewer, and build it so new releases join the catalog without redesign.
5. **Credit the sources, never borrow their authority.** Name NASA and the surveys as sources of data, while Fieldpost speaks as itself.

## Accessibility & Inclusion

From the brand kit's acceptance checks:

- Leave the image clear. Compact controls at the edges of the sky can use separate 32 px targets. Prefer 44 px touch targets inside panels and wherever the space is available.
- Keyboard focus must be visible on every control.
- Labels on the sky need a solid backing.
- Announce link copying through a polite status region, and show a selectable URL when the clipboard fails.
- Credits and backdrop attribution must stay reachable at every screen size.
- The canvas supports keyboard panning (arrow keys) and zooming (+ and −).
