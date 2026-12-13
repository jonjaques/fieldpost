<!--
From the Fieldpost brand kit (README.md), kept as the reference for copy and
rules. Where its files landed in this repo:

  assets/favicon.svg, favicon.ico     public/
  assets/lockup-*.svg, mark.svg       public/brand/
  assets/share-default.png            public/brand/
  notices.txt                         public/brand/
  styles/fieldpost.css                tokens mapped onto shadcn in src/index.css

The PDF guide and the observation-card specimen were not copied in.

Changed since the kit: the lockups' wordmark is re-kerned by hand
(scripts/wordmark.mjs), and link previews use public/brand/share-carina.jpg,
built by scripts/share-card.mjs, instead of share-default.png. That card is
the one surface where a gradient sits over the imagery, behind the lockup.
-->

# Fieldpost

**A sky atlas for the Nancy Grace Roman Space Telescope**

Fieldpost lets people find a Roman observation on the full sky, zoom into a detail, and share the view they framed. The name pairs an observing field with the act of sending it to someone. The stamp has a small tilted window, like the boundary of a Roman image against the background sky.

## Brand copy

| Placement | Use this |
|---|---|
| Product name | Fieldpost |
| Descriptor, verbatim | A sky atlas for the Nancy Grace Roman Space Telescope |
| Optional line for promotional surfaces | Send a piece of the sky. |
| About or search description | Explore images from the Nancy Grace Roman Space Telescope in the context of the full sky. Zoom in and share a link to the exact view. |
| Default browser and social title | Fieldpost · Roman sky atlas |
| Observation title, Roman | {Observation name} · Fieldpost |
| Observation title, Hubble or Webb | {Observation name} · {Telescope} · Fieldpost |
| Untargeted shared view title | A sky view · Fieldpost |
| Compare title, inside an observation | {Left telescope} and {Right telescope}, {Observation name} · Fieldpost |
| Compare title, anywhere else | {Left telescope} and {Right telescope} compared · Fieldpost |
| Compare control, and its tooltip | Compare · Compare two telescopes’ images of this view |
| Compare mode switch, and its name for assistive tech | Divider · Fade · Blink (phones: Divider · Fade), named Compare mode |
| Swap control | Swap sides (phones show Swap next to the icon) |
| Blink control | Play blink · Pause blink |
| Divider or fade, as assistive tech reads it | {Left telescope} {share} percent, {Right telescope} {share} percent |
| Side label | {Telescope} · {date of its image under the view, as its observation row gives it} |
| Side label, with no image of its layer under the view | {Telescope} · No image here |
| Side label hint, divider and fade | Show this side across the whole view |
| Compare caption | Each telescope draws diffraction spikes, star sizes and saturation its own way, by design. Hubble and Webb images sit where ESA’s published coordinates put them, so a small offset at the divider is possible. |
| A link whose comparison can’t be shown | Fieldpost can’t show the comparison this link asks for, so the view opens without comparing. |
| Link control | Copy link to view |
| Compact panel, settings and readout | Observations · View settings · Coordinates · Credits |
| Success announcement | Link copied |
| Arrival in an observation, for assistive tech | {Observation name} (Roman) · {Observation name}, {Telescope} (Hubble or Webb) |
| Clipboard failure with selectable URL | Copy this URL to share your view. |
| Home control, when it resets the camera to the overview | Show full sky |
| Panel group header and layer switch label | Roman · Hubble · Webb |
| Panel group header for a layer switched off or on neither side | {Telescope} · Hidden |
| Layer list heading | Layers |
| Layer list hint, plain view | The top layer draws over the ones below it. Drag to reorder. |
| Layer move button, its name for assistive tech | Move {Telescope} |
| Layer drag instructions, for assistive tech | Press space or enter to pick up the layer, the up and down arrows to move it, and space or enter again to drop it, or escape to put it back. |
| Layer drag announcements, by place from the top (on top, second from the top, at the bottom) | Picked up {Telescope}, {place}. · {Telescope} is now {place}. · Dropped {Telescope}, {place}. · {Telescope} put back, {place}. |
| Layer list hint while comparing | Pick the telescope on each side. |
| Side pickers, and their names for assistive tech | Left · Right, named Left side · Right side |
| Panel toggle, with a Hubble or Webb observation in view | {Observation name} · {Telescope} |
| Observation row date, Roman | {Observation dates} |
| Observation row date, Hubble or Webb | Released {year} |
| Source link, Roman | Caption and downloads at NASA |
| Source link, Hubble | Caption and downloads at ESA/Hubble |
| Source link, Webb | Caption and downloads at ESA/Webb |
| License line, Hubble or Webb | Licensed under {license, linked} |
| Note on Fieldpost's changes, Hubble or Webb | Fieldpost re-cut these tiles from ESA’s full-size original and placed them by ESA’s published coordinates. |
| Sky label, Hubble or Webb | {Observation name} · {Telescope} |
| Attribution | Roman images: NASA, STScI, Caltech/IPAC. Hubble images: ESA/Hubble (CC BY 4.0). Webb images: ESA/Webb (CC BY 4.0). Backdrop {survey credit}, served by CDS. (Only the layers drawn: those switched on, or both sides while comparing.) |
| About, images, once the catalog holds Hubble or Webb images | Roman’s first images, released {release date}, with Hubble and Webb images of the same fields. Each sits at its true position and rotation on the sky. |
| About, sources, once the catalog holds Hubble or Webb images | Hubble and Webb images by ESA/Hubble and ESA/Webb under CC BY 4.0. Fieldpost cut them into tiles from ESA’s full-size originals and placed them by ESA’s published coordinates. |
| Independence | Fieldpost is an independent project, not affiliated with NASA, STScI or ESA. |
| Zoom explanation | 100% is one {Telescope} pixel per screen pixel |

Use the full telescope name on first mention in descriptive prose and “Roman” afterward. Use sentence case for actions. Use “first images” as the collection label when that describes the release. Pull dates, filter IDs, object names and credits from the observation record. Keep release dates distinct from exposure dates. Hubble and Webb images from ESA show their credit line verbatim, a link to their license and to their ESA page, and a note of what Fieldpost changed. Nothing may suggest that ESA endorses Fieldpost.

## Assets

- **Fieldpost-Brand-Guide.pdf** shows the identity, palette, viewer header and object-specific link preview.
- **assets/lockup-dark.svg** has a coral stamp and paper lettering for dark surfaces. **assets/lockup-light.svg** uses ink on a light surface. Both include outlined lettering and have no font dependency.
- **assets/mark.svg** is the standalone stamp. Inline this SVG to inherit CSS `color`. In an `img` element it uses the browser's default current color.
- **assets/favicon.svg** and **assets/favicon.ico** are the dark-backed browser icons. The ICO contains 16, 32 and 48 px sizes.
- **assets/share-default.png** is the 1200 × 630 fallback card for the app or a view with no available thumbnail.
- **examples/observation-card.html** is a local, editable 1200 × 630 observation-card specimen. Open it in a browser. Its companion image is an example crop from the supplied viewer screenshot.
- **styles/fieldpost.css** contains the tokens and state styles. Scope the root tokens to the viewer if it is embedded.
- **notices.txt** includes the font notice for the outlined wordmark.

## Apply it to the existing viewer

1. **Header.** Replace “Roman Sky” in the upper-left panel with the dark lockup at 120 px wide. Allow one quarter of the stamp height as clear space on each side. Minimum lockup width is 104 px. At smaller sizes, show only the stamp at 20–24 px. Place the current collection name underneath. Use the exact descriptor in About and on the brand-level share card.
2. **Observation list.** Keep the thumbnail, object name, image size and observation date together. Select the row with a 3 px coral leading rule and a filled background. For a list of navigation buttons, set `aria-current="true"` on the current observation. Use the relevant native selected state if the existing component is a listbox.
3. **Map and controls.** Keep the footprint at its true sky position and rotation. Leave imagery and scientific color mappings alone. Put text labels on solid ink. Use system sans for UI and tabular system monospace for the coordinate readout. Reserve coral for the active state, keyboard focus and the brand mark. Keep the backdrop, zoom, Home and link controls reachable.
4. **Small screens.** Keep the collection collapsible and the share control reachable when collapsed. Keep the sky visible with separate 32 px controls around the edges and 44 px touch targets in panels where space permits. The field angle opens the full coordinates. Keep the observation and backdrop attribution reachable at every size.
5. **Images and attribution.** Use the existing source credit strings and source links for each observation and sky survey. The stamp and wordmark identify Fieldpost. Agency and survey names identify the data sources. Carry source-specific credits onto any separately distributed image export.

## Share behavior

Use the existing URL format and retain compatibility with previously shared links. Serialize the center and field of view at sufficient precision for the deepest supported zoom. Include the active backdrop, selected observation, and any user-adjustable orientation or layers that affect the result. Restore selection without letting an automatic “fit object” action override the shared camera. A view between named targets can use the untargeted title above.

After clipboard success, announce “Link copied” with a polite status region. If clipboard access fails, show a selectable URL. When someone opens a link, show the shared frame immediately or after its tiles load. On a different aspect ratio, preserve the shared center and the viewer’s documented field-of-view axis.

Use the fallback card immediately. If the app already renders per-view previews, use the specimen as a layout reference. Draw the actual shared viewport, object name, center coordinates and field of view from the same restored state. If the camera lies outside the selected object, use the generic view title or identify the selection separately. Generate link metadata where social crawlers can read it. If camera state lives only in a URL fragment, use the fallback for unfurls unless a server-visible share ID is already available. Keep the camera-state link itself intact.

## Acceptance checks

- The compact header shows Fieldpost at home and the observation name and telescope in a close-up. About and the default share card use the approved descriptor verbatim.
- At 16 px the favicon reads as a single stamp with a tilted opening. At 120 px the header lettering stays legible.
- Against a bright sky region, labels retain a solid backing. The selected row has a visible edge. Keyboard focus remains visible on each control.
- Copy an off-center deep view, reopen it in a fresh session, and compare the center, field of view, layer and selection. Repeat for an all-sky view with no selected object and an older URL.
- The viewer retains its image credits in both wide and deep views. A social scraper can read the title and fetch the absolute image URL.
