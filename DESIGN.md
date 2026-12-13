---
name: Fieldpost
description: A sky atlas for the Nancy Grace Roman Space Telescope
colors:
  night-ink: "#121517"
  panel-slate: "#1c2124"
  letter-paper: "#f5f1e8"
  mist: "#b1babd"
  postmark-coral: "#ffa184"
  selected-graphite: "#303639"
  divider-pewter: "#485155"
  deep-space: "#000000"
  error-red: "oklch(0.704 0.191 22.216)"
typography:
  title:
    fontFamily: "system-ui, -apple-system, \"Segoe UI\", sans-serif"
    fontSize: "0.875rem"
    fontWeight: 600
    lineHeight: 1.43
  body:
    fontFamily: "system-ui, -apple-system, \"Segoe UI\", sans-serif"
    fontSize: "0.875rem"
    fontWeight: 400
    lineHeight: 1.43
  control-label:
    fontFamily: "system-ui, -apple-system, \"Segoe UI\", sans-serif"
    fontSize: "0.8rem"
    fontWeight: 500
    lineHeight: 1
  label:
    fontFamily: "system-ui, -apple-system, \"Segoe UI\", sans-serif"
    fontSize: "0.75rem"
    fontWeight: 400
    lineHeight: 1.333
  credit:
    fontFamily: "system-ui, -apple-system, \"Segoe UI\", sans-serif"
    fontSize: "0.6875rem"
    fontWeight: 400
    lineHeight: 1.375
  readout:
    fontFamily: "ui-monospace, \"SFMono-Regular\", Consolas, monospace"
    fontSize: "0.75rem"
    fontWeight: 400
    lineHeight: 1.5
    fontFeature: "\"tnum\" 1"
rounded:
  label: "4.8px"
  control: "6.4px"
  row: "8px"
  panel: "12px"
  pill: "9999px"
spacing:
  hairline: "2px"
  xs: "4px"
  sm: "6px"
  md: "8px"
  lg: "12px"
  xl: "16px"
components:
  panel:
    backgroundColor: "{colors.panel-slate}"
    textColor: "{colors.letter-paper}"
    rounded: "{rounded.panel}"
    padding: "12px"
  button-ghost-icon:
    backgroundColor: "transparent"
    textColor: "{colors.letter-paper}"
    rounded: "{rounded.row}"
    size: "36px"
  button-ghost-icon-hover:
    backgroundColor: "rgb(48 54 57 / 0.5)"
  backdrop-toggle:
    backgroundColor: "{colors.panel-slate}"
    textColor: "{colors.letter-paper}"
    typography: "{typography.control-label}"
    rounded: "{rounded.row}"
    height: "28px"
    padding: "0 10px"
  backdrop-toggle-pressed:
    backgroundColor: "{colors.postmark-coral}"
    textColor: "{colors.night-ink}"
  copy-link:
    backgroundColor: "{colors.panel-slate}"
    textColor: "{colors.letter-paper}"
    typography: "{typography.body}"
    rounded: "{rounded.row}"
    height: "36px"
    padding: "0 12px"
  panel-toggle:
    backgroundColor: "transparent"
    textColor: "{colors.mist}"
    typography: "{typography.label}"
    rounded: "{rounded.control}"
    height: "24px"
    padding: "0 0 0 4px"
  panel-toggle-hover:
    backgroundColor: "{colors.selected-graphite}"
  observation-row:
    backgroundColor: "transparent"
    textColor: "{colors.letter-paper}"
    typography: "{typography.title}"
    rounded: "{rounded.row}"
    padding: "6px 6px 6px 4px"
  observation-row-current:
    backgroundColor: "{colors.selected-graphite}"
  sky-label:
    backgroundColor: "{colors.night-ink}"
    textColor: "{colors.letter-paper}"
    typography: "{typography.label}"
    rounded: "{rounded.label}"
    padding: "2px 6px"
  readout:
    backgroundColor: "{colors.night-ink}"
    textColor: "{colors.letter-paper}"
    typography: "{typography.readout}"
    rounded: "{rounded.row}"
    padding: "8px 12px"
  filter-chip:
    backgroundColor: "{colors.selected-graphite}"
    textColor: "{colors.letter-paper}"
    rounded: "{rounded.pill}"
    height: "20px"
    padding: "2px 8px"
  tooltip:
    backgroundColor: "{colors.night-ink}"
    textColor: "{colors.letter-paper}"
    rounded: "{rounded.control}"
    padding: "6px 12px"
  status-plate:
    backgroundColor: "{colors.night-ink}"
    textColor: "{colors.letter-paper}"
    typography: "{typography.label}"
    rounded: "{rounded.control}"
    padding: "6px 12px"
  input:
    backgroundColor: "rgb(72 81 85 / 0.3)"
    textColor: "{colors.letter-paper}"
    rounded: "{rounded.row}"
    height: "32px"
    padding: "4px 10px"
---

# Design System: Fieldpost

## Overview

**Creative North Star: "The Postmarked Sky"**

The sky is the letter, and the interface is its envelope and postmark. Roman's imagery and the all-sky backdrop fill the whole window edge to edge. Everything Fieldpost adds sits around that view: a few dark, quiet surfaces in the corners, so the view can be read, framed and sent on. The stamp's small tilted window, like a Roman footprint on the sky, is the one emblem. Coral is the ink of the postmark. It appears only where something is active, focused or branded.

The system is dark-only and dense, and it stays out of the way. Panels float just above the sky, each with a single dark shadow that keeps them separate from bright stretches of the Milky Way. Controls are compact and exact, with system type and tabular numerals. Precision shows in true footprints, solid backing behind every label, and coordinates that gain digits as you zoom. Ornament plays no part. The imagery and its scientific color mappings are never tinted, overlaid with gradients, or framed by decoration.

**Key Characteristics:**
- The sky fills the full viewport. UI floats in the four corners and never letterboxes the view.
- One night palette with no light theme: ink, panel slate, letter paper and mist.
- Postmark Coral is reserved for the active state, keyboard focus and the stamp.
- Each label or readout over the sky has solid ink behind it.
- System sans for the interface, tabular monospace for coordinates.
- Flat surfaces, plus one dark drop shadow that separates them from the imagery.

## Colors

A cool, near-black night palette with warm paper text and a single warm coral postmark.

### Primary
- **Postmark Coral** (`postmark-coral`): The active state and nothing else. It marks the pressed backdrop toggle, the track of a switched-on layer switch, the 3 px leading rule on the current observation, the keyboard focus outline, and the brand stamp in the lockup. Text on coral is Night Ink.

### Neutral
- **Night Ink** (`night-ink`): The canvas edge, the `theme-color`, and the solid backing behind every element drawn over the sky: sky labels, the coordinate readout, the attribution, tooltips, the "Link copied" status and the sky status. Night Ink also forms the halo behind the focus ring, and the inset that keeps the ring apart from a coral fill.
- **Panel Slate** (`panel-slate`): Floating UI surfaces, namely the observation panel, the toolbar stack, the backdrop toggle group, the "Copy link to view" panel, the About popover and the manual-copy URL card.
- **Letter Paper** (`letter-paper`): Primary text and icons. It is a warm off-white, never pure white.
- **Mist** (`mist`): Metadata, including the collection line, image size and date, blurbs, credits, readout keys and popover descriptions.
- **Selected Graphite** (`selected-graphite`): The filled surface of the current observation row, filter chips, and hover fills (at 50% in ghost controls and list rows).
- **Divider Pewter** (`divider-pewter`): Every border and separator: panel edges, the outline of the backdrop toggles, the line above the observation list, and input strokes.
- **Deep Space** (`deep-space`): The `main` element's black behind the WebGL canvas. It shows only before the backdrop loads or beyond the sky's edge.

### Named Rules
**The Postmark Rule.** Coral marks only what is active, focused or branded. A coral hover, heading, link, icon or decorative accent breaks the rule. If coral appears somewhere that isn't the current selection, a pressed toggle, a switched-on layer switch, keyboard focus or the stamp, it is a mistake.

**The Hands-Off Imagery Rule.** UI color never touches the science. Don't tint, grade, vignette or overlay a gradient on Roman mosaics or backdrop surveys.

**The Error Exception.** `error-red` exists only for invalid form state inherited from the component library. The viewer has no error surfaces that use it today. Don't promote it into an accent.

## Typography

**Display Font:** none. The lockup is outlined artwork (DejaVu Serif), not live type.
**Body Font:** system-ui (with -apple-system, "Segoe UI", sans-serif)
**Label/Mono Font:** ui-monospace (with "SFMono-Regular", Consolas, monospace)

**Character:** Native system type keeps the interface feeling like part of the device and leaves personality to the wordmark and the sky. Monospace with tabular numerals handles coordinates, filter IDs and URLs, so astronomical values line up and don't jitter while the view moves.

### Hierarchy
- **Title** (600, 14px, 1.43): Observation names in the list. The popover title uses weight 500.
- **Body** (400, 14px, 1.43): Popover body text and button labels (buttons are weight 500).
- **Control label** (500, 12.8px, 1): Backdrop toggle labels and other `sm` controls. It sits between Label and Body so a segmented control reads as a control, not as metadata.
- **Label** (400, 12px, 1.333; 1.625 for prose such as blurbs and About definitions): The collection line and the panel toggle, image size and date, blurbs, tooltips, status, About definitions, and compact toolbar labels. Sky labels use this size at weight 600, and the observation name in the panel toggle uses weight 500 in Letter Paper.
- **Credit** (400, 11px, 1.375): Per-image credit lines and the backdrop attribution. This is the floor size. Don't go smaller.
- **Readout** (400, 12px mono, tabular numerals): RA, Dec, Field and Zoom values and the shareable URL. Filter chips use this size at weight 500.

### Named Rules
**The Tabular Rule.** Every number that changes as the sky moves is set in monospace with `tabular-nums`. A proportional coordinate is a bug.

**The No-Headline Rule.** The viewer has no display or headline type. The lockup is the only large identity element, and it is artwork. Don't introduce big type over the sky.

## Layout

The sky fills the viewport. The overlay passes pointer input through to it outside the controls. All four corners clear the device's safe area.

At 960 by 640 or larger the gutter is 16px. The 312px observation panel at top left scrolls internally. The top right holds the horizontal backdrop picker, Copy link to view, Compare and the zoom and Home controls. Status sits over the readout at bottom left. The attribution at bottom right is at most 448px wide.

Below either dimension the gutter is 8px. Keep the center clear for the image.

- At top left the 104px Fieldpost lockup and chevron open the observations. Inside an image, its name and telescope take the lockup's place. A selection closes the list. Opening it again brings that row and its details into view.
- At top right the link icon, Compare and View settings share a row. Settings holds the backdrop picker and, during a comparison, the mode, Swap, both side pickers and the caption.
- At bottom left the field angle opens the coordinate readout. Credits opens the current image and survey attribution. Zoom and Home sit together at bottom right.
- Status appears below the header, so a tile arriving leaves the handle in place. The compact edge controls are 32px tall. Keep targets separate and use the extra room inside panels for larger touch targets.

Internal rhythm is tight and built on 2, 4, 6, 8 and 12px steps. List rows are separated by 2px, the list is padded 6px, and the panel header is padded 10px vertically and 12px at the start. Panels and controls sit 8–12px apart.

**The Corners Rule.** UI sits in the four corners and leaves the center of the sky clear. A new persistent control joins an existing corner stack. It never adds a fifth floating island in the middle of the view.

## Elevation & Depth

Surfaces are flat and tonal. Night Ink is the deepest, Panel Slate is one step up, and Selected Graphite marks fills. Every floating element (panels, the toolbar stack, the toggle group, the readout, popovers) also carries one dark drop shadow. It separates the element from imagery that can be brighter than the panel, so its job is structural. Hover and focus never raise elevation.

### Shadow Vocabulary
- **Sky lift** (`box-shadow: 0 10px 15px -3px rgb(0 0 0 / 0.4), 0 4px 6px -4px rgb(0 0 0 / 0.4)`): Every floating panel and control group, including popovers.
- **Tip lift** (`box-shadow: 0 4px 6px -1px rgb(0 0 0 / 0.4), 0 2px 4px -2px rgb(0 0 0 / 0.4)`): Tooltips, the zoom explanation, and the status plates ("Link copied" and the sky status).
- **Ring keyline** (`box-shadow: 0 0 0 1px rgb(0 0 0 / 0.45)`): The thin dark keyline outside each sky-label ring, so the 70% paper circle reads against stars.

### Named Rules
**The One Shadow Rule.** A floating panel or control group gets Sky lift and nothing more. Tooltips and the status get Tip lift instead, sky-label rings get only the Ring keyline, and the attribution and sky-label name tags rely on their solid Night Ink backing with no shadow. No colored glows, inner shadows, stacked elevations or glassy blur.

## Shapes

The corners are gently rounded, and radius grows with surface size: labels 4.8px, small controls, thumbnails, the panel toggle, tooltips and status plates 6.4px, buttons, rows, toggles, the link panel and the readout 8px, panels and popovers 12px. Filter chips are full pills. Observation footprints are drawn true to the sky. Sky-label rings are perfect circles whose diameter is 1.5 times the field's on-screen radius, so they sit inside the field, never smaller than 18px across. All borders are 1px Divider Pewter, apart from the current row's 3px coral leading rule.

## Components

### Buttons
Compact, quiet and exact. Nearly every button in the viewer is a ghost icon button.
- **Shape:** gently rounded (8px; 6.4px at the `icon-sm` size).
- **Ghost icon (primary pattern):** transparent with a Letter Paper icon. The wide toolbar uses 36px buttons. Compact tools use 32px buttons, and About has a 44px touch target.
- **Hover / Focus:** hover fills with Selected Graphite at 50%. Keyboard focus is a 2px coral outline at a 2px offset, with a 5px Night Ink halo (`focus-ring`). Pressing nudges the button down 1px. Focus never shifts layout, and it appears at once: transitions cover only the fill, the text color and the press nudge, never the outline or halo.
- **Filled coral (`default`):** exists in the library. Reserve it for a single active or committed action, per the Postmark Rule.

### Copy link panel
"Copy link to view" is its own Panel Slate panel under the backdrop picker and the same width, so it reads as a peer of the picker rather than a fourth zoom button. It has a 1px Divider Pewter border, 8px radius and Sky lift, with a link icon and the label at 14px weight 500, 36px tall (44px on coarse pointers). Its hover is an opaque mix of Panel Slate and Selected Graphite, because the sky sits right behind it. The compact toolbar shows the link icon alone with the same accessible name. After a copy the icon becomes a check for 2 seconds. When the clipboard refuses, the URL card opens below it.

The check crossfades with the link icon, changing instantly under reduced motion. The URL and Done each have a 44px touch target. Escape and Done both return focus to Copy link to view.

### Backdrop toggle
A segmented control of outlined toggles (Divider Pewter) on Panel Slate, joined edge to edge. The pressed backdrop fills with Postmark Coral and Night Ink text. Labels use Control label (12.8px, weight 500). The control is 28px tall, or 44px on coarse pointers. A tooltip names each survey. On wide screens it opens to the left of the whole picker, because below a toggle it would cover the link panel and beside one it would cover the next toggle. In View settings the tooltip can flip to fit the available space. Keyboard focus on the pressed toggle adds a 2px Night Ink inset inside the coral fill, so the coral ring is separated from the fill by a 4px ink band.

### Chips
- **Style:** filter IDs as monospace pills, Selected Graphite with Letter Paper text, 20px tall.
- **State:** static, with no transitions.

### Cards / Containers
- **Corner Style:** 12px.
- **Background:** Panel Slate with a 1px Divider Pewter border.
- **Shadow Strategy:** Sky lift (see Elevation & Depth).
- **Internal Padding:** 12px in popovers and the URL card. The panel header uses 10px vertically and 12px at the start.

### Inputs / Fields
- **Style:** 32px tall, 1px Divider Pewter stroke, Divider Pewter fill at 30%, 8px radius. The shareable URL is set in 12px monospace and selected on focus.
- **Focus:** the shared coral focus ring.

### Panel toggle
In the wide layout the row under the lockup is the list's one toggle, a single tab stop with `aria-expanded`. It reads "{Observation} · Roman · First images", with the observation name in Letter Paper at weight 500 and the collection in Mist. A Hubble or Webb observation reads "{Observation} · Hubble" or "· Webb" instead, since it is not one of Roman's first images. With no observation in view it reads "Roman · First images". The chevron sits at the row's end in a 28px column, under the About button, and turns over when the list opens. The row is at least 24px tall (28px plus `TOUCH_TARGET` on coarse pointers), with a 6.4px radius and the Selected Graphite 50% hover. The collection or telescope takes a second line when needed, so a collapsed panel still says whose image is in view. The view is in an observation only when the center falls in it and its radius spans at least 8% of the short side, the size at which its sky label starts to fade. An image drawn over another one under the center needs 30% before it takes over, so the observation a visitor picks stays the one named. Below that the image is a speck: the sky label names it and the panel toggle does not.

### Layer list
The panel's body opens with the layers: "Layers" at 12px weight 600, and under it in 12px Mist "The top layer draws over the ones below it. Drag to reorder." The rows list the layers top first, the way an image editor lists them, so the row on top is the layer drawn over the others. Each row starts with a 28px move button with a six-dot icon in Mist. The switch fills the rest of the row, with the telescope's name at 14px weight 500 and its track at the row's end. On coarse pointers the move button is 44px square and the switch meets it edge to edge at the same height.

Only the move button drags, so a tap on the name or the switch never starts one, and a finger elsewhere on the row still scrolls the panel. The move button turns Letter Paper on a Selected Graphite 50% hover and shows a grab cursor. A row being dragged floats over the page, so it takes Sky lift and a 1px Divider Pewter ring, keeps to the list's vertical axis, and its neighbors slide aside; the order changes once, on the drop, which redraws the sky and writes the address. From the keyboard, Space or Enter on the move button picks the row up, the up and down arrows move it, Space or Enter drops it and Escape puts it back. The move button is named "Move Hubble", and each step is spoken by the row's place from the top: "Picked up Hubble, second from the top", "Hubble is now on top", "Dropped Hubble, on top".

While comparing, each side draws one layer, so the list gives way to the side pickers (see the compare control) and its hint reads "Pick the telescope on each side." The switches wait, unchanged, for the plain view, and the list comes back in the order it had.

### Navigation: the observation list
The panel is the navigation. Observations are grouped by layer, Roman first, then Hubble, then Webb, whatever the layer order, so a row never moves under the visitor's finger; a layer with no observations has no group. Each group opens with a header: the telescope's name at 12px weight 600 in Mist. The header sticks to the top of the list while its rows scroll under it, so a long list still says whose observations are in view, and it wears the panel's own Panel Slate so rows pass cleanly beneath it. Keyboard focus leaves 6px below the sticky heading and above the viewport's bottom edge to keep the whole ring visible.

Each row pairs a 44px thumbnail (6.4px radius) with the observation name (Title) and the size and date (Label, Mist). Roman rows give the observation dates. Hubble and Webb rows give "Released {year}", so a release is never read as an exposure. Long names wrap at word boundaries. When the date needs a line of its own, the dot between it and the size drops away.
- **Hover:** Selected Graphite at 50%.
- **Not drawn:** a layer switched off, or on neither side while comparing, adds "· Hidden" to its sticky heading. Only the thumbnails dim to 60% opacity. Names, dates and focus rings stay at full contrast. Picking one switches the layer back on and flies there, or while comparing puts it on a side. Picking one that a larger image from a layer above would hide, such as Hubble's NGC 3324 under Webb's Cosmic Cliffs, moves its layer to the top of the list first, so the visitor sees what they picked.
- **Current:** a 3px Postmark Coral leading rule, a filled Selected Graphite background, and `aria-current="true"`. The current row expands below to show the blurb, the instrument in Mist before the monospace filter chips, the credit line verbatim, and an external source link with an up-right arrow ("Caption and downloads at NASA", "at ESA/Hubble" or "at ESA/Webb"). A Hubble or Webb observation also shows "Licensed under CC BY 4.0", with the license name underlined in Letter Paper as a link, and the note that Fieldpost re-cut its tiles from ESA's original and placed them by ESA's published coordinates. These lines are Credit size in Mist. On coarse pointers the license and source links are each at least 44px tall.

### Layer switch
The track is a 32 by 18px pill with a 14px thumb. Switched on, it has a Postmark Coral track and a Night Ink thumb at the end. Switched off, it has a Divider Pewter track and a Letter Paper thumb at the start. The thumb slides, except under reduced motion. The telescope name and track are inside one native button with `role="switch"`, so Space and Enter toggle it and screen readers read "Hubble, switch, on". The shared focus ring surrounds the whole button, clear of the coral track.

### Compare control and mode switch
"Compare" sits under "Copy link to view", the same width and built the same way, with a two-column icon. Pressed, while comparing, it fills Postmark Coral with Night Ink text, as the pressed backdrop does, and adds the 2px Night Ink inset under keyboard focus. While comparing, the mode switch and "Swap sides" follow under it. The mode switch is the backdrop picker's segmented control, named "Compare mode": Divider, Fade and Blink, or Divider and Fade on phones. Compact screens keep the switch horizontal in View settings and put Swap sides beside it. Phones use the shorter “Swap” label.

The side pickers sit in the wide panel or compact View settings. Each is a row: "Left" or "Right" at 12px weight 600, then the backdrop picker's segmented control with Roman, Hubble and Webb in catalog order, so each name stays in one place whatever the sides show. The side's layer is pressed, in Postmark Coral. Picking the layer the other side shows swaps the sides, so the two never match and neither is ever empty. In blink a new layer for the side showing is a cut, so it keeps to blink's three a second: the screen keeps the old layer until the cut is allowed, a third of a second at most. The groups are named "Left side" and "Right side". On coarse pointers the segments are 44px tall.

### Divider, handle and side labels (signature)
The divider is a 2px Letter Paper line down the whole view with the Ring keyline, drawn under the panel and the toolbar so they stay readable where it crosses them, and left out when one side has the whole view. Fade replaces it with a 2px Letter Paper track at 60% across the handle's row.

The handle is a Night Ink circle with a Letter Paper double chevron and a dark keyline. Only the handle drags the divider. Dragging the sky pans it. To assistive tech the handle is a slider that reads both shares aloud. It takes the arrows in 5% steps, and accepts Home and End.

On a wide screen the 44px handle sits 64% of the way down. Each side label starts 38px below its center, clear of the handle even with the 44px touch area. The three controls stay between the panel and toolbar.

In the compact layout a row above the footer holds a 32px handle with a 40px hit area. The two side labels give the date its own line. Under 520px wide they sit below the handle, leaving it the whole row to travel. On wider screens they sit at the ends of the row.

A label uses 12px weight 600 Letter Paper on solid Night Ink, with the date at weight 400 in Mist. A tap gives that side the whole view. Its tooltip says so.

In blink the handle's place holds a Play or Pause button of the same size and style, centered in the band, and the labels become toggles: the side showing fills Postmark Coral with Night Ink text, its date included. Cuts are instant, never faded.

### Sky label (signature)
A circle and a name tag on the sky for each field in a switched-on layer. The ring stays centered on the field. It is 1px Letter Paper at 70% with a dark keyline, and becomes fully opaque on hover. The name is 12px weight 600 on solid Night Ink with a 4.8px radius. On hover the tag fills with Selected Graphite.

Only the name takes clicks, so a drag that starts over a ring still moves the sky. Its hit area starts 6px below the ring when there is room. On coarse pointers the target is at least 32px tall below 960px wide, and 44px above. Below 360px wide, long names wrap. The full target stays on screen, clear of the rings, other targets and controls, with two exceptions that keep names from jumping during a zoom. Nested fields do not move each other's names, since one label fades in as the other fades out. And a ring holds other names off less and less as it grows and fades. A name pushed off its place takes the nearest open spot, and prefers one below its ring to one above and one to its right to one to its left. In a comparison on a wide screen the controls are the handle, the fade's track and each side label, and names keep the sky between them. In the compact layout names keep clear of the whole row. Where the tag has to move away, a 1px Letter Paper line at 70% joins it to its ring. If there is no room nearby, the ring stays and the name waits until there is room again.

Labels fade out as a field's on-screen radius grows from 8% to 16% of the shorter screen side. A field inside a larger switched-on field is labeled only as the larger one's label fades, so the home view names Roman's six and nothing inside them, and the Hubble and Webb names appear as you zoom into a field. In compact layouts and comparisons the markers clear when an observation is selected, so nested fields never obscure its image. On the wide sky their tags add the telescope in Mist at weight 400: "Orion Nebula · Hubble". The layer is a pointer shortcut only: the observation list offers the same fly-to, so the labels are hidden from assistive tech and kept out of the Tab order.

### Coordinate readout (signature)
A Night Ink plate in the bottom-left corner, 8px radius, with a 1px border and Sky lift. It is a two-column definition list in tabular monospace: RA, Dec, Field, and Zoom while the view is in an observation. Keys are Mist and values are Letter Paper. Precision grows below a 1° field. The value column is at least 14ch wide, the width of the finest coordinates, so the plate holds its size as digits come and go.

The Zoom key explains itself: a dotted underline in Mist marks it as a button, and on hover, tap, Enter or Space it opens "100% is one Roman pixel per screen pixel" above the whole plate, naming the selected observation's telescope, so the tip never covers the value. The tip wears the tooltip plate.

### Sky stage
The sky itself is focusable (`role="application"`, named "Sky view") and described by its keyboard instructions: arrow keys pan, plus and minus zoom. Because the stage fills the window, its focus ring is drawn inset over the canvas: a 2px coral outline inside a 5px Night Ink band. After a fly-to lands, the stage names the observation once in a polite status region that is never drawn.

With reduced motion, picking an observation or choosing "Show full sky" lands at once. Each arrow press pans one step and each zoom takes effect immediately. The sky stays under the pointer or fingers during a drag or pinch and stops on release.

### Tooltips and status
Night Ink, 6.4px radius, 12px text, Tip lift, no border. Tooltips appear after a 300ms delay. A tooltip opens away from its control's neighbors, because it stays open under the pointer and would take a click meant for a control it covers. In the wide layout that is to the left of the toolbar's column and below a floating side label. In the compact layout it is above the zoom row and above a side label, where the sky is, and below Compare. Status plates wear the same plate: the bordered plate belongs to the readout, the instrument, and status is the tip that sits on it.

- **Link copied:** "Link copied" over a short form of the link in 11px Mist monospace, so the sender can see which view went out. It sits beside the link control on wide screens or under the compact header. It stays up for 2 seconds.
- **Sky status:** with a Mist icon above the readout or below the compact header, "Loading the sky…" (the icon spins unless reduced motion is set), "Some tiles couldn't load. Retrying." and "You're offline. Retrying when you reconnect." It is debounced, so ordinary panning never shows it.
- **Notice:** a plate of its own above the sky status, in the same region, with a Mist info icon. A link whose comparison can't be shown says so here: "Fieldpost can't show the comparison this link asks for, so the view opens without comparing." It stays up 15 seconds, or until the visitor starts comparing.
- **Compare caption:** the caption appears in 12px Mist below the controls. It scrolls with them inside the panel or View settings.

**The Quiet Status Rule.** Three polite regions speak: "Link copied", sky trouble and notices, and the observation name on arrival, with its telescope after a comma for Hubble and Webb ("Orion Nebula, Hubble"), since titles repeat across telescopes. A fourth, dnd-kit's own, speaks a layer's place only while the visitor drags it, since a drag from the keyboard needs every step said and no other region speaks then. Loading is shown but never announced, because the sky has nothing to read and "Loading" after every flight would talk over the arrival. A new status joins one of these regions or the visible stack. It never adds another voice.

## Do's and Don'ts

### Do:
- **Do** put solid Night Ink behind any text drawn over the sky, including labels, readouts, attribution and status.
- **Do** keep coral to the current observation's 3px rule, the pressed backdrop, keyboard focus and the stamp.
- **Do** use the shared `focus-ring` (2px coral, 2px offset, 5px ink halo) on every interactive element, and let it appear at once. Transition the fill, never `all`.
- **Do** prefer 44px touch targets in panels. Allow 32px controls on the compact sky and keep their hit areas separate.
- **Do** set coordinates, filter IDs and URLs in tabular monospace.
- **Do** use the outlined lockup SVGs from `public/brand/`, at 120px wide with a quarter-stamp of clear space and a 104px minimum. Below that size, use the stamp alone at 20–24px.

### Don't:
- **Don't** add a light theme. The interface is dark-only by design (`color-scheme: dark`).
- **Don't** tint, grade, blur or overlay gradients on the Roman imagery or the backdrop surveys.
- **Don't** use coral for hover, links, headings, icons or decoration.
- **Don't** add colored glows, glassmorphism, or more than one shadow per surface.
- **Don't** place persistent UI in the middle of the sky. Join a corner stack.
- **Don't** use pure white text. Letter Paper is the lightest text color.
- **Don't** set type under 11px.
