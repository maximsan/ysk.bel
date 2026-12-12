# Plan 005: Remove PhotoSwipe caption HTML sink

> **Executor instructions**: Follow this plan step by step. Run every
> verification command and confirm the expected result before moving to the
> next step. If anything in the "STOP conditions" section occurs, stop and
> report - do not improvise. When done, update the status row for this plan
> in `plans/README.md` unless a reviewer tells you they maintain the index.
>
> **Drift check (run first)**: `git diff --stat eedb4cd..HEAD -- src/scripts/photo-swipe.js src/scripts/helpers tests/unit`
> If any in-scope file changed since this plan was written, compare the
> "Current state" excerpts against the live code before proceeding; on a
> mismatch, treat it as a STOP condition.

## Status

- **Priority**: P2
- **Effort**: S
- **Risk**: LOW
- **Depends on**: none
- **Category**: security
- **Planned at**: commit `eedb4cd`, 2026-07-08

## Why this matters

PhotoSwipe copies caption markup from the page and writes it into a custom UI
element with `innerHTML`. The current captions come from trusted repo data
rendered through Liquid, so this is not an active user-input exploit path today.
It is still a brittle boundary: a future content source or caption edit could
turn a display caption into a scriptable HTML sink.

## Current state

- `src/scripts/photo-swipe.js` - PhotoSwipe setup and custom caption UI.
- `src/scripts/helpers/` - helper modules imported by the bundled entry graph.
- `src/includes/services.liquid` - gallery captions rendered into hidden
  figcaption elements used by PhotoSwipe.
- `tests/unit/` - unit tests for small DOM helpers.

Current excerpts:

```js
// src/scripts/photo-swipe.js:33-44
if (currSlideElement) {
  const hiddenCaption = currSlideElement.querySelector(
    GALLERY_SELECTORS.captionText,
  );
  if (hiddenCaption) {
    captionHTML = hiddenCaption.innerHTML;
  } else {
    captionHTML = currSlideElement
      .querySelector('img')
      ?.getAttribute('alt');
  }
  caption.innerHTML = captionHTML || '';
```

```liquid
<!-- src/includes/services.liquid:57-59 -->
<figcaption class='gallery-caption__text'>
  {{ imgItem.caption }}
</figcaption>
```

Repo conventions:

- Client JS is bundled only through `src/scripts/index.js`.
- Small pure helpers should be exported and tested with Vitest, following
  `tests/unit/addVideo.test.js`.
- If adding comments, follow `.cursor/rules/comment-style.mdc`.

## Commands you will need

| Purpose | Command | Expected on success |
| --- | --- | --- |
| Unit tests | `yarn test:unit` | exit 0 |
| Build | `GOOGLE_MAPS_API_KEY= yarn build` | exit 0 |
| E2E smoke | `GOOGLE_MAPS_API_KEY= yarn test:e2e` | exit 0 |
| Visual smoke | `GOOGLE_MAPS_API_KEY= yarn test:visual:home` | exit 0 or reviewed intentional caption-only diff |
| Lint | `yarn lint` | exit 0 |

## Scope

**In scope**:

- `src/scripts/photo-swipe.js`
- `src/scripts/helpers/photoSwipeCaption.js` (create)
- `tests/unit/photoSwipeCaption.test.js` (create)

**Out of scope**:

- Changing PhotoSwipe library version.
- Changing gallery images, dimensions, or layout.
- Supporting rich HTML inside captions. This plan intentionally makes captions
  plain text.

## Git workflow

- Branch: `codex/005-photoswipe-caption-text`
- Commit message example: `feat: update hero section UI`
- Do not push or open a PR unless the operator asks.

## Steps

### Step 1: Extract a plain-text caption helper

Do not export the helper directly from `src/scripts/photo-swipe.js`; that file
has top-level PhotoSwipe initialization and is awkward to import in unit tests.
Create `src/scripts/helpers/photoSwipeCaption.js` with a pure helper such as:

```js
import { GALLERY_SELECTORS } from '@constants/dom/galleryPhotoswipe.js';

export function getPhotoSwipeCaptionText(currSlideElement) {
  const hiddenCaption = currSlideElement?.querySelector(
    GALLERY_SELECTORS.captionText,
  );
  return (
    hiddenCaption?.textContent ||
    currSlideElement?.querySelector('img')?.getAttribute('alt') ||
    ''
  ).trim();
}
```

Use `textContent`, not `innerHTML`.

**Verify**: `yarn lint` exits 0.

### Step 2: Replace the sink

Replace the `captionHTML` variable and `caption.innerHTML = ...` assignment
with plain text, importing the helper into `src/scripts/photo-swipe.js`:

```js
caption.textContent = getPhotoSwipeCaptionText(currSlideElement);
```

Keep the existing wrapper element and replace/append logic unchanged.

**Verify**: `rg -n "captionHTML|caption\\.innerHTML|hiddenCaption\\.innerHTML" src/scripts/photo-swipe.js`
returns no output.

### Step 3: Add unit tests

Create `tests/unit/photoSwipeCaption.test.js` that imports
`getPhotoSwipeCaptionText` from `@scripts/helpers/photoSwipeCaption.js`. Cover:

- caption element text is returned,
- HTML-like caption content is treated as text and not markup,
- image `alt` is used when no caption exists,
- empty string is returned when neither caption nor image alt exists.

Use `document.createElement` and `innerHTML` in the test setup only; the
production helper must use `textContent`.

**Verify**: `yarn test:unit` exits 0.

### Step 4: Build and smoke-test

Run build and relevant browser coverage. If visual snapshots differ only because
caption markup is now plain text, review the diff and update snapshots only if
the operator asked for snapshot updates.

**Verify**:

```bash
GOOGLE_MAPS_API_KEY= yarn build
GOOGLE_MAPS_API_KEY= yarn test:e2e
```

both exit 0.

## Test plan

- `yarn lint`
- `yarn test:unit`
- `GOOGLE_MAPS_API_KEY= yarn build`
- `GOOGLE_MAPS_API_KEY= yarn test:e2e`
- `GOOGLE_MAPS_API_KEY= yarn test:visual:home` if the operator wants visual
  confirmation.

## Done criteria

- [ ] `src/scripts/photo-swipe.js` no longer reads caption `innerHTML`.
- [ ] `src/scripts/photo-swipe.js` no longer writes `caption.innerHTML`.
- [ ] `src/scripts/helpers/photoSwipeCaption.js` contains the pure caption
  helper.
- [ ] Captions are assigned with `textContent`.
- [ ] Unit tests cover caption text and HTML-like caption content.
- [ ] `yarn lint` exits 0.
- [ ] `yarn test:unit` exits 0.
- [ ] `GOOGLE_MAPS_API_KEY= yarn build` exits 0.
- [ ] `GOOGLE_MAPS_API_KEY= yarn test:e2e` exits 0.
- [ ] No files outside the in-scope list are modified.
- [ ] `plans/README.md` status row updated.

## STOP conditions

Stop and report if:

- The maintainer requires rich HTML captions in PhotoSwipe.
- PhotoSwipe API changes require replacing the lightbox setup.
- The fix requires changing gallery data shape across `src/data/services.js`.
- Visual behavior changes beyond caption rendering.

## Maintenance notes

- Future caption sources should be treated as text unless there is a reviewed
  sanitizer and a clear product need for rich markup.
- If a future plan adds CMS-driven content, keep this helper as the single
  caption boundary.
