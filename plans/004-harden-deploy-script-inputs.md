# Plan 004: Harden deploy script inputs

> **Executor instructions**: Follow this plan step by step. Run every
> verification command and confirm the expected result before moving to the
> next step. If anything in the "STOP conditions" section occurs, stop and
> report - do not improvise. When done, update the status row for this plan
> in `plans/README.md` unless a reviewer tells you they maintain the index.
>
> **Drift check (run first)**: `git diff --stat eedb4cd..HEAD -- deploy.sh .env.example README.md .github/workflows/ci.yaml`
> If any in-scope file changed since this plan was written, compare the
> "Current state" excerpts against the live code before proceeding; on a
> mismatch, treat it as a STOP condition.

## Status

- **Priority**: P1
- **Effort**: S
- **Risk**: MED
- **Depends on**: none
- **Category**: security
- **Planned at**: commit `eedb4cd`, 2026-07-08

## Why this matters

`deploy.sh` is run by the main-branch deploy workflow and uses `rsync --delete`.
It currently expands deploy variables without validation or quoting. A missing
or malformed `LOCAL_PATH`, `REMOTE_USER`, `REMOTE_HOST`, or `REMOTE_PATH` can
make deploy fail in confusing ways, split shell words unexpectedly, or delete
the wrong remote path.

## Current state

- `deploy.sh` - shell deploy script used by CI and local deploy commands.
- `.env.example` - documents deploy variables.
- `README.md` - documents the deploy workflow.
- `.github/workflows/ci.yaml` - passes deploy secrets into `deploy.sh`.

Current excerpts:

```bash
# deploy.sh:15-18
if [ -f .env ]; then
    # Загружаем только нужные переменные окружения из файла .env
    export $(grep -E "^(REMOTE_USER|REMOTE_HOST|REMOTE_PATH|LOCAL_PATH)=" .env | xargs)
fi
```

```bash
# deploy.sh:23-27
rsync -avz --delete $LOCAL_PATH $REMOTE_USER@$REMOTE_HOST:$REMOTE_PATH

ssh -t $REMOTE_USER@$REMOTE_HOST << EOF
  cd $REMOTE_PATH || exit 1
```

```dotenv
# .env.example:14-19
REMOTE_USER=
REMOTE_HOST=
REMOTE_PATH=
LOCAL_PATH=dist
```

```markdown
<!-- README.md:61-63 -->
Scripts: `deploy`, `deploy:rb` (`./deploy.sh` only), `deploy:all` - see [`package.json`](package.json).
Repo secrets (`LOCAL_PATH`, SSH, remote paths) must match the artifact layout (typically `dist` or `./dist`).
```

Repo conventions:

- Shell comments should be English if touched, per `.cursor/rules/comment-style.mdc`.
- The script is used in CI on Ubuntu and locally from macOS-like shells.
- Do not read or copy local `.env` values.

## Commands you will need

| Purpose | Command | Expected on success |
| --- | --- | --- |
| Shell syntax | `bash -n deploy.sh` | exit 0 |
| Missing-var smoke | `env -i PATH="$PATH" bash deploy.sh` | exits non-zero before rsync with a clear missing-variable message |
| Dry-run deploy smoke | `REMOTE_USER=user REMOTE_HOST=example.com REMOTE_PATH=/tmp/site LOCAL_PATH=dist DRY_RUN=1 bash deploy.sh` | prints rsync dry-run command path and exits before real remote mutation if implemented |
| Lint JS/config | `yarn lint` | exit 0 |

## Scope

**In scope**:

- `deploy.sh`
- `.env.example`
- `README.md`
- `.github/workflows/ci.yaml` only if a new non-secret env flag such as
  `DRY_RUN` needs documented CI behavior.

**Out of scope**:

- Changing SSH keys, remote host, or remote paths.
- Replacing rsync deployment with Vercel deployment.
- Running a real deploy.
- Reading local `.env`.

## Git workflow

- Branch: `codex/004-harden-deploy-script`
- Commit message example: `feat: update CI setup`
- Do not push or open a PR unless the operator asks.

## Steps

### Step 1: Make the script fail fast

Update the top of `deploy.sh`:

```bash
#!/usr/bin/env bash
set -euo pipefail
```

Add a small `require_var` helper that checks `REMOTE_USER`, `REMOTE_HOST`,
`REMOTE_PATH`, and `LOCAL_PATH` are set and non-empty before any `rsync` or
`ssh` command runs.

**Verify**: `bash -n deploy.sh` exits 0.

### Step 2: Load `.env` without `export $(... | xargs)`

Replace the current `.env` loading with a safer loop that only accepts the four
deploy keys and does not execute values as shell syntax. Keep existing
environment variables from CI authoritative. The loop should ignore blank lines
and comments, split on the first `=`, and assign only recognized keys.

Do not print variable values.

**Verify**:

```bash
env -i PATH="$PATH" bash deploy.sh
```

exits non-zero with a clear message naming the first missing variable type, not
its value.

### Step 3: Quote every command expansion and guard destructive paths

Change `rsync` and `ssh` calls so variables are quoted. Add path guards:

- `LOCAL_PATH` must exist before rsync.
- `REMOTE_PATH` must start with `/`.
- `REMOTE_PATH` must not be `/`.
- `REMOTE_PATH` must not be empty or whitespace.
- `REMOTE_HOST` and `REMOTE_USER` must not contain whitespace.

Target command shape:

```bash
rsync -avz --delete -- "$LOCAL_PATH" "$REMOTE_USER@$REMOTE_HOST:$REMOTE_PATH"
ssh -t "$REMOTE_USER@$REMOTE_HOST" "cd '$REMOTE_PATH'"
```

If quoting the remote `cd` safely is awkward, prefer removing the post-rsync SSH
step entirely if it only changes directory and does no work. If removal changes
observable deploy behavior, STOP and ask.

**Verify**: `bash -n deploy.sh` exits 0.

### Step 4: Add an explicit dry-run mode

Add `DRY_RUN=1` support so future verification can exercise validation without
mutating the remote server. In dry-run mode:

- append `--dry-run` to `rsync`,
- skip any post-rsync `ssh` command,
- print that dry-run mode is active,
- do not print secrets or local `.env` values.

**Verify**:

```bash
REMOTE_USER=user REMOTE_HOST=example.com REMOTE_PATH=/tmp/site LOCAL_PATH=dist DRY_RUN=1 bash deploy.sh
```

exits 0 if `dist` exists. If `dist` does not exist, use an existing temporary
directory and confirm the script reaches dry-run mode without a real remote
mutation.

### Step 5: Update docs

Update `.env.example` to mention `DRY_RUN=1` as an optional deploy safety mode.
Update `README.md` deploy docs to say the script validates required variables,
requires absolute non-root `REMOTE_PATH`, and supports dry-run.

**Verify**: `yarn lint` exits 0.

## Test plan

- `bash -n deploy.sh`
- `env -i PATH="$PATH" bash deploy.sh`
- `REMOTE_USER=user REMOTE_HOST=example.com REMOTE_PATH=/tmp/site LOCAL_PATH=dist DRY_RUN=1 bash deploy.sh`
- `yarn lint`

## Done criteria

- [ ] `deploy.sh` uses `set -euo pipefail`.
- [ ] `deploy.sh` validates all required deploy variables before `rsync`.
- [ ] `deploy.sh` no longer uses `export $(... | xargs)`.
- [ ] `rsync` and `ssh` expansions are quoted.
- [ ] `REMOTE_PATH=/` is rejected before rsync.
- [ ] `DRY_RUN=1` path exists and skips real remote mutation.
- [ ] `bash -n deploy.sh` exits 0.
- [ ] Missing-variable smoke exits non-zero before rsync.
- [ ] Dry-run smoke exits 0 with safe test values.
- [ ] No files outside the in-scope list are modified.
- [ ] `plans/README.md` status row updated.

## STOP conditions

Stop and report if:

- Existing production deploy depends on relative `REMOTE_PATH`.
- The post-rsync SSH block performs real server work not visible in the current
  script.
- Validation requires exposing or printing secret values.
- A dry-run command would still contact or mutate the production server.

## Maintenance notes

- Keep deploy validation close to `deploy.sh`; CI secrets are not a substitute
  for script-side safety checks.
- Future deploy changes should have a dry-run or validation-only path before
  touching `rsync --delete`.
