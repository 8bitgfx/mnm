# MnM brand

MnM means Make No Mistake: a team of AIs for hard research and logic that tries to prove its own answer wrong. The logo is three folded links locked into one loop: plan, build, check.

See it all in [brand.html](brand.html). Values live in [tokens.css](tokens.css) and [tokens.json](tokens.json).

## The idea: a proof mark

Makers strike a proof mark into metal only after someone has really tried to break it. So in our pictures the logo is struck steel, and the attempts to break it are straight scores in the plate around it. **Every score stops at the mark.** Precise, calm, sure.

| | |
|---|---|
| **Material** | Brushed ink steel with a brighter steel mark on it, its faces cut like the hand of a watch. On light: dark steel on a paper plate. |
| **Light** | One lamp, high on the left. Its hard edge falls at the logo's 30 degrees. No second lamp, no glow, no coloured light. |
| **View** | Always straight on, so the logo's outline stays exact. Depth comes from light and shadow only. |
| **Pattern** | The scores: straight lines at 30, 90 and 150 degrees that end at the mark. Never over it, and quiet behind words. |
| **Struck and cut** | MnM itself stands on the plate. Things made *for* MnM, such as mods, show it cut into the plate: the place where a part fits. |
| **Composition** | Mark on the right and large, words on the left. Wordmark on top, headline and one line at the bottom. Nothing else. |

| Picture | File |
|---|---|
| Link preview, MnM / mods | `../docs/readme/social.jpg` / `../docs/readme/social-mods.jpg` |
| README header, dark / light | `../docs/readme/banner-dark.webp` / `../docs/readme/banner-light.webp` |
| Without words | `art/struck.webp`, `art/struck-light.webp`, `art/die.webp`, `art/scores.webp` |
| All of it on one sheet | `brand-board.webp` |

They are drawn by code, not by an image AI. Change `source/scene.html` and draw them again: [source/README.md](source/README.md).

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

**In pictures:** Archivo SemiBold, slightly wide (108%), tight (-0.035em), in sentence case; the second line in Regular. Its wide M and square full stop match the wordmark. Free under the SIL Open Font License 1.1, in `source/`.

**In the app:** Segoe UI Variable, then the system font; inside an app, the app's own font. No downloads. Sizes: 14, 15, 18, 22, 24, 48 px. Weights: 400, 550, 650. Changing numbers use fixed-width digits.

## Shape and motion

- Corners: 4 px inside a field, 6 px controls, 8 px cards, 10 px sheets.
- Bars and rings end flat. The ring is split by the logo's 30 degree cut.
- One cut corner, bottom right, 14 by 8 px, on the main button (smaller on the send button). The README header has the same cut, larger.
- Motion slides and settles, never bounces: 150 ms press, 400 ms move, 1.2 s progress. Off when the person asks for less motion.

## Voice

Plain English, short, calm. Say what is happening and what to do next: "3 AIs working", "One quick question", "That didn't go through. Try again."

## Do

- Use the flat logo in ink, white or the text colour. The steel one is for pictures, 200 px or larger.
- Keep one main button per screen.
- Use colour only for progress or when something needs the person.

## Don't

- Recolour, stretch, tilt, outline or redraw the logo, or add shadows, glows or gradients to the flat one.
- Use pill buttons, bouncing motion or tech words.
- Put the steel mark in the app, turn it in space, or let a line or a word cross it.
- Add gradients, neon, robots, brains, circuit boards, other companies' logos or a made-up screen to a picture.
- Cut any corner but those on the main and send buttons and the README header.
