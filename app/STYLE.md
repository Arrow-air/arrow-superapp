# Arrow superapp style guide

How every page in every app looks. Read this before building or changing a
page. The frame (top bar, tab bar, sidebar, footer) is done; pages are built
from the content kit in `src/frame/kit/` and open details in the peek panel.
If a page needs something the kit doesn't have, add it to the kit, not to the
page.

## Character

- **Utilitarian.** Quiet and explicit. No glows, no gradients on content, no
  decoration that doesn't carry meaning. Effects are subtle: a 120 ms hover,
  a soft shadow on things that float.
- **One place for the eye to land.** Every page has a clear first thing: the
  title, then whatever needs someone (a "Needs input" lane, a featured row).
  Everything else steps back.
- **Nothing shows twice.** If an item is lifted into a lane, it leaves its
  section.

## Surfaces

| Surface | Token | Use |
|---|---|---|
| Page | `--bg` / slot | The content column. |
| Card / list | `--slate-a2` fill, `--slate-a4` border, 12 px radius | Groups of rows, cards. |
| Raised sheet | `--thread-bg` (#1d1e21 dark) | Anything that slides over the page: the peek panel. Lighter = closer. |
| Popover | `--surface-raised` | Menus. |

Never put a floating thing on a darker surface than the page under it.

## Type

- **Font:** Inter Variable with optical sizing, bundled (`@fontsource-variable/inter`). Text is weight 450 (`--weight-text`), after Linear's type.
- **Page title:** `--page-title` (20 px), 600 (`--weight-title`). One per page. A document's own title (a proposal, a thread) is larger, still 600 with tight tracking: 34 px (28 in the pane) for a proposal, 24 px for a thread.
- **Reading text** (proposals, threads, docs): `--text-read` (15 px) on 24 px, `--tracking-read` (-0.1 px), `--fg`, about 66 characters a line. Headings inside it 17 px, 600, 24 px above and 6 px below.
- **Section heading:** `.sec-title` (or `KitSection`): `--text-lg` (15px), 600, `--fg`, larger than anything in its section; a count after it in `--fg-muted`; a hairline runs from it to the right edge or to the section's action. 40px between sections.
- **Body:** `--text-base` (13 px), `--fg-2`, line-height 1.5, weight 450. Details `--text-sm` (12 px), caps labels `--text-xs` (11 px).
- **Details:** `--text-sm`, `--fg-muted`. Faintest (`--fg-faint`) is for times, counts and hints only.
- **Mono** only for IDs and codes (`Q-11`, `FMU_CH1`), never for prices, labels or prose.
- Sentence case everywhere. No capitalised labels in mono.

## Colour

Colour means something; grey is the default.

- **Each app has one colour**, a Radix scale (Gavin, Dec 11). Arrow's own
  indigo belongs to DAO Voting, since the DAO is Arrow itself.

  | App | Scale | 9 |
  |---|---|---|
  | DAO Voting | `indigo` | #3e63dd |
  | Quiver | `blue` | #0090ff |
  | Longshot | `amber` | #ffc53d |
  | Community | `jade` | #29a383 |
  | Spearhead | `orange` | #f76b15 |
  | Caribou | `brown` | #ad7f58 |
  | Growth and Ops | `plum` | #ab4aba |

  A new app gets an unused scale that isn't red (errors) or a vote colour
  (crimson is free).
  Every scale in `tokens.css` needs all 24 steps (1–12 and a1–a12) for dark
  and both light blocks: `appInk` in App.vue maps all of them.
- **The app's colour means "you're here".** Selected sidebar item bar, the
  app tile on its button, the current app in the app list. Anything else in
  the app colour is on hover only.
- **Grey until hovered.** Lists of choices (apps, payloads) are grey; the one
  under the pointer takes its colour.
- **Status is a dot, not coloured text.** 7 px, no glow.
  - Versions: upcoming sky, current jade, previous orange, unmaintained red.
  - Stages: flown jade, prototype indigo, reference amber, specified grey.
- **Accent blue** (`--accent`) is for links, focus, the one primary action,
  and "this needs you" (lane dots, comment counts).
- **Amber/red text** only for warnings: a stale price, a freeze closing in.

## Layout

- **Widths:** `.view` (standard), `.view.read` (960 px, for reading a
  proposal or a doc), `.view.wide` (full, for tables and boards).
- **Main action:** in the action slot in the tab bar (`<Teleport defer
  to="#page-action">`), never floating in the page.
- **Sections** have a heading, a count, and "+ Add" at the right. An empty
  section doesn't get a box: empty sections fold into one line at the end
  ("Nothing proposed yet in A, B and C"), each name a way to add the first.
- **Grids** are even: two across for showcase cards (four sit as 2 × 2).
  Lists are one bordered box with hairlines between rows, not separate cards.

## Kit (`src/frame/kit/`)

| Piece | Use |
|---|---|
| `KitSection` | Heading, count, "+ Add", then its content. |
| `EmptyLine` | The one line for empty sections. |
| `NeedsLane` | The "Needs input" block: lit dot, title, where, count tag, time. |
| `KitCard` | Showcase card: picture area, name, stage dot, text, tags, footer. |
| `ActionList` | Rows with an action at the end ("Take this on"). |
| `StageDot` | A status dot with its label. |
| `Tag` | A small grey label: ports, signals, kinds. |

Thread lists use `ThreadRows` (`quiet` on pages where most threads are untouched).

## Peek panel

Details open in the peek panel, over the right of the page, so you never
lose your place. It's the frame's, like the sidebar: apps only provide what
goes inside.

- Open with a query parameter: `?thread=Q-11`, `?attachment=payload-latch`.
  The address can be shared and survives a reload.
- The panel gives you: the raised surface, a breadcrumb header with a link
  to the item's own page, expand, close, Esc, and a full-screen sheet on
  phones.
- To add a kind: `registerPeek()` in `src/frame/peeks.ts` with its query
  key, how to find the item, its breadcrumb, and the component for its body.
- Rows and cards open the peek; a "page" link in the panel's header goes to
  the full page.

## Menus

One line per item: icon or dot, name, then a quieter description. The icon
lines up with the name. The current item has a lit row and a check at the end.

## Words

Plain and specific. Name things by what they are ("Take this on", "Needs
input"), say what happened, no "please", no exclamation marks.
