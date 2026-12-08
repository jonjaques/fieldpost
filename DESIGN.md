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
  label:
    fontFamily: "system-ui, -apple-system, \"Segoe UI\", sans-serif"
    fontSize: "0.75rem"
    fontWeight: 400
    lineHeight: 1.625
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
    backgroundColor: "{colors.selected-graphite}"
  backdrop-toggle:
    backgroundColor: "{colors.panel-slate}"
    textColor: "{colors.letter-paper}"
    rounded: "{rounded.row}"
    height: "28px"
    padding: "0 10px"
  backdrop-toggle-pressed:
    backgroundColor: "{colors.postmark-coral}"
    textColor: "{colors.night-ink}"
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
  input:
    backgroundColor: "transparent"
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
- **Postmark Coral** (`postmark-coral`): The active state and nothing else. It marks the pressed backdrop toggle, the 3 px leading rule on the current observation, the keyboard focus outline, and the brand stamp in the lockup. Text on coral is Night Ink.

### Neutral
- **Night Ink** (`night-ink`): The canvas edge, the `theme-color`, and the solid backing behind every element drawn over the sky: sky labels, the coordinate readout, the attribution, tooltips and the "Link copied" status. Night Ink also forms the halo behind the focus ring.
- **Panel Slate** (`panel-slate`): Floating UI surfaces, namely the observation panel, the toolbar stack, the backdrop toggle group, the About popover and the manual-copy URL card.
- **Letter Paper** (`letter-paper`): Primary text and icons. It is a warm off-white, never pure white.
- **Mist** (`mist`): Metadata, including the collection line, image size and date, blurbs, credits, readout keys and popover descriptions.
- **Selected Graphite** (`selected-graphite`): The filled surface of the current observation row, filter chips, and hover fills (at 50% in ghost controls and list rows).
- **Divider Pewter** (`divider-pewter`): Every border and separator: panel edges, the outline of the backdrop toggles, the line above the observation list, and input strokes.
- **Deep Space** (`deep-space`): The `main` element's black behind the WebGL canvas. It shows only before the backdrop loads or beyond the sky's edge.

### Named Rules
**The Postmark Rule.** Coral marks only what is active, focused or branded. A coral hover, heading, link, icon or decorative accent breaks the rule. If coral appears somewhere that isn't the current selection, a pressed toggle, keyboard focus or the stamp, it is a mistake.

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
- **Label** (400, 12px, 1.625 for prose): The collection line, image size and date, blurbs, tooltips, About definitions and backdrop toggle labels. Sky labels use this size at weight 600.
- **Credit** (400, 11px, 1.375): Per-image credit lines and the backdrop attribution. This is the floor size. Don't go smaller.
- **Readout** (400, 12px mono, tabular numerals): RA, Dec, Field and Zoom values, filter chips and the shareable URL.

### Named Rules
**The Tabular Rule.** Every number that changes as the sky moves is set in monospace with `tabular-nums`. A proportional coordinate is a bug.

**The No-Headline Rule.** The viewer has no display or headline type. The lockup is the only large identity element, and it is artwork. Don't introduce big type over the sky.

## Layout

The sky fills the viewport (`fixed inset-0`). A pointer-transparent overlay holds the UI in a two-row flex frame with a 12px gutter (16px from 640px up):

- **Top left:** the observation panel, 312px wide, never wider than the viewport minus 88px. It grows to full height and scrolls inside.
- **Top right:** the toolbar. The backdrop toggle group is horizontal from 640px up and stacks vertically below that. Under it sit the zoom, home and link controls, stacked vertically.
- **Bottom left:** the coordinate readout.
- **Bottom right:** the attribution, right-aligned, capped at 55% width on phones and 448px on larger screens.

Below 640px the observation list starts collapsed, so it doesn't cover the sky. The link control stays reachable at every size. Under 360px the lockup drops from 120px to its 104px minimum. On coarse pointers each control reaches 44px, either by growing to `size-11` or through an invisible `-inset-2` hit area (`TOUCH_TARGET`) where there is no room to draw it larger.

Internal rhythm is tight and built on 2, 4, 6, 8 and 12px steps. List rows are separated by 2px, the list is padded 6px, and the panel header is padded 10px vertically and 12px at the start. Panels and controls sit 8–12px apart.

**The Corners Rule.** UI sits in the four corners and leaves the center of the sky clear. A new persistent control joins an existing corner stack. It never adds a fifth floating island in the middle of the view.

## Elevation & Depth

Surfaces are flat and tonal. Night Ink is the deepest, Panel Slate is one step up, and Selected Graphite marks fills. Every floating element (panels, the toolbar stack, the toggle group, the readout, popovers) also carries one dark drop shadow. It separates the element from imagery that can be brighter than the panel, so its job is structural. Hover and focus never raise elevation.

### Shadow Vocabulary
- **Sky lift** (`box-shadow: 0 10px 15px -3px rgb(0 0 0 / 0.4), 0 4px 6px -4px rgb(0 0 0 / 0.4)`): Every floating panel and control group, including popovers.
- **Tip lift** (`box-shadow: 0 4px 6px -1px rgb(0 0 0 / 0.4), 0 2px 4px -2px rgb(0 0 0 / 0.4)`): Tooltips and the "Link copied" status.
- **Ring keyline** (`box-shadow: 0 0 0 1px rgb(0 0 0 / 0.45)`): The thin dark keyline outside each sky-label ring, so the 70% paper circle reads against stars.

### Named Rules
**The One Shadow Rule.** A surface over the sky gets Sky lift and nothing more. No colored glows, inner shadows, stacked elevations or glassy blur.

## Shapes

The corners are gently rounded, and radius grows with surface size: labels 4.8px, small controls and thumbnails 6.4px, buttons, rows, toggles and the readout 8px, panels and popovers 12px. Filter chips are full pills. Observation footprints and sky-label rings are drawn true to the sky. Rings are perfect circles at 1.5 times the field's radius, never shorter than 18px. All borders are 1px Divider Pewter, apart from the current row's 3px coral leading rule.

## Components

### Buttons
Compact, quiet and exact. Nearly every button in the viewer is a ghost icon button.
- **Shape:** gently rounded (8px; 6.4px at the `icon-sm` size).
- **Ghost icon (primary pattern):** transparent with a Letter Paper icon. The toolbar uses 36px buttons, and the panel header uses 28px buttons with a 44px touch hit area.
- **Hover / Focus:** hover fills with Selected Graphite at 50%. Keyboard focus is a 2px coral outline at a 2px offset, with a 5px Night Ink halo (`focus-ring`). Pressing nudges the button down 1px. Focus never shifts layout.
- **Filled coral (`default`):** exists in the library. Reserve it for a single active or committed action, per the Postmark Rule.

### Backdrop toggle
A segmented control of outlined toggles (Divider Pewter) on Panel Slate, joined edge to edge. The pressed backdrop fills with Postmark Coral and Night Ink text. Labels are 12.8px, weight 500. The control is 28px tall, or 44px on coarse pointers. A tooltip names each survey.

### Chips
- **Style:** filter IDs as monospace pills, Selected Graphite with Letter Paper text, 20px tall.
- **State:** static and not interactive.

### Cards / Containers
- **Corner Style:** 12px.
- **Background:** Panel Slate with a 1px Divider Pewter border.
- **Shadow Strategy:** Sky lift (see Elevation & Depth).
- **Internal Padding:** 12px in popovers and the URL card. The panel header uses 10px vertically and 12px at the start.

### Inputs / Fields
- **Style:** 32px tall, 1px Divider Pewter stroke, Divider Pewter fill at 30%, 8px radius. The shareable URL is set in 12px monospace and selected on focus.
- **Focus:** the shared coral focus ring.

### Navigation: the observation list
The panel is the navigation. Each row pairs a 44px thumbnail (6.4px radius) with the observation name (Title) and the size and date (Label, Mist).
- **Hover:** Selected Graphite at 50%.
- **Current:** a 3px Postmark Coral leading rule, a filled Selected Graphite background, and `aria-current="true"`. The current row expands below to show the blurb, monospace filter chips, the credit line and an external "Caption and downloads at NASA" link with an up-right arrow.

### Sky label (signature)
A circle and a name tag on the sky for each Roman field. The ring is 1px Letter Paper at 70% with a dark keyline, and becomes fully opaque on hover. The name sits 6px below the ring, at 12px weight 600, on solid Night Ink with a 4.8px radius. Only the name takes clicks, so a drag that starts over the field still moves the sky. Labels fade out as a field grows from 8% to 16% of the shorter screen side.

### Coordinate readout (signature)
A Night Ink plate in the bottom-left corner, 8px radius, with a 1px border and Sky lift. It is a two-column definition list in tabular monospace: RA, Dec, Field, and Zoom inside an image. Keys are Mist and values are Letter Paper. Precision grows below a 1° field.

### Tooltips and status
Night Ink, 6.4px radius, 12px text, Tip lift. They appear after a 300ms delay. "Link copied" uses the same plate beside the link control in a polite status region and fades out after 2 seconds.

## Do's and Don'ts

### Do:
- **Do** put solid Night Ink behind any text drawn over the sky, including labels, readouts, attribution and status.
- **Do** keep coral to the current observation's 3px rule, the pressed backdrop, keyboard focus and the stamp.
- **Do** use the shared `focus-ring` (2px coral, 2px offset, 5px ink halo) on every interactive element.
- **Do** give coarse-pointer controls a 44px hit area, using `TOUCH_TARGET` where the control can't grow.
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
