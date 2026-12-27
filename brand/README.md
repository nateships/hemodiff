# hemodiff brand kit

![The hemodiff logo, app icon, keyboard artwork, interface symbols and four brand colors](media/brand-board.jpg)

Write **hemodiff** in lowercase, including at the start of a sentence.
The two drops come from Blood. The minus and plus come from a unified diff.
The gap between them traces how a line can move between files.

## Choose a logo

| Background | Full logo | Mark only |
| --- | --- | --- |
| Light | [SVG](logo/hemodiff.svg) · [PNG](logo/hemodiff.png) | [SVG](logo/mark.svg) · [PNG](logo/mark.png) |
| Dark | [SVG](logo/hemodiff-on-dark.svg) · [PNG](logo/hemodiff-on-dark.png) | [SVG](logo/mark-on-dark.svg) · [PNG](logo/mark-on-dark.png) |
| One color | [SVG](logo/hemodiff-mono.svg) | [SVG](logo/mark-mono.svg) |

Use the full logo at 144 px wide or larger. For smaller spaces, use the mark
down to 24 px, then switch to the favicon. Leave at least a quarter of the
mark's height clear on all sides. Keep the minus above the plus.

The [wordmark](logo/wordmark.svg) has custom lettering, including a shared
crossbar on the two f's. All logo SVGs use paths. The single-color files
inherit `currentColor` when used inline.

## Color and type

| Color | Hex | Use |
| --- | --- | --- |
| Ink | `#141318` | Dark backgrounds and lettering on light surfaces |
| Ruby | `#E81739` | Red drop on light surfaces |
| Signal | `#FF3448` | Red drop and accents on dark surfaces |
| Ivory | `#FFF4E9` | Light backgrounds and lettering on dark surfaces |

Set headlines and body text in Helvetica Neue. Use Menlo for commands,
labels and keyboard shortcuts. The [CSS variables](palette.css) include
fallbacks. Keep the brand palette separate from the comparison colors.
The window uses blue for the left file and red for the right.

## Icons

- **macOS** · [ICNS](app/hemodiff.icns) includes all ten 1× and 2× images.
  The [1024 px PNG](app/hemodiff.png) comes from the [master SVG](app/hemodiff.svg).
  Dedicated [16 px](app/hemodiff-16.svg) and [32 px](app/hemodiff-32.svg)
  drawings keep the symbols clear. `mise run build` puts the ICNS in the
  app bundle.
- **Interface** · The [16 SVGs](ui/) use a 20 × 20 grid, a 1.7 unit stroke
  and round ends. Inline them to inherit the text color. Pair each button
  with an accessible action name, such as “Copy change to the right”.
- **Web** · Use the [SVG favicon](web/favicon.svg) with an [ICO fallback](web/favicon.ico)
  and [180 px touch icon](web/apple-touch-icon.png). The [512 px avatar](web/avatar.png)
  has room for a circular crop. The site uses it as
  the icon in search results and in its [app manifest](../docs/public/site.webmanifest).

## Release artwork

- [Social card](media/social-card.png) · 1200 × 630, with an
  [editable SVG](media/social-card.svg). The site uses it.
- [First social card](media/social-preview.png) · 1280 × 640, with an
  [editable SVG](media/social-preview.svg).
- [Keyboard mockup](media/keyboard.jpg) · Launch artwork made with image
  generation using the dark-background logo as a reference.
- [Brand board](media/brand-board.jpg) · One-page reference for the team.
