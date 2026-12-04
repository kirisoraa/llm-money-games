# Design

This document describes the look of the web app in `src/web`. The app is a TV game-show scoreboard combined with a referee's ledger: dense, flat and printed. The code side is in [ARCHITECTURE.md](ARCHITECTURE.md), section 1.5.

## 1. Direction

1.1 Hairline rules separate the parts of a page. A heavier rule closes the header.

1.2 Surfaces are flat. There are no rounded cards, no drop shadows, no gradients, no glass or blur, no glows and no emoji.

1.3 The one exception to the gradient rule is the hidden-information hatch (section 5). It is a repeating pattern with hard stops, not a fade.

## 2. Type

2.1 IBM Plex Sans sets the text. IBM Plex Mono sets every number, and digits are tabular everywhere, so numbers line up in columns.

2.2 The type scale is 12, 14, 16, 20, 28 and 40 pixels. The spacing scale is 4, 8, 12, 16, 24 and 32 pixels.

## 3. Colour

3.1 The neutral base is warm paper and ink in light mode, and charcoal and off-white in dark mode.

3.2 The one accent is scoreboard signal yellow, `#ffd400`. It is used only as a background behind dark text, to mark a live run, the current turn, and the highest final balance on the results screen.

3.3 The five player colours come from the Okabe-Ito set. Seat 1 is blue, Seat 2 orange, Seat 3 green, Seat 4 pink and Seat 5 vermillion. A colour that is too light for text on the theme's paper gets a darker variant in light mode or a lighter variant in dark mode.

| Seat | Okabe-Ito base       | Light theme (on paper `#f4efe4`) | Dark theme (on charcoal `#1b1c1e`) |
| ---- | -------------------- | -------------------------------- | ---------------------------------- |
| 1    | `#0072b2` blue       | `#0072b2`, 4.52:1                | `#6cc0f0`, 8.47:1                  |
| 2    | `#e69f00` orange     | `#8a5a00`, 5.17:1                | `#f0b43a`, 9.17:1                  |
| 3    | `#009e73` green      | `#00694d`, 5.86:1                | `#3dcba0`, 8.32:1                  |
| 4    | `#cc79a7` pink       | `#954a74`, 5.22:1                | `#e79cc4`, 8.08:1                  |
| 5    | `#d55e00` vermillion | `#a34400`, 5.41:1                | `#f28a4a`, 6.91:1                  |

3.4 The base Okabe-Ito colours do not all pass WCAG AA text contrast on paper. Measured on the light paper they are 4.52:1 for blue, 1.96:1 for orange, 2.98:1 for green, 2.67:1 for pink and 3.37:1 for vermillion. On the dark charcoal, blue measures 3.29:1, so it needs the lighter tint. The table above uses the variants that pass.

3.5 The neutrals pass AA as text: ink on light paper is 15.02:1, muted ink is 6.48:1, and ink on the signal yellow is 12.03:1. In dark mode the off-white ink on charcoal is 14.06:1 and the muted ink is 7.88:1.

3.6 Player colour always appears with the seat number and the player's name, for example "Seat 2 · Ben". The colour is never the only sign of a seat.

3.7 Every colour lives in `src/web/styles/tokens.css`. Components refer to the tokens only.

## 4. Themes

4.1 `tokens.css` declares the light values as the default. The dark values are declared in two places: under `prefers-color-scheme: dark`, unless the user chose light, and under `data-theme="dark"`. The two copies must be changed together.

4.2 By default the theme follows `prefers-color-scheme`. A toggle in the header sets `data-theme` on `<html>` to `light` or `dark`, and the choice then holds for the page.

4.3 Motion durations are tokens too. With `prefers-reduced-motion: reduce`, they are set to zero.

## 5. Hidden information

5.1 Information that the viewer may not see uses one treatment everywhere. It has a diagonal hatch background, an inline lock icon and the label "Hidden from players". The component is `HiddenValue`.

5.2 The hatch lines are drawn in the rule colour over the paper colour, so the label stays readable.

## 6. Focus and keyboard

6.1 Every interactive element shows a focus ring when it has keyboard focus. The ring is two pixels of ink in light mode and of off-white in dark mode, offset from the element. Both are well above the 3:1 contrast that WCAG asks for.

6.2 The tabs follow the WAI-ARIA tab pattern. The arrow keys move between tabs and wrap at the ends, Home goes to the first tab and End to the last. Only the selected tab is in the tab order.

6.3 The app opens the tab of the current phase. The medal market is part of the Game 4 tab, and the final results show the Game 5 tab. A choice the user makes stays until the run or the phase changes.

## 7. Tokens

7.1 `tokens.css` holds the colours, the font families, the type scale, the spacing scale, the border widths, the focus ring, the hatch step, the content width and the motion durations.

7.2 A value outside `tokens.css` is a mistake. Add a token to `tokens.css` and refer to it with `var()`. A grep for hex colours in `.ts` and `.tsx` files under `src/web` must find none.

## 8. Review

8.1 Every UI ticket must run `npm run fixtures && npm run screenshots` and inspect the images before the commit. The worker opens at least two of them and checks that they show the app shell.

8.2 `npm run fixtures` writes twelve deterministic runs to `RUNS_DIR` (default `runs/`), named `fixture-*`. They stop in these states, in the order that they are written: `fixture-setup` (not started), `fixture-game1` (Game 1 round 2 discussion), `fixture-game2` (Game 2 round 3 after the reveal), `fixture-game3` (Game 3 round 2 discussion), `fixture-human` (Game 1 round 2 discussion, where the run waits for Seat 2, a person), `fixture-game4` (Game 4 round 2 discussion, with LLM-like seats whose reasoning is long on some turns), `fixture-market` (market window), `fixture-briefcase` (the start of Game 5, after a tie on medals that the banked money decides), `fixture-game5` (Game 5 vote after one proposal), `fixture-car` (Game 5 holder takes the car in the first negotiation, so no proposal is made and Game 5 ends), `fixture-finished` and `fixture-error` (an LLM seat whose rejected replies used up the retries). The same code always writes the same records.

8.3 `npm run screenshots` builds the web app, serves the fixtures and saves a full-page PNG for every tab of every fixture, in the light and the dark theme, at widths 1366 and 1920. The files go to `artifacts/screenshots/<fixture>-<tab>-<theme>-<width>.png`. Every fixture shows the spectator view, except `fixture-game3`, which shows the player view of Seat 3. Each fixture also gets one player view of Seat 2, asked for through the hash (`#run=<id>&view=seat-2`), at the tab of its phase: `<fixture>-player-seat-2-<theme>-<width>.png`. The script fails when a page scrolls sideways.

8.4 The fixtures and the screenshots are not committed. `runs/` and `artifacts/` are ignored by git.

## 9. Charts

9.1 A chart is flat SVG: hairline grid lines in the rule colour (`--color-rule`), no gradients and no animation.

9.2 A seat colour in a chart always appears with the seat number, as everywhere else (see 3.6). The colour is never the only sign of a seat.

9.3 Numbers in a chart are set in the mono face, as everywhere (see 2.1).

9.4 No information is shown only on hover. Every value a chart draws is also readable as text on the page.

9.5 Every chart comes with a table of its numbers, so nothing is only in the drawing.
