# Fieldpost

A sky atlas that shows the Roman Space Telescope's first images, and Hubble and Webb images of the same fields, at their true positions over an all-sky backdrop. These are the words the product, the code and the docs share for the sky, the view and the tiles.

## Language

### The sky

**Observation**:
One image in the catalog, from one telescope, with its astrometry, dates, credit and license.
_Avoid_: picture, photo

**Telescope**:
The instrument an observation comes from: Roman, Hubble or Webb. Each telescope has one layer.
_Avoid_: mission, source

**Layer**:
One telescope's observations, switched on or off together. Layers stack in the layer order, so where they overlap a switched-on layer covers the ones under it. A layer is never a single image.
_Avoid_: overlay, set

**First images**:
The collection of observations from Roman's first release: the Roman layer.
_Avoid_: gallery, set

**Footprint**:
The patch of sky an observation covers, at its true position and rotation.
_Avoid_: outline, bounds, extent

**Layer order**:
The order the layers stack in, bottom to top. It starts as Roman, then Hubble, then Webb, so a Hubble or Webb image covers Roman, and a visitor can drag the layers into another. The panel lists it top first. A link carries it when it is not the default.
_Avoid_: z-index, layer priority

**Move button**:
The button at the start of a layer's row in the panel, and the only part of the row that drags: it drags the layer to another place in the layer order, or moves it from the keyboard.
_Avoid_: handle, grip, drag handle

**Stacking**:
The order observations are drawn in where they overlap, bottom to top: by the layer order, then the larger footprint under the smaller. The selected observation follows it too.
_Avoid_: z-order, depth

**Nested**:
Two observations are nested when the smaller one's center lies inside the larger one's footprint. The smaller one's sky label waits for the larger one's to fade, so the two are never both clear, and neither pushes the other's name aside.
_Avoid_: child, contained, overlapping

**Backdrop**:
The all-sky survey drawn behind the observations.
_Avoid_: background, base map

**Master**:
The full-resolution original an observation's pyramid is cut from: NASA's TIFF for a Roman image, ESA's for a Hubble or Webb one.
_Avoid_: source image, original

**AVM**:
Astronomy Visualization Metadata, the tags a published image carries that place it on the sky: a reference position, a reference pixel, a scale and a rotation.
_Avoid_: WCS header, FITS header

**Offset**:
How far the stars in a Hubble or Webb image sit from the same stars in the Roman image under it, when each is placed by its own published coordinates.
_Avoid_: error, misalignment

### The view

**View**:
A framed camera state: a center on the sky and a field of view.
_Avoid_: camera, position, viewport

**Field of view**:
The angle across the shorter side of the window.
_Avoid_: zoom level

**Home view**:
The view fitted to show every observation in the Roman layer on the visitor's own screen. A view is at home until the visitor moves it, and again once a flight home lands.
_Avoid_: overview, default view, full sky

**Selected observation**:
The observation a view is in, among those in switched-on layers whose footprint holds the view's center: the topmost one that looks large on screen, or failing that the lowest one large enough to see. A smaller image drawn over a larger one takes over only once the visitor zooms in on it.
_Avoid_: current image, focused image

**Native scale**:
How many screen pixels one pixel of the selected observation covers in a view. At 1 the observation is shown at full resolution.

**Motion**:
Any change of view over time: a drag and its glide, a zoom, a nudge or a flight.
_Avoid_: animation, gesture

**Flight**:
A motion that carries the view to a chosen target without the visitor steering it.
_Avoid_: transition, jump

**Arrival**:
The moment a flight ends on its target.

### The layout

**Compact layout**:
How the page is arranged on a screen under 960px wide or under 640px tall, to keep the center clear for the image: a row of small controls along the top, a footer along the bottom with the field angle, Credits, zoom and Home, and the observations, View settings, readout and attribution opened on demand. Every phone gets it, and so does a short laptop window.
_Avoid_: mobile layout, phone layout

**Wide layout**:
How the page is arranged on any larger screen: the panel and the toolbar stay open in the top corners, with the readout and the attribution along the bottom.
_Avoid_: desktop layout

### Comparing

**Compare view**:
Two layers over the same sky, one on each side, under one camera, so panning and zooming move both. It shows them with the divider, as a fade or as a blink. The view without a comparison is the plain view.
_Avoid_: split view, before and after, comparison mode

**Side**:
The left or right half of a comparison, showing exactly one layer over the backdrop. A visitor picks each side's layer, and the two never match. Where its layer has no image, a side shows the backdrop.
_Avoid_: pane, half, panel

**Split**:
How much of the view the left side has, from 0 to 100: the divider's place as a share of the screen's width, or how opaque the fade draws the left side. A link carries it as a whole percent.
_Avoid_: position, ratio, opacity

**Divider**:
The line between the two sides, with the one handle that moves it.
_Avoid_: slider, wipe, curtain

**Fade**:
A comparison that draws the left side over the right at the split's opacity, across the whole view.
_Avoid_: blend, crossfade, onion skin

**Blink**:
A comparison that shows one side at a time across the whole view and cuts between them, at most three times a second.
_Avoid_: flicker, toggle, flip

**Handle**:
The round control that moves the divider, or the fade along its track, and the only part of the compare view that drags. In blink its place holds play and pause.
_Avoid_: thumb, grip, knob

**Side label**:
The tag beside or below the handle that names a side's layer and the date of its image under the view. A tap on it gives that side the whole view, or in blink shows that side.
_Avoid_: caption, badge, legend

**Cut**:
Blink's change from one side to the other, instant and never faded.
_Avoid_: flash, swap, transition

**Band**:
The stretch of the screen the handle and the side labels keep to: between the panel and the toolbar in the wide layout, or a row of their own above the footer in the compact layout.

### Links

**Link**:
An address that names a view, a backdrop, the layers on and any comparison, so that opening it shows the same sky on any screen. A link that names no view opens on the home view, one that names no layers opens with every layer on, and one that names no comparison opens the plain view.
_Avoid_: permalink, deep link, URL state

**Address**:
The link the page currently shows in the address bar. It names no coordinates while the view is at home.

**Shortcut**:
A link offered by the installed app that opens on one observation.

### Tiles

**Tile**:
One square piece of an observation or of the backdrop, fetched and drawn on its own.

**Pyramid**:
An observation cut into tiles at successive halvings of resolution.
_Avoid_: tile set, zoom stack

**Base tile**:
The single coarsest tile of a pyramid, which shows the whole observation.
_Avoid_: thumbnail tile, root tile

**Tile address**:
The one path that names a tile. It is the same wherever the tile is requested, stored or cached.
_Avoid_: tile URL, tile key

**Tile lifetime**:
Everything that happens to a tile after the view first needs it: request, decoding, upload, fade-in, retry after failure, and eviction.
_Avoid_: tile cache, tile loading

**Pass**:
One draw of the scene within a frame: the backdrop and the layers it names, over the whole canvas or some of its columns. The plain view draws one pass, a comparison one per side.
_Avoid_: render, layer pass

**Upload budget**:
The limit on how many tiles may be sent to the GPU in one frame.

**Tile budget**:
The limit on how many decoded tiles all the pyramids keep together, or twice what the frame draws when that is more. Past it the least recently used tile goes first, whichever pyramid holds it.
_Avoid_: tile cache, cache size

**Fade buffer**:
The offscreen image, the size of the canvas, that the fade draws its left side into before laying it over the right side at the split's opacity, so overlapping tiles within a side cannot add up.
_Avoid_: overlay

**Coverage mask**:
The map of which part of an observation's rectangle holds sky and which is blank padding.
_Avoid_: alpha mask, outline

**Sky status**:
Whether the sky has every tile the view needs, is still loading, or is failing.
_Avoid_: loading state
