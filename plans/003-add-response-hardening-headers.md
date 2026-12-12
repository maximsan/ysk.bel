# Plan 003: Add response-hardening headers

> **Executor instructions**: Follow this plan step by step. Run every
> verification command and confirm the expected result before moving to the
> next step. If anything in the "STOP conditions" section occurs, stop and
> report - do not improvise. When done, update the status row for this plan
> in `plans/README.md` unless a reviewer tells you they maintain the index.
>
> **Drift check (run first)**: `git diff --stat eedb4cd..HEAD -- vercel.json src/includes/head.liquid src/layouts/base.liquid tests/unit`
> If any in-scope file changed since this plan was written, compare the
> "Current state" excerpts against the live code before proceeding; on a
> mismatch, treat it as a STOP condition.

## Status

- **Priority**: P1
- **Effort**: M
- **Risk**: MED
- **Depends on**: none
- **Category**: security
- **Planned at**: commit `eedb4cd`, 2026-07-08

## Why this matters

`vercel.json` currently sets cache headers only. The site loads third-party
analytics, Google Fonts, Google Maps, inline scripts, deferred scripts, videos,
and images. Response-hardening headers reduce blast radius if a dependency,
browser integration, or content path is compromised, but they can break the page
if the allowlist is too narrow.

## Current state

- `vercel.json` - Vercel output and headers configuration.
- `src/includes/head.liquid` - Google Fonts, Google Tag Manager,
  Yandex.Metrika, PhotoSwipe CSS, and bundled script.
- `src/layouts/base.liquid` - GTM noscript iframe and a small inline `gtag`
  snippet.
- `tests/unit/` - Vitest tests; use this for a structural header-config test.

Current excerpts:

```json
// vercel.json:1-3
{
  "outputDirectory": "dist",
  "headers": [
```

```json
// vercel.json:67-75
{
  "source": "/scripts/(.*)",
  "headers": [
    {
      "key": "Cache-Control",
      "value": "public, max-age=86400"
    }
  ]
}
```

```liquid
<!-- src/includes/head.liquid:87-105 -->
<script>
  function loadGoogleTagManager(w, d, s, l, i) {
    ...
    j.src = 'https://www.googletagmanager.com/gtm.js?id=' + i + dl;
  }
</script>
```

```liquid
<!-- src/includes/head.liquid:108-135 -->
<script type='text/javascript'>
  function loadYandexMetrika(m, e, t, r, i, k, a) {
    ...
    loadYandexMetrika(window, document, 'script', 'https://mc.yandex.ru/metrika/tag.js', 'ym');
    ym(67016224, 'init', {
      webvisor: true,
    });
  }
</script>
```

```liquid
<!-- src/layouts/base.liquid:12-20 -->
<noscript>
  <iframe
    src='https://www.googletagmanager.com/ns.html?id=GTM-5W4KDDW'
```

Repo conventions:

- Liquid templates use single quotes in markup.
- JSON files have two-space indentation.
- Unit tests use Vitest imports: `import { describe, it, expect } from 'vitest';`
- If adding comments, follow `.cursor/rules/comment-style.mdc`.

## Commands you will need

| Purpose | Command | Expected on success |
| --- | --- | --- |
| JSON parse | `node -e "JSON.parse(require('node:fs').readFileSync('vercel.json', 'utf8'))"` | exit 0 |
| Unit tests | `yarn test:unit` | exit 0 |
| Build | `GOOGLE_MAPS_API_KEY= yarn build` | exit 0 |
| A11y smoke | `GOOGLE_MAPS_API_KEY= yarn test:a11y` | exit 0 |
| E2E smoke | `GOOGLE_MAPS_API_KEY= yarn test:e2e` | exit 0 |
| Lint | `yarn lint` | exit 0 |

## Scope

**In scope**:

- `vercel.json`
- `tests/unit/vercelHeaders.test.js` (create)
- `src/includes/head.liquid` only if you choose to remove inline event handlers
  or inline scripts to support a stricter CSP.
- `src/layouts/base.liquid` only if you choose to remove inline scripts to
  support a stricter CSP.

**Out of scope**:

- Removing Google Tag Manager, Yandex.Metrika, Webvisor, Google Maps, or Google
  Fonts.
- Privacy/legal consent work.
- Server-side changes outside Vercel headers.

## Git workflow

- Branch: `codex/003-response-hardening-headers`
- Commit message example: `feat: update CI setup`
- Do not push or open a PR unless the operator asks.

## Steps

### Step 1: Add one global header rule

Add a `headers` entry for all routes near the top of `vercel.json`:

```json
{
  "source": "/(.*)",
  "headers": [
    { "key": "X-Content-Type-Options", "value": "nosniff" },
    { "key": "Referrer-Policy", "value": "strict-origin-when-cross-origin" },
    { "key": "X-Frame-Options", "value": "SAMEORIGIN" },
    { "key": "Permissions-Policy", "value": "camera=(), microphone=(), geolocation=()" }
  ]
}
```

Do not add a broad `Access-Control-Allow-Origin` header.

**Verify**:

```bash
node -e "JSON.parse(require('node:fs').readFileSync('vercel.json', 'utf8'))"
```

exits 0.

### Step 2: Add CSP in report-only mode first

Add `Content-Security-Policy-Report-Only` to the same global header rule. Start
with a policy that reflects the current page, including inline scripts until
the inline snippets are moved:

```text
default-src 'self';
base-uri 'self';
object-src 'none';
frame-ancestors 'self';
script-src 'self' 'unsafe-inline' https://www.googletagmanager.com https://www.google-analytics.com https://mc.yandex.ru https://mc.yandex.com https://maps.googleapis.com;
style-src 'self' 'unsafe-inline' https://fonts.googleapis.com;
img-src 'self' data: https://www.googletagmanager.com https://mc.yandex.ru https://mc.yandex.com https://www.google-analytics.com https://maps.gstatic.com https://maps.googleapis.com https://live.staticflickr.com;
font-src 'self' https://fonts.gstatic.com;
connect-src 'self' https://www.google-analytics.com https://mc.yandex.ru https://mc.yandex.com https://maps.googleapis.com;
frame-src https://www.googletagmanager.com;
media-src 'self';
```

Keep it as a single-line JSON string. If tests reveal a missing third-party
endpoint needed by the current page, add the narrow origin and document why in
the test name or a short comment.

**Verify**: `yarn test:unit` exits 0 after the test in Step 3 exists.

### Step 3: Add a unit test for the header contract

Create `tests/unit/vercelHeaders.test.js`. Parse `vercel.json` and assert:

- there is a global `source: "/(.*)"` header rule,
- it includes `X-Content-Type-Options: nosniff`,
- it includes `Referrer-Policy`,
- it includes `X-Frame-Options`,
- it includes `Permissions-Policy`,
- it includes `Content-Security-Policy-Report-Only`,
- the CSP string includes `default-src 'self'` and does not include
  `default-src *`.

Use the simple Vitest style already used in `tests/unit/infoBannerCookie.test.js`.

**Verify**: `yarn test:unit` exits 0.

### Step 4: Build and smoke-test the page

Build and run the browser tests. The CSP is report-only, so it should not block
page behavior; failures usually mean malformed JSON or a syntax issue.

**Verify**:

```bash
GOOGLE_MAPS_API_KEY= yarn build
GOOGLE_MAPS_API_KEY= yarn test:a11y
GOOGLE_MAPS_API_KEY= yarn test:e2e
```

all exit 0.

### Step 5: Decide whether to enforce CSP now

Only convert `Content-Security-Policy-Report-Only` to
`Content-Security-Policy` in this plan if all current inline script/style needs
are intentionally allowed and the maintainer accepts the compatibility risk.
If there is uncertainty, leave report-only in place and record a follow-up in
`plans/README.md` to move inline analytics snippets into bundled JS before
enforcing CSP.

**Verify**: final `vercel.json` remains valid JSON.

## Test plan

- `node -e "JSON.parse(require('node:fs').readFileSync('vercel.json', 'utf8'))"`
- `yarn test:unit`
- `GOOGLE_MAPS_API_KEY= yarn build`
- `GOOGLE_MAPS_API_KEY= yarn test:a11y`
- `GOOGLE_MAPS_API_KEY= yarn test:e2e`
- `yarn lint`

## Done criteria

- [ ] `vercel.json` has a global `/(.*)` hardening header rule.
- [ ] The global rule includes `X-Content-Type-Options`, `Referrer-Policy`,
  `X-Frame-Options`, `Permissions-Policy`, and CSP report-only or enforced CSP.
- [ ] `tests/unit/vercelHeaders.test.js` covers the header contract.
- [ ] JSON parse command exits 0.
- [ ] `yarn test:unit` exits 0.
- [ ] `GOOGLE_MAPS_API_KEY= yarn build` exits 0.
- [ ] `GOOGLE_MAPS_API_KEY= yarn test:a11y` exits 0.
- [ ] `GOOGLE_MAPS_API_KEY= yarn test:e2e` exits 0.
- [ ] No files outside the in-scope list are modified.
- [ ] `plans/README.md` status row updated.

## STOP conditions

Stop and report if:

- The site needs a third-party origin that is not visible in the current Liquid
  or JS source and cannot be explained.
- Enforcing CSP requires removing analytics or Maps functionality.
- Vercel rejects the header config format.
- Any browser smoke test fails twice after a reasonable fix attempt.

## Maintenance notes

- CSP report-only is not a complete fix; it is a low-risk first step. A stricter
  follow-up should move inline analytics snippets and `onload` attributes into
  bundled JS so `unsafe-inline` can be removed.
- Revisit the CSP allowlist whenever a new third-party script, image CDN, map,
  video host, or analytics vendor is added.
