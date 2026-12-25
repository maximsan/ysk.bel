# Which native CSS features can the new CSS use?

Research for [issue #85](https://github.com/maximsan/ysk.bel/issues/85). The browser target is the Browserslist query `baseline widely available with downstream`, set in [issue #84](https://github.com/maximsan/ysk.bel/issues/84).

## Result

All seven features are safe to use. Every one of them is Baseline widely available. Every browser version in the target supports each one fully.

**Baseline widely available** means every major browser has supported the feature for 30 months or more. The date below is the day a feature reached that state.

| Feature | Baseline status | Widely available since | Inside the target | Source |
| --- | --- | --- | --- | --- |
| Flexbox `gap` | Widely available | 2023-10-26 | Yes | [webstatus.dev](https://webstatus.dev/features/flexbox-gap), [caniuse](https://caniuse.com/flexbox-gap) |
| CSS grid | Widely available | 2020-04-17 | Yes | [webstatus.dev](https://webstatus.dev/features/grid), [caniuse](https://caniuse.com/css-grid) |
| Custom properties | Widely available | 2019-10-05 | Yes | [webstatus.dev](https://webstatus.dev/features/custom-properties), [caniuse](https://caniuse.com/css-variables) |
| `:where()` | Widely available | 2023-07-21 | Yes | [webstatus.dev](https://webstatus.dev/features/where), [caniuse](https://caniuse.com/css-matches-pseudo) |
| `@layer` (cascade layers) | Widely available | 2024-09-14 | Yes | [webstatus.dev](https://webstatus.dev/features/cascade-layers), [caniuse](https://caniuse.com/css-cascade-layers) |
| CSS nesting | Widely available | 2026-06-11 | Yes | [webstatus.dev](https://webstatus.dev/features/nesting), [caniuse](https://caniuse.com/css-nesting) |
| `:has()` | Widely available | 2026-06-19 | Yes | [webstatus.dev](https://webstatus.dev/features/has), [caniuse](https://caniuse.com/css-has) |

Statuses and dates come from the `web-features` 3.51.0 package, the data behind webstatus.dev. The "Inside the target" column comes from two checks, both run on 2026-12-26:

- each feature's first supporting version in `web-features`, compared with the oldest version of each browser in the target;
- the query `baseline widely available with downstream and not fully supports <caniuse id>` in Browserslist 4.30.0 with caniuse-lite 1.0.30001835. It printed no browsers for any of the seven features.

As a control, the same query for `css-anchor-positioning` printed many browsers, so the check does catch a feature outside the target.

## Browsers the target resolves to

`npx browserslist "baseline widely available with downstream"` printed these oldest versions on 2026-12-26 (Browserslist 4.30.0, baseline-browser-mapping 2.11.46):

| Browser | Oldest version |
| --- | --- |
| Chrome | 125 |
| Edge | 125 |
| Firefox | 127 |
| Safari | 17.5 |
| Safari on iOS | 17.5 |
| Opera | 111 |
| Samsung Internet | 27 |
| Chrome for Android | 159 |
| Firefox for Android | 162 |
| Android WebView | 159 |

The list includes every version from those up to the newest. Chrome and Firefox for Android appear with one version each, because caniuse-lite holds only their newest version.

Yandex Browser is missing from the printed list, because caniuse-lite has no entry for it. The `baseline-browser-mapping` package does list it as a downstream browser: Yandex Browser for Android 24.7, built on Chromium 126. All seven features need Chromium 120 or older, so they work there too.

Source: `getCompatibleVersions({ includeDownstreamBrowsers: true })` in baseline-browser-mapping 2.11.46.

## What Sass changes

The repo compiles its styles with Sass 2.3.0. Source: `package.json` and `yarn.lock`.

- **Nesting in `.scss` files never reaches the browser.** Sass joins each nested rule's selector with its parent's and writes flat rules. A test file compiled with Sass 2.3.0 turned `.card { &:hover { … } }` into `.card:hover { … }`. So native CSS nesting is safe, but `.scss` files can't produce it.
- **Nesting in plain `.css` files passes through unchanged.** Sass has done this since version 1.73.0. The same test confirmed it with 2.3.0.
- **The other six features pass through unchanged.** A test file with `@layer`, `:where()`, `:has(> .col)`, `gap`, `display: grid` and `var(--gap, 1rem)` came out of Sass 2.3.0 as written.
- **`:has()` may start with a combinator.** Sass 2.0.0 made a leading combinator, such as `+ .foo`, an error in most selectors. It is still allowed inside `:has()`, so `:has(> .col)` compiles.
- **`@extend` into `:where()` or `:has()` writes `:is()`.** Sass 2.0.0 made this change. `:is()` is Baseline widely available since 2023-07-21, so the output stays inside the target.
- **Declarations after nested rules keep their source order.** Since Sass 1.92.0, Sass writes them in the order they appear, which matches how browsers read native nesting.

Sources: [Sass style rules](https://sass-lang.com/documentation/style-rules/), [Dart Sass changelog](https://github.com/sass/dart-sass/blob/main/CHANGELOG.md) (entries 2.0.0, 1.92.0 and 1.73.0), [webstatus.dev `:is()`](https://webstatus.dev/features/is).

## What the current styles already use

Counts from `grep` over the 26 `.scss` files under `src/styles/`, on 2026-12-26:

- `gap`: 52 lines in 13 files.
- Grid: `display: grid` on 9 lines in 3 files, `grid-template-*` on 12 lines in 3 files.
- Custom properties: 163 definitions in 4 files, `var(--…)` on 529 lines in 22 files.
- Sass nesting with `&`: 281 lines in 20 files.
- `:where()`, `@layer` and `:has()`: none.
