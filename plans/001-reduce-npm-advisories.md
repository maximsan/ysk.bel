# Plan 001: Reduce high and critical npm advisories

> **Executor instructions**: Follow this plan step by step. Run every
> verification command and confirm the expected result before moving to the
> next step. If anything in the "STOP conditions" section occurs, stop and
> report - do not improvise. When done, update the status row for this plan
> in `plans/README.md` unless a reviewer tells you they maintain the index.
>
> **Drift check (run first)**:
> `git diff --stat eedb4cd..HEAD -- package.json yarn.lock .github/dependabot.yml`
> and `git diff --stat -- package.json yarn.lock .github/dependabot.yml`.
> This plan was written while dependency-update edits were present in the
> working tree. If those edits are absent or different, compare the "Current
> state" excerpts against the live code before proceeding; on a mismatch, treat
> it as a STOP condition.

## Status

- **Priority**: P1
- **Effort**: M
- **Risk**: MED
- **Depends on**: none
- **Category**: security
- **Planned at**: commit `eedb4cd`, 2026-07-08

## Why this matters

`yarn npm audit --severity high --recursive` still exited non-zero after the
first dependency updates. A newer working-tree dependency update has now moved
Eleventy, Sass, Lighthouse, Playwright, and related tooling forward, but
`npm-run-all` still remains and owns a critical `shell-quote` path. This is a
static site, so many advisories are build-time rather than request-time, but CI
and deploy run the affected tooling before publishing production assets.

## Current state

- `package.json` - scripts and dependency manifest.
- `yarn.lock` - resolved transitive dependency versions.
- `.github/dependabot.yml` - dependency update automation.

Current excerpts:

```json
// package.json:12-20
"dev": "npm-run-all clean watch:eleventy",
"build": "npm-run-all clean build:eleventy",
"clean": "rm -rf dist",
"lint:styles": "stylelint \"src/styles/**/*.scss\"",
"lint:styles:fix": "stylelint \"src/styles/**/*.scss\" --fix",
"format": "node scripts/run-with-import-aliases.js prettier --write src",
"lint": "eslint .",
"deploy": "npm-run-all clean build:eleventy ./deploy.sh",
"test": "npm-run-all test:unit test:a11y test:e2e",
```

```json
// package.json:49-64
"@11ty/eleventy": "^3.1.6",
"happy-dom": "^20.10.6",
"lighthouse": "^13.4.0",
"npm-run-all": "^4.1.5",
"sass": "^1.101.0",
```

```yaml
# yarn.lock:5547-5558
"npm-run-all@npm:^4.1.5":
  version: 4.1.5
  dependencies:
    cross-spawn: "npm:^6.0.5"
    minimatch: "npm:^3.0.4"
    shell-quote: "npm:^1.6.1"
```

```yaml
# yarn.lock:6743-6745
"shell-quote@npm:^1.6.1":
  version: 1.8.1
```

```yaml
# yarn.lock:4976-4978
"liquidjs@npm:^10.27.0":
  version: 10.27.1
```

```yaml
# yarn.lock:4175-4177
"immutable@npm:^5.1.5":
  version: 5.1.9
```

```yaml
# .github/dependabot.yml:10-15
# `open-pull-requests-limit: 0` turns off scheduled version bumps;
- package-ecosystem: npm
  directory: /
  schedule:
    interval: monthly
  open-pull-requests-limit: 0
```

Repo conventions:

- Yarn Berry 4 with `nodeLinker: node-modules`.
- Node 20.x in `package.json` engines.
- Script names in `package.json` are the public contract documented in
  `README.md`; keep command names stable unless there is a strong reason.
- If comments are added or rewritten in any file, follow
  `.cursor/rules/comment-style.mdc`: English comments, explain contracts rather
  than restating identifiers, avoid secrets.

## Commands you will need

| Purpose | Command | Expected on success |
| --- | --- | --- |
| Install/update lockfile | `yarn install` | exit 0; `yarn.lock` updated only as needed |
| Audit | `yarn npm audit --severity high --recursive` | exit 0, or STOP if only unfixable/unreachable advisories remain |
| Lint JS/config | `yarn lint` | exit 0 |
| Lint SCSS | `yarn lint:styles` | exit 0 |
| Build | `GOOGLE_MAPS_API_KEY= yarn build` | exit 0 |
| Unit tests | `yarn test:unit` | exit 0 |
| A11y smoke | `GOOGLE_MAPS_API_KEY= yarn test:a11y` | exit 0 |
| E2E smoke | `GOOGLE_MAPS_API_KEY= yarn test:e2e` | exit 0 |

## Scope

**In scope**:

- `package.json`
- `yarn.lock`
- `.github/dependabot.yml`
- `README.md` only if script semantics or dependency-update policy changes need
  documentation.

**Out of scope**:

- Application source under `src/`.
- CI workflow behavior except as required by dependency-update verification.
- Runtime dependency replacements for `jquery`, `photoswipe`, or `popper.js`
  unless `yarn npm audit` specifically shows a high/critical reachable issue
  for them.

## Git workflow

- Branch: `codex/001-reduce-npm-advisories`
- Commit message example from repo history: `chore: clean up configs, setups, scripts, README files`
- Do not push or open a PR unless the operator asks.

## Steps

### Step 1: Reproduce the current audit output

Run:

```bash
yarn npm audit --severity high --recursive
```

Confirm that the previous LiquidJS and Vite advisories are absent and that the
remaining advisories match currently installed packages. If the registry is
temporarily unavailable, retry once later; do not edit dependencies based only
on stale audit output.

**Verify**: `yarn npm audit --severity high --recursive` exits non-zero and
prints the current high/critical advisory list.

### Step 2: Remove `npm-run-all` instead of replacing it with another runner

The repo only uses `npm-run-all` for sequential scripts. Replace those uses with
plain Yarn script chaining so the critical `shell-quote` path is removed.

Target script shape:

```json
"dev": "yarn clean && yarn watch:eleventy",
"build": "yarn clean && yarn build:eleventy",
"deploy": "yarn clean && yarn build:eleventy && ./deploy.sh",
"test": "yarn test:unit && yarn test:a11y && yarn test:e2e",
```

Remove `"npm-run-all": "^4.1.5"` from `devDependencies`.

**Verify**: `rg -n "npm-run-all|run-s|run-p" package.json yarn.lock` returns no
matches after `yarn install`.

### Step 3: Preserve the already-applied dependency updates

Do not revert the current dependency-update diff. Confirm these updated direct
dependencies are still present in `package.json`:

```json
"@11ty/eleventy": "^3.1.6",
"sass": "^1.101.0",
"lighthouse": "^13.4.0",
"@playwright/test": "^1.61.1",
"playwright-core": "^1.61.1",
"vitest": "^4.1.10"
```

If these versions are absent because the dependency-update diff has moved or
been reverted, STOP and ask whether to reapply dependency updates first.

**Verify**: `yarn install --immutable` exits 0.

### Step 4: Re-run the audit and handle any remaining high/critical advisories

Run:

```bash
yarn npm audit --severity high --recursive
```

If it exits 0, continue. If high/critical advisories remain, inspect each
dependent chain. Expected remaining candidates after the current working-tree
updates are `npm-run-all` descendants and possibly old `ws` paths from
`@11ty/eleventy-dev-server`, `happy-dom`, or `lighthouse`. Prefer normal direct
dependency upgrades. Use a Yarn `resolutions` override only when all of these
are true:

- the advisory has a patched version,
- the override affects only a transitive package,
- `yarn install --immutable`, `yarn build`, and tests pass,
- the overridden package is not a framework integration with unknown API
  compatibility risk.

If any remaining high/critical advisory has no patched version or is not
reachable in this repo, STOP and report with the advisory ID, package, dependent
chain, and why it is not safely fixable in this plan.

**Verify**: `yarn npm audit --severity high --recursive` exits 0.

### Step 5: Re-enable scheduled npm update visibility

In `.github/dependabot.yml`, change the npm block so scheduled update PRs are
visible again. Use a low-noise limit such as:

```yaml
open-pull-requests-limit: 3
```

Keep the monthly schedule unless the maintainer asks for faster cadence.

**Verify**: `yarn lint` exits 0.

## Test plan

- Run `yarn lint` and `yarn lint:styles`.
- Run `GOOGLE_MAPS_API_KEY= yarn build`.
- Run `yarn test:unit`.
- Run `GOOGLE_MAPS_API_KEY= yarn test:a11y`.
- Run `GOOGLE_MAPS_API_KEY= yarn test:e2e`.
- Run `yarn npm audit --severity high --recursive`.

## Done criteria

- [x] `rg -n "npm-run-all|run-s|run-p" package.json yarn.lock` returns no matches. (rg exit 1, no output)
- [x] `yarn install --immutable` exits 0.
- [x] `yarn npm audit --severity high --recursive` exits 0. ("No audit suggestions")
- [x] `yarn lint` exits 0.
- [x] `yarn lint:styles` exits 0.
- [x] `GOOGLE_MAPS_API_KEY= yarn build` exits 0.
- [x] `yarn test:unit` exits 0. (31 tests)
- [x] `GOOGLE_MAPS_API_KEY= yarn test:a11y` exits 0.
- [x] `GOOGLE_MAPS_API_KEY= yarn test:e2e` exits 0.
- [ ] No files outside the in-scope list are modified. Unmet: the work landed in #71's wider update (PR #72), which also changes `src/`, CI and docs. Step 5 (`.github/dependabot.yml`) is not done: whether Dependabot opens update PRs waits on maximsan/my-skills#6.
- [x] `plans/README.md` status row updated.

## STOP conditions

Stop and report if:

- The live audit no longer matches the current-state summary in a way that
  changes which dependency owns the high/critical advisories.
- A dependency upgrade requires Node other than `20.x`.
- A package has to be downgraded to satisfy another package.
- A `resolutions` override would touch runtime browser packages or Eleventy core
  internals without a passing full verification suite.
- Any verification command fails twice after a reasonable fix attempt.

## Maintenance notes

- Keep `yarn npm audit --severity high --recursive` in release/security review,
  even if not added as a CI gate in this plan.
- Review Dependabot npm PRs intentionally; the goal is visibility, not automatic
  merging.
- If later plans add shell hardening or CSP changes, rerun the full checks after
  those changes too.
