# Plan 002: Pin GitHub Actions to immutable commits

> **Executor instructions**: Follow this plan step by step. Run every
> verification command and confirm the expected result before moving to the
> next step. If anything in the "STOP conditions" section occurs, stop and
> report - do not improvise. When done, update the status row for this plan
> in `plans/README.md` unless a reviewer tells you they maintain the index.
>
> **Drift check (run first)**: `git diff --stat eedb4cd..HEAD -- .github/workflows/ci.yaml .github/workflows/update-visual-snapshots.yaml .github/actions/setup-yarn-playwright/action.yml .github/dependabot.yml`
> If any in-scope file changed since this plan was written, compare the
> "Current state" excerpts against the live code before proceeding; on a
> mismatch, treat it as a STOP condition.

## Status

- **Priority**: P1
- **Effort**: S
- **Risk**: LOW
- **Depends on**: none
- **Category**: security
- **Planned at**: commit `eedb4cd`, 2026-07-08

## Why this matters

The workflows use third-party and first-party GitHub Actions by mutable tags.
That means a tag move upstream changes the code that CI executes without a repo
diff. The deploy job passes an SSH private key into `webfactory/ssh-agent`, and
the visual snapshot workflow has write permissions, so these actions should be
pinned to immutable commit SHAs.

## Current state

- `.github/workflows/ci.yaml` - build, test, artifact upload, deploy.
- `.github/workflows/update-visual-snapshots.yaml` - label-triggered snapshot
  regeneration with write permissions.
- `.github/actions/setup-yarn-playwright/action.yml` - local composite action
  that itself uses external actions.
- `.github/dependabot.yml` - currently tracks GitHub Actions updates monthly.

Current excerpts:

```yaml
# .github/workflows/ci.yaml:21-22
- uses: actions/checkout@v7
- uses: dorny/paths-filter@v3
```

```yaml
# .github/workflows/ci.yaml:79-90
- name: Upload site dist (pull requests - visual job)
  uses: actions/upload-artifact@v7
- name: Upload site dist (deploy)
  uses: actions/upload-artifact@v7
```

```yaml
# .github/workflows/ci.yaml:138-147
- name: Download site dist
  uses: actions/download-artifact@v8
- name: Set up SSH
  uses: webfactory/ssh-agent@v0.9.0
  with:
    ssh-private-key: ${{ secrets.SSH_PRIVATE_KEY }}
```

```yaml
# .github/workflows/update-visual-snapshots.yaml:27-29
permissions:
  contents: write
  pull-requests: write
```

```yaml
# .github/workflows/update-visual-snapshots.yaml:32-48
- name: checkout PR head
  uses: actions/checkout@v7
- name: commit updated baselines
  uses: stefanzweifel/git-auto-commit-action@v7
```

```yaml
# .github/actions/setup-yarn-playwright/action.yml:13-26
- name: Setup Node.js
  uses: actions/setup-node@v6
- name: Cache Playwright browsers
  uses: actions/cache@v4
```

Repo conventions:

- CI comments should explain non-obvious intent and avoid secrets, per
  `.cursor/rules/comment-style.mdc`.
- The local composite action path `./.github/actions/setup-yarn-playwright` is
  in-repo code and should not be converted to a SHA.

## Commands you will need

| Purpose | Command | Expected on success |
| --- | --- | --- |
| Locate mutable action refs | `rg -n -P "uses: (?!\\.\\/)[^@\\s]+@(?![a-f0-9]{40}\\b)" .github` | lists current mutable external refs before the change; no output after |
| Resolve tag SHA | `git ls-remote https://github.com/actions/checkout refs/tags/v7` | prints a 40-character SHA and tag ref |
| Lint JS/config | `yarn lint` | exit 0 |
| YAML sanity | `ruby -e "require 'yaml'; Dir['.github/**/*.y*ml'].each { |f| YAML.load_file(f) }"` | exit 0 |

## Scope

**In scope**:

- `.github/workflows/ci.yaml`
- `.github/workflows/update-visual-snapshots.yaml`
- `.github/actions/setup-yarn-playwright/action.yml`
- `.github/dependabot.yml` only if needed to keep action updates visible.

**Out of scope**:

- `package.json` and `yarn.lock`.
- Any change to workflow triggers, permissions, deploy secrets, or test command
  order.
- Replacing third-party actions with custom scripts.

## Git workflow

- Branch: `codex/002-pin-github-actions`
- Commit message example: `feat: update CI setup`
- Do not push or open a PR unless the operator asks.

## Steps

### Step 1: Inventory every external action ref

Run:

```bash
rg -n -P "uses: (?!\\.\\/)[^@\\s]+@(?![a-f0-9]{40}\\b)" .github
```

This should list external actions that still use tags. It must not list local
actions such as `uses: ./.github/actions/setup-yarn-playwright`.

**Verify**: output includes the mutable refs in `ci.yaml`,
`update-visual-snapshots.yaml`, and the composite action.

### Step 2: Resolve each tag to its current immutable SHA

For each `owner/repo@tag`, run:

```bash
git ls-remote https://github.com/<owner>/<repo> refs/tags/<tag>
```

If the output shows an annotated tag object and a peeled `^{}` line, use the
peeled commit SHA. Otherwise use the SHA printed for the tag ref. Record the
original tag in a short YAML comment next to the `uses:` line only if the
comment helps future updates; if you add comments, follow
`.cursor/rules/comment-style.mdc`.

**Verify**: every resolved value is exactly 40 lowercase hex characters.

### Step 3: Replace mutable refs with SHA refs

Change external `uses:` values from this shape:

```yaml
uses: actions/checkout@v7
```

to this shape:

```yaml
uses: actions/checkout@<40-character-sha>
```

Do this for all external actions in:

- `.github/workflows/ci.yaml`
- `.github/workflows/update-visual-snapshots.yaml`
- `.github/actions/setup-yarn-playwright/action.yml`

Leave local actions unchanged:

```yaml
uses: ./.github/actions/setup-yarn-playwright
```

**Verify**:

```bash
rg -n -P "uses: (?!\\.\\/)[^@\\s]+@(?![a-f0-9]{40}\\b)" .github
```

returns no output.

### Step 4: Keep update visibility

Review `.github/dependabot.yml`. If Dependabot no longer opens useful update
PRs for SHA-pinned actions in this repo, add a short note to the plan status or
README and STOP for maintainer decision on Renovate or another update bot. Do
not silently remove the GitHub Actions update block.

**Verify**: `.github/dependabot.yml` still has a `github-actions` updates block.

## Test plan

- Parse workflow YAML.
- Run JS lint.
- Optionally run a no-op workflow validation through GitHub if the operator has
  `gh` authenticated; this is not required for done.

## Done criteria

- [ ] All external GitHub Actions `uses:` refs under `.github/` are pinned to
  40-character SHAs.
- [ ] Local action refs beginning with `./` are unchanged.
- [ ] `rg -n -P "uses: (?!\\.\\/)[^@\\s]+@(?![a-f0-9]{40}\\b)" .github` returns no output.
- [ ] `.github/dependabot.yml` still tracks `github-actions`.
- [ ] `ruby -e "require 'yaml'; Dir['.github/**/*.y*ml'].each { |f| YAML.load_file(f) }"` exits 0.
- [ ] `yarn lint` exits 0.
- [ ] No files outside the in-scope list are modified.
- [ ] `plans/README.md` status row updated.

## STOP conditions

Stop and report if:

- A tag cannot be resolved to a 40-character SHA.
- A workflow action is referenced from a private repository or unavailable URL.
- Pinning requires changing workflow triggers, permissions, or secrets.
- Dependabot cannot track the pinned actions and the maintainer has not approved
  an alternate update strategy.

## Maintenance notes

- Pinned actions are safer but need routine update review. Keep the monthly
  GitHub Actions update process alive.
- Review the SSH deploy action with extra care on future updates because it
  receives `secrets.SSH_PRIVATE_KEY`.
