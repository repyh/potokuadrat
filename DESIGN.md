---
name: Potokuadrat
description: A self-hosted client gallery that feels like an open photographic folio.
colors:
  ink: "#183c34"
  ground: "#e9eee2"
  paper: "#f8f8f0"
  surface: "#f8f8f0"
  accent: "#d9ef63"
  quiet: "#50675d"
  rule: "#c6d0c3"
typography:
  display:
    fontFamily: "Young Serif, Georgia, serif"
    fontSize: "clamp(2.625rem, 4.8vw, 4.125rem)"
    fontWeight: 400
    lineHeight: 1.04
    letterSpacing: "-0.025em"
  body:
    fontFamily: "Public Sans, Arial, Helvetica, sans-serif"
    fontSize: "15px"
    fontWeight: 400
rounded:
  square: "0px"
  circle: "50%"
spacing:
  xs: "8px"
  sm: "12px"
  md: "16px"
  lg: "24px"
  xl: "32px"
  section: "48px"
components:
  button-primary:
    backgroundColor: "{colors.accent}"
    textColor: "{colors.ink}"
    rounded: "{rounded.square}"
    padding: "0 20px"
    height: "52px"
  photo-card:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.ink}"
    rounded: "{rounded.square}"
    padding: "0"
---

## Overview

**Creative North Star: “The Open Photographic Folio”**

Potokuadrat is a guest folio for photographs. A dark top bar carries the album title,
the photographer, and the photo count; the open page is the masonry grid. The system
comes from the printed welcome packet: deep botanical ink, a pale spread, fine rules,
and a lime leaf tab marking the next action. The client should feel they were handed
an album, not dropped into a file browser.

The gallery is the product, so the visual system must never compete with the
photographs. Ink and paper hold the frame; the photographs stay unfiltered. Filters,
favorites, and downloads sit at the edge of the grid, not over it.

**Key characteristics:**

- A dark top bar identifies the album and the photographer at a glance.
- The lime accent marks one primary action at a time: open the album, download, or
  unlock a share.
- Young Serif gives album titles a printed character; Public Sans keeps counts, filters,
  and metadata practical.
- Square corners and hairline rules frame the photographs; only avatars are circular.
- The grid is the hero. No decorative gradients, glass, or illustration substitutes.

## Colors

Deep botanical ink anchors the spine, headings, and controls. A cool green ground sits
behind the folio, and the near-white surface is the reading and grid area. Lime is
reserved for the primary action and the active filter. Quiet text and fine rules carry
counts, dimensions, and file sizes without competing with the images.

Branding comes from the organization row in the database, with optional per-share
overrides resolved on the server (`share override -> album -> organization`): title, logo
(with initial letter fallback), welcome message, and accent hex color (paired with
curated `ACCENT_PRESETS`: Lime Leaf `#d9ef63`, Warm Ochre `#d4a24c`, Pale Sky `#b8d8e8`,
Blush `#f0c9c0`, Mint `#c9f0d4`, and Butter `#f5e6a8`; each keeps ink text legible on the
primary action). Footer attribution visibility is configured per organization
(`organizations.footer_enabled`).

In `src/app/globals.css`, `:root` exposes `--ground` (`#e9eee2`), `--paper` (`#f8f8f0`),
`--surface` (`#f8f8f0`), `--ink` (`#183c34`), `--accent` (`#d9ef63`), `--quiet` (`#50675d`),
`--line` (`#c6d0c3`), and `--rule` (`#c6d0c3`), while `.folio-frame` binds `--brand-accent`
from the resolved branding.

## Typography

Young Serif is self-hosted and used for album titles, photographer names, empty-state
headlines, and the spine note. Public Sans (self-hosted, variable 100–900) carries
navigation, filter chips, counts, metadata, and controls, so text renders the same on
every operating system and 500/600 weights stay distinct from 400/700. Keep body copy
near a 65–75 character measure. Numerals in counts, sizes, and progress readouts must
be tabular.

## Layout

Client share pages (`/s/<slug>`) use one responsive frame across C1–C3:

- **C1 — Gate.** A ruled panel on the paper ground holds the album identity, access
  mode, one primary unlock or send action, and a clear error area for expired or
  revoked links. No navigation chrome competes with the gate.
- **C2 — Desktop and tablet.** A sticky dark top bar (ink background, paper text)
  carries the organizer mark, album title, photographer, count, and actions. Below it,
  a gallery header and toolbar hold Select, sort, and filter chips; the grid follows
  immediately on the paper surface.
- **C3 — Mobile (640px and below).** The top bar collapses to a compact brand row plus
  album title and count. Filters scroll horizontally so photos start inside the first
  viewport, and a pinned bottom bar holds favorites and Download.

The gallery is a masonry grid, not a fixed tile grid: four columns above 920px, three
from 641–920px, and two at 640px and below. Each tile keeps the photograph's natural
aspect ratio (clamped between 0.35 and 3), and shortest-column packing keeps the top
row in reading order without cropping.

Organizer pages use a different frame: a dark left spine holds Overview, Albums,
Shares, and Settings; the open page carries ruled headers, tables, and forms. The
wireframe set is implemented as O1 setup split, O2 centered login and invite, O3
overview dashboard, O4 album and share tables and toolbars, O5 album detail, O6 new
album, O7 new/edit share and branding override, O8 settings tabs, O11 indexing
recovery banners, O12 invite-user dialog, O13 audit log, O14 share analytics, and
O15 users and roles.

## Elevation & Depth

The folio sits directly on the green ground with no drop shadow; separation comes
from hairline rules and tonal surfaces, and the token tests reject decorative
shadows. The client top bar is a dark ink band, not a raised card. The lightbox is
the only true overlay: a dimmed ink scrim with the photograph centered and controls
on the frame edge. Do not stack shadows on cards.

## Shapes

The folio frame, album header, photo tiles, filter chips, and primary action use square
corners. Only the photographer avatar and the favorite marker are circular. Borders
are thin and always separate real surfaces or rows. The heart, arrows, and download
glyphs are line icons at the same stroke weight as the rules.

## Components

- **Primary action:** lime square button or link with a clear label and a right arrow.
  Hover inverts to ink with pale text; keyboard focus uses a visible accent outline.
- **Client top bar:** sticky ink band with the organizer mark, album title,
  photographer, photo count, and in-page destinations (Photos, Favorites, Downloads).
  The current destination gets a small lime marker.
- **Gallery toolbar:** Select toggle, sort control, and filter chips. Counts stay in
  tabular numerals beside the controls.
- **Masonry grid:** uncropped tiles at their natural aspect ratio, packed into the
  shortest column. Four, three, or two columns by breakpoint, never one fixed tile
  size.
- **Photo tile:** a square-cornered frame with the image, a favorite control in the
  corner, and the filename revealed on focus. Loading uses a tonal skeleton at the
  tile's aspect ratio, never a spinner over the grid.
- **Mobile bar:** pinned favorites and Download actions at the bottom edge, clear of
  the home indicator via safe-area inset.
- **Filter bar:** ruled chips for All, Favorites, Landscape, Portrait with tabular
  counts. The active chip uses ink fill and pale text, not the accent.
- **Lightbox:** full-viewport native dialog, photograph centered, filename,
  dimensions, position (`12 / 269`), previous/next, favorite, download, close. Neighbors
  preload at 1600px.
- **Share gate:** password or magic-link form in a ruled panel on paper, with one
  primary action and a clear error state for expired or revoked links.
- **Download menu:** quality choice (Original, Web 2048) and scope (all, favorites),
  with a warning when zip size is large.
- **Admin rows and tables:** ruled, full width, tabular numerals for sizes and counts;
  destructive actions use the danger button and a confirmation dialog.

## Do's and Don'ts

- Do let the grid reach the first viewport; no hero illustration above it.
- Do keep counts, dimensions, and file sizes in tabular numerals.
- Do show a clear, human message for expired shares, revoked access, and failed
  thumbnails instead of a blank grid.
- Do label empty states and sample content explicitly.
- Don't autoplay anything over the photographs; no carousels that hide the album.
- Don't crop photos to a uniform tile or apply decorative filters.
- Don't add gradients, glass effects, or icon glyphs that compete with the folio frame.
- Don't use the accent color for more than one action per view.
