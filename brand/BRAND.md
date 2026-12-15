# MnM brand

MnM means Make No Mistake: a team of AIs that plans, builds and checks your code. The logo is three folded links locked into one loop, one link for each step.

See it all in [brand.html](brand.html). Values live in [tokens.css](tokens.css) and [tokens.json](tokens.json).

## Logo

| Use | File |
|---|---|
| On light / on dark | `logo-on-light.svg` / `logo-on-dark.svg` |
| Takes the text colour | `logo.svg`, `wordmark.svg`, `mark.svg` |
| Mark only | `mark-black.svg`, `mark-white.svg` |
| App icon | `app-icon.svg`, `png/icon-*.png` (180 is square, for phones that round it themselves) |
| 32 px and below | `favicon.svg`: the three links without the small end pieces |

- **Clear space:** one and a half bars, or 18% of the mark's height, on every side.
- **Smallest size:** full logo 100 px wide, mark 24 px, small icon 16 px.
- The original drawing is `source/logo-original.svg`. The shapes are never changed; the mark is only cropped and centred between its box and its visual weight.

## Colour

| | Light | Dark |
|---|---|---|
| Background | `#F7F8F8` | `#121415` |
| Surface | `#EDEFEF` | `#1E2123` |
| Line | `#DADEDF` | `#343A3C` |
| Text | `#121415` | `#F1F3F3` |
| Quiet text | `#5D6467` | `#A3AAAD` |
| Plan | `#3E5FBF` | `#8CA5F2` |
| Build | `#14855F` | `#3FBF95` |
| Check | `#BD7A0E` | `#E8AE4C` |
| Success | `#117453` | `#3FBF95` |
| Warning | `#875405` | `#E8AE4C` |
| Error | `#C0362B` | `#F0796C` |

Text, success, warning and error pass AA (4.5:1) on background and surface. Plan, Build and Check pass 3:1 and are for shapes, always with a word beside them. Ink and paper carry the screen. AI companies keep their own logo colours. Inside T3 Code, background and text come from the user's theme.

## Type

Segoe UI Variable, then the system font; inside an app, the app's own font. No downloads. Sizes: 14, 15, 18, 22, 24, 48 px. Weights: 400, 550, 650. Changing numbers use fixed-width digits.

## Shape and motion

- Corners: 4 px inside a field, 6 px controls, 8 px cards, 10 px sheets.
- Bars and rings end flat. The ring is split by the logo's 30 degree cut.
- One cut corner, bottom right, 14 by 8 px, on the main button (smaller on the send button).
- Motion slides and settles, never bounces: 150 ms press, 400 ms move, 1.2 s progress. Off when the person asks for less motion.

## Voice

Plain English, short, calm. Say what is happening and what to do next: "3 AIs working", "One quick question", "That didn't go through. Try again."

## Do

- Use the logo in ink, white or the text colour.
- Keep one main button per screen.
- Use colour only for progress or when something needs the person.

## Don't

- Recolour, stretch, tilt, outline or redraw the logo, or add shadows, glows or gradients.
- Use pill buttons, bouncing motion or tech words.
- Cut any corner but those on the main and send buttons.
