# Fieldpost

A sky atlas that shows the Roman Space Telescope's first images at their true positions over an all-sky backdrop. These are the words the product, the code and the docs share for the sky, the view and the tiles.

## Language

### The sky

**Observation**:
One Roman image in the catalog, with its astrometry and credits.
_Avoid_: picture, photo

**First images**:
The collection of observations from Roman's first release.
_Avoid_: gallery, set

**Footprint**:
The patch of sky an observation covers, at its true position and rotation.
_Avoid_: outline, bounds, extent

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
The view fitted to show every observation on the visitor's own screen. A view is at home until the visitor moves it, and again once a flight home lands.
_Avoid_: overview, default view, full sky

**Selected observation**:
The observation a view is in: the view's center falls inside its footprint, and the footprint is large enough on screen to see.
_Avoid_: current image, focused image

**Native scale**:
How many screen pixels one Roman pixel covers in a view. At 1 the observation is shown at full resolution.

**Motion**:
Any change of view over time: a drag and its glide, a zoom, a nudge or a flight.
_Avoid_: animation, gesture

**Flight**:
A motion that carries the view to a chosen target without the visitor steering it.
_Avoid_: transition, jump

**Arrival**:
The moment a flight ends on its target.

### Links

**Link**:
An address that names a view and a backdrop, so that opening it shows the same sky on any screen. A link that names no view opens on the home view.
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

**Upload budget**:
The limit on how many tiles may be sent to the GPU in one frame.

**Coverage mask**:
The map of which part of an observation's rectangle holds sky and which is blank padding.
_Avoid_: alpha mask, outline

**Sky status**:
Whether the sky has every tile the view needs, is still loading, or is failing.
_Avoid_: loading state
