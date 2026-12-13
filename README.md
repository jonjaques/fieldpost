# Fieldpost

**A sky atlas for the Nancy Grace Roman Space Telescope**

Fieldpost shows the first images from the Nancy Grace Roman Space Telescope, released on 7 December 2026, in the context of the full sky. The six mosaics sit at their true positions over an all-sky backdrop. You can zoom from most of a hemisphere down to single Roman pixels, and the address bar always holds a link to the current view.

Runs as a Cloudflare Worker with static assets. Tiles come from an R2 bucket.

## Run it

```sh
bun install
bun run dev         # http://localhost:5173
bun test            # sky math, footprints, links, motion and tile handling
bun run typecheck
bun run build
```

`bun run dev` needs no setup. The Worker fetches any tile it does not have from NASA and keeps a copy in a local simulated bucket.

## How it works

### The sky

The observer sits at the origin and the sky is the unit sphere around it. Roman orbits L2, 1.5 million km away, and nothing in these images is close enough for that to shift it, so one fixed viewpoint is exact for practical purposes.

Each mosaic is a gnomonic (TAN) projection, and a gnomonic image is a flat picture on a plane tangent to the sphere. So the viewer draws each tile as a flat quad on that plane and never resamples a pixel. Roman's astrometry comes from the AVM metadata embedded in NASA's published JPEGs and lives in [shared/catalog.ts](shared/catalog.ts). Hubble and Webb images are placed by ESA's published coordinates, recorded in [shared/esa-observations.json](shared/esa-observations.json), without a fit of Fieldpost's own, so some sit a few arcseconds off.

The view is oriented to the galaxy. It turns in galactic longitude and latitude with galactic north always up, so the Milky Way runs level and the two points where turning gets twitchy, the galactic poles, are far from every Roman field. The projection is stereographic. Zoomed in, it matches an ordinary camera to a fraction of a pixel. Zoomed out, it keeps shapes true and can hold all six fields at once, which a perspective camera cannot.

Dragging holds the sky. [SkyView.panToKeep](src/viewer/view.ts) solves in closed form for the view that puts the grabbed point under the pointer, so nothing slips. Wheel and pinch zoom use the same solve to pin the point under the cursor.

Each sky label's ring stays at the projected center of its field. At the widest zoom on a phone the outer fields land almost on the edges, so only the names move to fit. [skyLabels](src/app/sky-labels.ts) finds space for each whole hit area clear of the rings, the controls and the other names. It takes the nearest open spot, and counts one above or to the left of the ring as farther than its mirror image below or to the right, so a name pushed aside settles on one side instead of flipping between two as the sky moves. Names take their spots in catalog order, whatever their prominence. Two nested fields do not push each other's names ([nested](shared/footprint.ts)): one label fades in as the other fades out, so a name inside a fading ring sits under its own ring from the start. A ring also holds other names off less and less as it grows and fades, so nothing jumps on the frame it goes. A thin line connects a displaced name to its ring. [SkyLabels](src/app/SkyLabels.tsx) measures the targets and the parts of the interface marked with `data-compare-cover` or `data-sky-cover` when they resize. On a wide screen the compare view marks its handle and each side label rather than the strip they float in, so names use the sky between them. Those move without resizing, so SkyLabels also measures when their inline position changes. Panning uses those measurements without reading layout on each frame.

Every change of view over time goes through [SkyMotion](src/viewer/motion.ts): drags and their glide, zooms, keyboard nudges and flights. It takes the time as an argument and touches no DOM, so `bun test` runs a whole flight in a loop. A flight or a nudge takes the sky out of the hand: a pointer still down lets go until it is pressed again, so it cannot drag the view back. [SkyControls](src/viewer/controls.ts) only turns pointer, wheel and key events into its calls.

[Viewer](src/app/viewer.ts) follows the system's reduced motion preference, including changes while the atlas is open. With reduced motion, flights and zooms reach their targets at once, arrows pan in single steps and drags stop on release. Turning it on finishes a flight or zoom in progress and stops a glide where it is. A move can finish between frames, so Viewer reports the changed view to [ViewAddress](src/app/view-address.ts) before the motion ends. That way an immediate move away from home still puts coordinates in the link, and a flight home still drops them on arrival.

The same rule holds for an animated flight. Even if a background tab misses every frame before landing, the link includes the observation's coordinates.

Precision: a Roman pixel is 0.11 arcseconds, about 5e-7 radians, which is past what float32 can place on a unit sphere. All view and tile math runs in float64 on the CPU. The GPU receives each tile's matrix already multiplied into camera space, where the numbers are small and float32 is enough.

### Controls around the sky

At 960 by 640 or larger, the observation panel and toolbar occupy the top corners. Below either dimension, [App](src/app/App.tsx) keeps a compact row at each edge. The top left opens the observations and About. Choosing an image closes the list, and opening it again reveals that image's details. The link and Compare stay at the top right beside View settings, which holds the backdrop and, while comparing, the mode, side pickers, Swap and caption.

The field angle opens the full [readout](src/app/Readout.tsx). Credits opens the attribution for the layers drawn and the current backdrop. Zoom and Home stay at the bottom right. Status appears under the header so loading a tile cannot move the comparison controls. On compact screens and in comparisons, sky labels clear away once an observation is selected so the nested fields' names leave the image visible ([skyLabelsClear](src/app/sky-labels.ts)).

### Layers

Every observation belongs to one telescope's layer: Roman, Hubble or Webb ([shared/layers.ts](shared/layers.ts)). The Hubble and Webb images lie inside Roman's fields, so wherever they overlap one has to be drawn over the other. One stacking rule decides it, in [shared/footprint.ts](shared/footprint.ts): layer first, in the layer order, then the larger footprint under the smaller. The layer order starts with Roman at the bottom and Webb at the top, so a switched-on Hubble or Webb image covers Roman, and a small frame shows over the wide mosaic around it. A visitor can drag the layers into another order, and Roman on top then covers the others ([stackFor](shared/footprint.ts) gives the stack for any order).

The renderer and the selection both follow that rule. [tileDrawOrder](src/viewer/draw-order.ts) orders every tile of a higher observation over every tile of a lower one, and only then by level, all above the backdrop. A new order changes each pyramid's place in the stack ([SkyEngine.setOrder](src/viewer/engine.ts)), which renumbers the tiles already drawn, so nothing reloads. Before layers, tiles were ordered by level alone, which would have interleaved two overlapping images by zoom.

The home view fits the Roman layer only, so an image from another telescope never moves it.

The panel ([ImagePanel](src/app/ImagePanel.tsx)) opens with the layer controls ([LayerControls](src/app/LayerControls.tsx)), listed top first as in an image editor. Each row starts with a move button. The rest is one [switch](src/components/ui/switch.tsx), including the space between its name and track. Both controls are 44px tall on coarse pointers. Dragging uses [dnd-kit](https://dndkit.com), which also moves a layer from the keyboard (space or enter on the move button, then the arrows) and announces each step by the layer's place from the top. The order changes once, on the drop.

The panel keeps each observation's name and date in full, wrapping the date onto its own line when needed. A layer switched off or on neither side while comparing says "Hidden" in its sticky heading. Its thumbnails dim and its text stays legible. Keyboard focus scrolls the row or detail link clear of that heading, including the focus ring.

Under the controls the observations are grouped by layer, Roman first, in catalog order whatever the layer order, so a row never moves under the visitor's finger. Picking an observation whose layer is off switches the layer on. Picking one that a larger image from a layer above would hide, as Webb's Cosmic Cliffs covers nine tenths of Hubble's NGC 3324, moves its layer to the top ([orderShowing](shared/footprint.ts)), so the visitor sees the image they picked and its details, and the address carries the new order. Sky labels name only switched-on layers, and an image inside a larger one is named only as the larger one's label fades ([skyLabel](shared/footprint.ts)), so the home view names Roman's six fields and the Hubble and Webb images inside them can appear as you zoom in.

[SkyEngine](src/viewer/engine.ts) keeps each layer's pyramids in a group of its own and knows which layers are on. A switched-off layer draws nothing and requests no tiles: what it had in flight is aborted, and its loaded tiles are the first the shared budget lets go. Its base tiles stay, so switching it back on shows something at once.

### Tiles

Each image is a Deep Zoom pyramid. Every frame, [PyramidLayer](src/viewer/pyramid-layer.ts) works out which part of the image is on screen and which level matches the screen's pixel density. It asks for that level, every second level below it, and the single base tile, nearest the view center first. It draws coarse under fine, and hides a coarse tile once finer tiles cover its visible part.

What happens to a tile after a layer asks for it is the same for the images and the backdrop, so both layers hand it to [TileLifetime](src/viewer/tile-lifetime.ts):

- requests go out in the layer's priority order, and those for tiles that have left the view are canceled
- a decoded tile waits until it is about to be drawn, then uploads and fades in
- a failed tile is retried after a wait that grows with each failure in a row
- the least recently used tiles are evicted, never the coarsest ones

The network, the decoder and the clock sit behind one small interface, so the tests run the whole lifetime with tiles held in memory.

Every observation is a pyramid of its own, and up to five overlap in Orion. So the pyramids share one [TileBudget](src/viewer/tile-lifetime.ts): together they keep 192 decoded tiles, about 270 MB of texture, or twice what the frame draws when that is more, and the least recently used go first whichever pyramid holds them. Before layers each pyramid kept its own 160, and the total grew with every image a visitor looked at closely. A compact engine ([setCompact](src/viewer/engine.ts)) keeps 96 instead, as a phone does while comparing, since it then holds two layers' tiles for the view.

A browser can take the WebGL context away, as phones do under memory pressure. three.js keeps it restorable, and no frame runs until it is back. A tile's bitmap is closed once it is uploaded, so the GPU's copy was the only one: when the context returns, [SkyEngine.contextRestored](src/viewer/engine.ts) releases every uploaded tile and the view loads what it needs again. Decoded tiles still waiting to upload keep their pixels.

Uploading a decoded tile to the GPU is the one step that can stall a frame. A fast zoom can land twenty tiles at once, so arrivals queue, and [SkyRenderer](src/viewer/renderer.ts) uploads at most four a frame, stopping early once a frame has spent 4 ms on them. A tile is uploaded only when it is about to be drawn, which is also when three.js would upload it on its own. Until then it waits, decoded, or is dropped on eviction. The renderer draws on demand: a frame runs only when the view moves, a tile arrives or a fade is still running.

The mosaics have ragged outlines padded with black. A coverage mask built from the base tile marks the interior as opaque. Near the edge a pixel is opaque only if it has signal, so the padding shows the backdrop instead of hiding it.

A full-resolution view of the galactic center on a 1440 by 900 screen took 80 tile requests and 3.2 MB with NASA's 256 px tiles.

### Drawing a frame

[SkyRenderer](src/viewer/renderer.ts) draws each frame as a list of passes from [renderPlan](src/viewer/render-plan.ts). A pass draws the backdrop and the layers it names through the one camera, with every other layer's group hidden for that pass only. The plain view is one pass of the switched-on layers. A comparison draws one pass per side, each with exactly one layer, so where that layer has no image its side shows the backdrop:

- the divider holds each side to its own columns with the scissor test, split on a whole device pixel so the two meet with no gap or overlap
- fade draws its left side, backdrop and all, into an offscreen target first, then the right side onto the canvas, and lays the target over it at the split's opacity. Drawn straight over the canvas at half opacity, two overlapping tiles of one layer would cover it three quarters. The target stores sRGB, as the canvas does, so faint nebulosity keeps its gradations, and it is freed once the fade ends
- blink draws only the side showing

There is no second canvas and no second WebGL context, so the sides share one camera and cannot drift apart. The engine updates every layer once a frame, whatever the passes, so both sides' tiles share the frame's four uploads and one budget. renderPlan is a plain function and the tests run every mode through it. The renderer itself needs WebGL, so it has no test.

### Comparing

"Compare" in the toolbar opens the compare view, and pressing it again goes back to the plain view with the layers that were on before. Each side shows exactly one layer over the backdrop. Roman takes the right side. The left takes the layer of the observation the view is in among the others, by the selection rule, or failing that the topmost of them under the center, or else Hubble ([openingComparison](src/app/compare.ts)). So Roman's Orion field opens against Hubble's mosaic rather than a Webb frame too small to see, and Webb's Cosmic Cliffs opens against Roman. While comparing, the engine has both sides' layers on, so the side out of sight keeps loading and a drag or a cut finds its tiles there. Each side draws one layer, so the layer list gives way to a picker for each side: any two of Roman, Hubble and Webb can be compared. Picking the layer the other side shows swaps the sides ([withSideLayer](src/app/compare.ts)), so the two never match. The switches wait for the plain view. Picking an observation in another layer puts it on the side that is not Roman ([comparisonShowing](src/app/compare.ts)). The title, the readout and the selected observation choose among the two sides' layers, stacked in the layer order, as the Worker does for a link that compares.

The view opens on the divider. A mode switch offers fade and, on larger screens, blink. The [toolbar](src/app/Toolbar.tsx) also lets visitors swap the two sides of the [compare view](src/app/CompareView.tsx).

- Only the divider's handle drags. It is its own element over the sky and holds the sky's pointer input while it moves ([SkyControls.hold](src/viewer/controls.ts)), so a drag anywhere else pans and a second finger does not pinch. To assistive tech it is a slider that reads both shares, "Hubble 40 percent, Roman 60 percent". The arrows move it to the next 5%, and Home and End to either edge. The address changes once, when a drag ends.
- Each side's label names its layer and the date of its image under the view, "Released 2006" for a release so it is never read as an exposure, or "No image here". A tap on a label gives that side the whole view, the way to compare without dragging. [compareBand](src/app/compare.ts) gives the handle and labels their band in each layout. In the wide layout it keeps them between the panel and the toolbar. In the compact layout they have a row above the footer, where the handle keeps between the two labels. Under 520px wide the labels sit below the handle and leave it the whole row. The divider still tracks the split across the full view. The handle measures that view from `main`, which the line and the canvas fill, and takes compact from the one media query [App](src/app/App.tsx) reads. The window's own width is left alone, since a pinch zoom on a phone shrinks it while the line stays put.
- Fade maps the full opacity range to the space the handle can travel, so a change near either end still moves it.
- Blink puts play and pause where the handle was, and the labels choose the side. It cuts hard every 800 ms, and only once both sides have the tiles the view needs ([Blink](src/viewer/blink.ts)). Its clock never cuts more than three times in any one second, nor twice within 334 ms, whatever the presses, which keeps it under WCAG 2.3.1's flash threshold. A new telescope picked for the side showing changes the whole screen, so it counts as a cut too: until the clock allows it, that side keeps drawing the telescope it had, and the engine keeps that layer on ([Blink.compared](src/viewer/blink.ts)). A held key does not repeat, and a link never opens playing.

The caption next to the comparison settings explains why the images can differ. The telescopes draw spikes, star sizes and saturation differently by design, and the Hubble and Webb images sit where ESA's coordinates put them, so a small offset at the divider is possible. A phone ([PHONE_QUERY](src/app/compare.ts)) offers the divider and fade, and a blink link opens there on the divider. The rules live in [src/app/compare.ts](src/app/compare.ts) and the tests run them. The browser handles layout, dragging and focus, which the Bun tests do not exercise.

### About and tips

[About](src/app/About.tsx) opens from the observation panel. Base UI gives the popover focus and measures the room around its button. On a short screen the whole popover scrolls inside that space, so Page Down reaches the source credits and independence statement.

About, tooltips and the [Zoom explanation](src/app/Readout.tsx) share a [100 ms fade](src/components/ui/popover.tsx). A CSS transition follows Base UI's starting and ending states, so closing a tip partway through opening reverses the fade from its current opacity. Reduced motion skips it.

### Backdrop

The backdrop is a HiPS survey fetched from CDS in Strasbourg, drawn as HEALPix tiles by [HipsLayer](src/viewer/hips-layer.ts). The default is 2MASS color. It is public domain, uniform over the whole sky, and near-infrared like Roman, so the two line up star for star. DSS2 (visible light) and Gaia DR3 are one click away.

### Shareable links

The [toolbar](src/app/Toolbar.tsx) copies the current address. Its link icon changes to a check while “Link copied” is visible. If the clipboard is unavailable, the URL opens selected for manual copying. Escape and Done return keyboard focus to the copy button.

The view lives in the query string and is rewritten, without adding history entries, once the sky stops moving. [shared/link.ts](shared/link.ts) reads and writes it for the app, the Worker and the manifest alike. [ViewAddress](src/app/view-address.ts) decides when the address and the title are written, and whether the view is still at home.

```
?ra=266.4168&dec=-29.0078&fov=0.0275      Sagittarius A* at one Roman pixel per screen pixel
&bg=dss2                                   backdrop, when not the default
&layers=roman,webb                         the layers on, when not all three
&order=hubble,webb,roman                   the layer order, bottom to top, when not the default
&cmp=hubble,roman                          the two layers compared, left then right
&mode=fade                                 fade or blink, when not the divider
&split=40                                  the divider's place or the fade's amount, when not 50
```

`ra` and `dec` are ICRS degrees and `fov` is the angle across the shorter side of the window, so a link opened on a screen of another shape keeps its center and that width. Positions carry enough decimals to land within a fraction of a screen pixel at the deepest zoom. A center takes both `ra` and `dec`, and one given without `fov` opens 100° wide. An address with no center, a lone `fov` included, opens on a view fitted to show all six fields, and "Show full sky" returns to it. `layers` lists the layers that are on, Roman, Hubble, Webb, and is left out while all three are, so every link from before layers opens as it did. Every layer off is written `layers=none`. Unknown ids are ignored, and a value that names no known layer opens with all of them on, so a link from a later version never opens on an empty sky. A switch writes the address at once, as a backdrop change does.

`order` lists every layer bottom to top, and is left out in the default order, Roman, Hubble, Webb, so every link from before it opens as it did. It is a parameter of its own rather than an order given to `layers`, so it keeps the place of a layer that is off, and an old `layers` value never reads as an order. Layers it leaves out go under the ones it names, in the default order, and unknown ids and repeats are ignored, so any value reads as a whole order. A drop writes it at once. It is the plain view's, as `layers` is, and stays in the address while comparing.

`cmp`, `mode` and `split` carry a comparison ([shared/compare.ts](shared/compare.ts)) and are left out of a link that does not compare, so every link from before compare opens the plain view. `cmp` names two different layers from the catalog, left then right. Anything else in it, such as a layer the catalog does not have, is refused: the page opens the plain view and says why. `mode` is `fade` or `blink`, and is left out for the divider. An unknown mode reads as the divider. `split` is how much of the view the left side has, as a whole percent: where the divider sits across the screen's width, or how opaque the fade draws the left side. It is left out at 50, and in blink, which does not use it. It is a share of the width rather than a place on the sky, so on a screen of another shape the divider crosses a different star. Nothing in a link says whether blink was playing, so a link never opens playing. `layers` keeps working alongside: it holds the layers the plain view goes back to once the comparison ends.

The selected observation is the topmost image under the center, by the stacking rule in the link's layer order, that looks large: its radius spans 30% of the screen's short side. Failing that, it is the lowest image under the center that is more than a speck, with a radius of 8% of the short side. So picking Roman's Orion field selects it, even though Hubble's Orion mosaic is drawn over its middle, and the mosaic takes over once you zoom in on it. The app and the Worker read the address, layers included, through the same module and both ask [shared/footprint.ts](shared/footprint.ts), so the page title and the link preview cannot disagree. That share depends only on the field of view, so restoring the camera restores the selection on any screen. A wide view whose center happens to land on a speck, like the phone home view over Carina, is in no observation. The page title follows the view: "Fieldpost · Roman sky atlas" at home, "Orion Nebula · Fieldpost" inside an image, "A sky view · Fieldpost" in between. Titles repeat across telescopes, so inside a Hubble or Webb image the title names its telescope, "Orion Nebula · Hubble · Fieldpost", and so does the name spoken on arrival, "Orion Nebula, Hubble" ([telescopeAfterTitle](shared/brand.ts)), as its sky label does. A comparison chooses the observation among the two layers it compares and names both sides, left first: "Hubble and Roman, Orion Nebula · Fieldpost", or "Hubble and Roman compared · Fieldpost" outside every observation and at home.

Link previews get the same titles. Crawlers run no script, so the Worker rewrites `index.html` for each shared address with the view's title, its coordinates and field of view, and absolute URLs for `og:url` and the share card ([worker/meta.ts](worker/meta.ts)). Every preview uses one card, [public/brand/share-carina.jpg](public/brand/share-carina.jpg): Roman's wide view of the Carina Nebula complex with the lockup. The app does not render per-view images. The Worker also points `<link rel="canonical">` at the site root for every view, since the camera writes a new query string as it moves.

### Installable app

Fieldpost is a progressive web app, built by [vite-plugin-pwa](https://vite-pwa-org.netlify.app/) in [vite.config.ts](vite.config.ts). Browsers offer to install it, and the installed app opens offline.

- The service worker precaches the app shell: the page, the bundle and the icons. Every view is a query string on `/`, so any shared link opens from the cached page. The page is precached as `/`, the address the Worker serves, because static assets redirect `/index.html` there.
- Observation tiles and HiPS backdrop tiles are cached as they are viewed, cache first, up to 1,500 and 800 entries and a month old. A place you have looked at stays visible offline.
- A new deploy installs in the background and waits. [UpdatePrompt](src/app/UpdatePrompt.tsx) offers a reload, and an open window checks for a new version every hour. The view is in the address, so reloading keeps it.
- The manifest has one app shortcut per Roman observation, built from the catalog in [shared/web-app-manifest.ts](shared/web-app-manifest.ts). Its `launch_handler` reuses a running window, so a shortcut does not open a second WebGL context.
- The install icons in `public/` are cut from the favicon by `bun run icons` ([pwa-assets.config.ts](pwa-assets.config.ts)). They are committed, so builds never need sharp.

The service worker is not registered under `bun run dev`. Use `bun run preview` to try it.

### The Worker

[worker/index.ts](worker/index.ts) serves `/tiles/<image>/<level>/<col>_<row>.<ext>` and `/`, the address of every shared view, where it adds link-preview tags. Other static assets never invoke it. For a tile it checks the edge cache, then R2, then NASA's copy if `UPSTREAM_FALLBACK` is on. With `MIRROR_ON_READ` it also writes fetched tiles to R2. It validates every address against the catalog first, so the route cannot be used as an open proxy.

NASA's tile host sends no CORS headers, so a browser cannot use its tiles as WebGL textures directly. That is why tiles go through our own origin.

## Data

| Image | Pixels | NASA tiles (256 px) | NASA size |
| --- | --- | ---: | ---: |
| Milky Way core | 97,501 x 107,819 | 214,686 | 9,535 MB |
| Orion Nebula | 55,320 x 57,844 | 65,601 | 906 MB |
| Large Magellanic Cloud | 52,205 x 31,171 | 33,258 | 1,257 MB |
| Carina Nebula complex | 45,680 x 28,406 | 26,616 | 579 MB |
| Fornax A | 30,237 x 19,976 | 12,616 | 1,290 MB (PNG) |
| Abell 3128 | 31,000 x 21,000 | 13,588 | 249 MB |
| Total | 17.9 gigapixels | 366,365 | 13.8 GB |

The imagery is public domain. NASA asks for the credit line, which the app shows per image.

### Getting it into R2

Everything under `data/` is git-ignored.

```sh
scripts/download-originals.sh            # lossless TIFF masters, 18 GB
bun scripts/mirror-dzi.ts                # the Milky Way core's tiles, 9.6 GB
bun scripts/repackage.ts fornax-a        # cut 512 px WebP tiles from a master
```

`repackage.ts` works for every image except the Milky Way core. NASA published that one's full-resolution pixels only as tiles (its TIFF is half scale), so it stays on the mirrored JPEGs.

Measured at the default quality 90:

| Image | Repackaged tiles | Repackaged size | NASA tiles | NASA size |
| --- | ---: | ---: | ---: | ---: |
| Orion Nebula | 16,551 | 567 MB | 65,601 | 906 MB |
| Large Magellanic Cloud | 8,362 | 862 MB | 33,258 | 1,257 MB |
| Carina Nebula complex | 6,739 | 391 MB | 26,616 | 579 MB |
| Fornax A | 3,207 | 166 MB | 12,616 | 1,290 MB |
| Abell 3128 | 3,454 | 154 MB | 13,588 | 249 MB |
| These five | 38,313 | 2.1 GB | 151,679 | 4.3 GB |

With the Milky Way core's 214,686 mirrored tiles (9.5 GB) the bucket holds about 253,000 objects and 11.7 GB. On Fornax A the same full-resolution view drops from 66 requests to 25.

The cutter uses sharp, which hangs under bun 1.4, so `repackage.ts` starts it with Node. Node has to be on `PATH`.

In development, a tile the catalog knows is served from disk when it is found under `data/tiles` or `data/dzi`, so you can look at a repackaged pyramid before uploading it:

```sh
bun scripts/repackage.ts fornax-a --activate
bun run dev
```

`--activate` records the new layout in [shared/repackaged.json](shared/repackaged.json). An image listed there is served only from the bucket, because NASA's tiles use a different grid and cannot stand in. Commit that change only after the tiles are uploaded.

Wrangler uploads one object at a time, so use rclone for the bulk copy, with an R2 remote configured as `r2`:

```sh
bunx wrangler r2 bucket create fieldpost-tiles
rclone copy data/dzi/galactic-center r2:fieldpost-tiles/galactic-center --transfers 64
rclone copy data/tiles/fornax-a      r2:fieldpost-tiles/fornax-a --transfers 64 --exclude pyramid.json
```

Once every pyramid is in the bucket, set `UPSTREAM_FALLBACK` and `MIRROR_ON_READ` to `off` in [wrangler.jsonc](wrangler.jsonc). That is the current state: the bucket holds all six Roman pyramids and the sixteen Hubble and Webb ones, about 257,600 objects, and all five repackaged Roman images are active. To confirm the bucket against `data/` after a change, run `rclone check data/tiles r2:fieldpost-tiles --one-way --size-only --exclude pyramid.json`, and the same for `data/dzi`.

### Hubble and Webb images

Sixteen Hubble and Webb images come from ESA's archives at [esahubble.org](https://esahubble.org/images/) and [esawebb.org](https://esawebb.org/images/). They are licensed CC BY 4.0, and the app shows each one's credit line exactly as ESA publishes it. [shared/esa-observations.json](shared/esa-observations.json) holds one record per image: its words, instrument, bands, release date, pixel size, sky position, pyramid, credit and link.

```sh
bun scripts/esa-images.ts                  # fetch, place and cut all 16 (1.8 GB of masters)
bun scripts/esa-images.ts webb-weic2205a   # or just one
bun scripts/esa-offsets.ts                 # measure each against the Roman mosaic under it
```

`esa-images.ts` downloads each image's entry in ESA's JSON feed and its full-size TIFF into `data/originals/esa/`, resumably, and checks the TIFF against the length and SHA-256 ESA lists ([checkedMaster](scripts/esa-master.ts)). A TIFF that fails either check, or runs longer than listed, is deleted and fetched again from the start once before the image is dropped, so a damaged download never sticks. It reads the AVM tags from the TIFF's own XMP packet, requires the feed to agree, writes the record, and cuts the pyramid into `data/tiles/<id>/` with the same cutter as `repackage.ts`. An existing pyramid is kept unless you pass `--recut`. Four masters are 16-bit and all carry Adobe RGB, L\*-RGB or sRGB profiles. The cutter converts each to 8-bit sRGB through its profile, and the tiles match a ColorSync conversion of the same pixels to within about one level. The titles and blurbs live in the script. Everything else in a record comes from ESA.

Upload a new pyramid under its own prefix, and never over an existing one:

```sh
for id in $(bun -e "for (const r of require('./shared/esa-observations.json')) console.log(r.id)"); do
  rclone copy  data/tiles/$id r2:fieldpost-tiles/$id --transfers 64 --exclude pyramid.json --immutable
  rclone check data/tiles/$id r2:fieldpost-tiles/$id --one-way --size-only --exclude pyramid.json
done
```

Measured at quality 90, with the shift `esa-offsets.ts` measured between each image's stars and Roman's:

| Image | Archive id | Pixels | Tiles | Size | Shift against Roman |
| --- | --- | --- | ---: | ---: | ---: |
| Galactic center mosaic (Hubble) | opo0902b | 11,700 x 4,500 | 294 | 20.7 MB | 0.4" |
| Galactic center (Hubble) | heic1606a | 5,174 x 4,469 | 143 | 12.0 MB | 0.4" |
| Orion Nebula (Hubble) | heic0601a | 18,000 x 18,000 | 1,740 | 26.6 MB | 0.6" |
| Center of the Orion Nebula (Hubble) | opo9545a1 | 4,999 x 5,999 | 164 | 0.9 MB | 0.3" |
| NGC 3324 (Hubble) | opo0834a | 7,757 x 3,041 | 131 | 5.1 MB | 0.3" |
| Supernova remnant N132D (Hubble) | heic0910j | 3,650 x 3,105 | 77 | 6.7 MB | 2.7" |
| Star cluster NGC 1898 (Hubble) | potw1840a | 2,913 x 2,865 | 50 | 4.9 MB | 0.1" |
| Supernova remnant 0519-69.0 (Hubble) | potw1317a | 3,995 x 1,940 | 43 | 4.9 MB | 3.3" |
| NGC 1316 dust lanes (Hubble) | opo0511a | 3,228 x 3,280 | 70 | 4.2 MB | 0.4" |
| NGC 1317 (Hubble) | potw2148a | 3,821 x 3,896 | 85 | 5.9 MB | 0.4" |
| Sagittarius C (Webb) | weic2328a | 5,733 x 2,169 | 87 | 5.9 MB | 0.1" |
| Sagittarius B2 (Webb) | weic2520a | 11,256 x 4,877 | 302 | 25.4 MB | 0.3" |
| IRS 3 field at Sagittarius A\* (Webb) | weic2617a | 4,756 x 3,454 | 99 | 5.2 MB | 0.1" |
| Orion Bar (Webb) | weic2315b | 4,049 x 4,500 | 101 | 2.8 MB | 0.9" |
| OMC-2 young stars (Webb) | potm2605a | 12,846 x 7,556 | 533 | 21.7 MB | 0.0" |
| Cosmic Cliffs (Webb) | weic2205a | 14,575 x 8,441 | 685 | 13.5 MB | 0.1" |
| These sixteen | | 0.83 gigapixels | 4,604 | 166 MB | |

#### Positions

Fieldpost places these images with ESA's published coordinates, as the AVM tags give them, and does not re-fit them to a star catalog. Small offsets are accepted. What to expect:

- Hubble's pointing before late 2005 can be off by up to about 1 arcsecond, about 9 Roman pixels.
- ESA's own record for the 2006 Orion mosaic (heic0601a) warns of a difference of about 5 arcseconds, about 45 Roman pixels. Against Roman it measures 0.6 arcseconds.
- Measured against Roman, the sixteen land 0.02 to 3.3 arcseconds from where Roman puts the same stars, with no rotation above 0.26 degrees and no scale error above 0.42%. The two largest shifts, 2.7 and 3.3 arcseconds, are both in the Large Magellanic Cloud. These shifts are measured against Roman's own published astrometry, which was not checked here.

One published value is corrected. ESA's tags for NGC 1316 (opo0511a) give a positive x scale, which mirrors the image, while its page says "North is 98.6° right of vertical", which holds only with the usual negative one. As published, no stars match Roman's Fornax A. With the sign turned, 233 do, 0.44 arcseconds off. The fix sits in `SPATIAL_FIXES` in `esa-images.ts` and stops applying if ESA corrects the tag.

If the offsets ever need to go, in order of cost:

1. Measure each image's shift against the Roman mosaic under it, as `esa-offsets.ts` already does, and correct the position only. Save the measured offset in the record.
2. Re-fit fully. Detect stars with photutils, take Gaia stars moved to the image's date, and fit with tweakwcs: a similarity transform first, then an affine one if the residuals ask for it. Store the fit error, star count, catalog and date in the record.

## Deploy

```sh
bunx wrangler r2 bucket create fieldpost-tiles    # once
bun run deploy
```

Workers Builds deploys from GitHub: a merge to `main` runs `bun run build` and `npx wrangler deploy`, and every pull request gets a Preview from `npx wrangler preview`. That command requires the `previews` block in [wrangler.jsonc](wrangler.jsonc). Previews read the production bucket with both tile switches off, so they never write to it. Each Preview is served at `<preview>.fieldpost.jonjaques.com`, which gets the edge cache, and also on `workers.dev`. Cloudflare creates the wildcard DNS record and certificate. Previews set `SEARCH_INDEXING` off, which adds `X-Robots-Tag: noindex`, because their canonical link names their own origin. The build image picks its Bun version from `packageManager` in [package.json](package.json).

Things to know before real traffic:

- The Worker is served at `fieldpost.jonjaques.com`, a Custom Domain declared in [wrangler.jsonc](wrangler.jsonc). The first deploy creates its DNS record and certificate. The production `workers.dev` address is off because the Cache API does nothing there, so every tile request would read R2. A Preview's `workers.dev` URL has the same problem, which is fine at review traffic.
- Vite puts a content hash in every file name under `/assets/`, so [public/_headers](public/_headers) marks them immutable for a year. Everything else keeps the platform default, `max-age=0, must-revalidate`, so a deploy shows up on the next load.
- Every tile request invokes the Worker even on a cache hit. If request volume matters, give the bucket its own custom domain with CORS enabled and pass that as the tile base URL to `SkyEngine`. Cached tiles then never touch the Worker.

### Search and analytics

[public/robots.txt](public/robots.txt) keeps crawlers out of `/tiles/` and points at [public/sitemap.xml](public/sitemap.xml), which lists only the root. Both name `fieldpost.jonjaques.com`, as does the `WebSite` structured data in [index.html](index.html).

Google Tag Manager (container `GTM-5W94B29R`) loads from the top of `index.html`. The app sends no custom events. The camera rewrites the address with `history.replaceState` as it moves, so in the GA4 data stream's enhanced measurement settings, turn off "Page changes based on browser history events". Otherwise every pan counts as a page view.

## Brand

The identity comes from the Fieldpost brand kit. [docs/brand.md](docs/brand.md) holds its copy table and rules. The palette is mapped onto the shadcn tokens in [src/index.css](src/index.css): ink for the canvas and behind every label on the sky, panel for floating surfaces, paper for text, mist for metadata, and coral only for the active state, keyboard focus and the stamp. The UI uses the system sans and monospace, with tabular numerals in the readout. The lockups, stamp, favicons and share card are in [public/](public).

Two scripts rebuild the brand images. The wordmark script takes the `ttf/` folder of the [DejaVu 2.37 release](https://github.com/dejavu-fonts/dejavu-fonts/releases/tag/version_2_37). The share card runs under Node, because it uses sharp:

```sh
bun scripts/wordmark.mjs <dejavu ttf dir>    # re-set the hand-kerned wordmark in both lockups
node scripts/share-card.mjs                  # the Carina link-preview card, from data/tiles/carina
```

## Layout

```
shared/catalog.ts        every observation: layer, size, astrometry, tile layout, dates, credit, license
shared/esa-observations.json  the Hubble and Webb records, written by the imagery scripts
shared/layers.ts         the three layers, the layer order and its default, and the set a visitor has on
shared/footprint.ts      where each image sits, which is drawn over which, which one a view is in, and the views that frame them
shared/compare.ts        what a comparison is: its two layers, mode and split
shared/link.ts           reading and writing ra/dec/fov/bg/layers/order/cmp/mode/split in an address
shared/tile-address.ts   reading a tile's path back, for the Worker and the dev server
shared/brand.ts          approved copy, layer names and credits, and page titles, for the client and the Worker
shared/web-app-manifest.ts  app shortcuts for the web app manifest
src/sky/                 coordinates, TAN projection, HEALPix
src/viewer/              view model, motion (including reduced motion), controls, tile layers and lifetime, draw order, engine, render plan, blink's clock, renderer (no React)
src/app/                 React shell: canvas, panel, About, layer list and side pickers, toolbar, readout, address and title, the compare view and its rules
src/app/App.tsx          the two layouts and the space they leave for the sky
src/app/ImagePanel.tsx   observation groups, their sticky headings, the selected image's details and source links
src/app/Readout.tsx      coordinates, field angle, image scale and compact access to the credits
src/app/CompareView.tsx  the divider, handle and side labels
src/app/sky-labels.ts    where each sky label fits around the rings, controls and other names
src/app/Toolbar.tsx      backdrop, sharing, View settings, compare modes, zoom and Home
src/components/ui/       shared controls, including the labeled switch, popovers and tooltips
worker/index.ts          the tile route and the link-preview rewrite
worker/meta.ts           titles and descriptions for link previews
public/                  favicons, install icons, lockups, stamp, share card, robots.txt, sitemap
scripts/                 download, mirror and repackage the data; build the wordmark and share card
tests/                   bun tests: catalog, sky math, footprints, layers, stacking, links, motion, tile lifetime, tile addresses, comparing, blink
```

## Credits

Roman images: NASA, STScI, Caltech/IPAC. Hubble and Webb images: ESA/Hubble and ESA/Webb under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/), each with its own credit line in the app; Fieldpost re-cut them into tiles and placed them by ESA's published coordinates. Backdrops: 2MASS (UMass, IPAC/Caltech, NASA, NSF), DSS2 (STScI, Caltech, AAO, ROE; color composition by CDS), Gaia DR3 (ESA/Gaia/DPAC), all served as HiPS by the Centre de Données astronomiques de Strasbourg.

The wordmark is outlined from DejaVu Serif. Its license notice ships beside the lockups in [public/brand/notices.txt](public/brand/notices.txt).
