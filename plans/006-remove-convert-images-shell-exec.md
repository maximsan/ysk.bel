# Plan 006: Remove shell execution from image conversion helper

> **Executor instructions**: Follow this plan step by step. Run every
> verification command and confirm the expected result before moving to the
> next step. If anything in the "STOP conditions" section occurs, stop and
> report - do not improvise. When done, update the status row for this plan
> in `plans/README.md` unless a reviewer tells you they maintain the index.
>
> **Drift check (run first)**: `git diff --stat eedb4cd..HEAD -- scripts/convert-images.js scripts/convert-images-core.js tests/unit package.json`
> If any in-scope file changed since this plan was written, compare the
> "Current state" excerpts against the live code before proceeding; on a
> mismatch, treat it as a STOP condition.

## Status

- **Priority**: P3
- **Effort**: S
- **Risk**: LOW
- **Depends on**: none
- **Category**: security
- **Planned at**: commit `eedb4cd`, 2026-07-08

## Why this matters

`scripts/convert-images.js` is a local helper, not part of production runtime or
package scripts. It still builds a shell command from CLI arguments and passes
it to `exec`, which is unnecessary risk for a file-processing helper. Switching
to `spawn`/`execFile` with an argument array keeps the same utility while
removing shell interpretation.

## Current state

- `scripts/convert-images.js` - local cwebp wrapper.
- `scripts/convert-images-core.js` - create this pure helper module so tests do
  not import the CLI entrypoint.
- `tests/unit/` - Vitest unit tests for small helpers.
- `package.json` - does not currently expose `convert-images.js` as a script.

Current excerpts:

```js
// scripts/convert-images.js:1-4
import path from 'node:path';
import { exec } from 'node:child_process';

const args = process.argv.slice(2);
```

```js
// scripts/convert-images.js:16-23
function concatenateFlags(pathToInputFile, pathToOutputFile, quality, resize) {
  let commands = ``;
  if (resize) {
    commands += `${FLAG.RESIZE} ${resize} 0 `;
  } else if (quality) {
    commands += `${FLAG.QUALITY} ${quality} `;
  }
  return (commands += `${pathToInputFile} ${FLAG.OUTPUT_FILE} ${pathToOutputFile}`);
}
```

```js
// scripts/convert-images.js:73-77
const { stdout, stderr } = await exec(
  // we assume that height is 0 to simply resize based on width and aspect-ratio
  `cwebp ${concatenateFlags(pathToInputFile, pathToOutputFile, quality, resize)}`,
);
```

Repo conventions:

- Scripts use ESM.
- Comments in scripts should be English and explain behavior contracts, per
  `.cursor/rules/comment-style.mdc`.
- Unit tests live under `tests/unit/**/*.test.js`.

## Commands you will need

| Purpose | Command | Expected on success |
| --- | --- | --- |
| Unit tests | `yarn test:unit` | exit 0 |
| Lint | `yarn lint` | exit 0 |
| Script syntax | `node --check scripts/convert-images.js` | exit 0 |

## Scope

**In scope**:

- `scripts/convert-images.js`
- `scripts/convert-images-core.js` (create)
- `tests/unit/convertImages.test.js` (create if helper functions are exported)
- `package.json` only if a test command or script exposure is required.

**Out of scope**:

- Replacing `cwebp`.
- Running real image conversions on repo assets.
- Editing images or generated assets.

## Git workflow

- Branch: `codex/006-convert-images-no-shell`
- Commit message example: `chore: clean up configs, setups, scripts, README files`
- Do not push or open a PR unless the operator asks.

## Steps

### Step 1: Split parsing from execution

Create `scripts/convert-images-core.js` for pure argument parsing and cwebp
argument construction. Keep `scripts/convert-images.js` as the CLI entrypoint
that imports the core helpers. This avoids unit tests importing the CLI file and
accidentally running conversion. The helper can look like:

```js
export function buildCwebpArgs({ inputPath, outputPath, quality, resize }) {
  const args = [];
  if (resize) {
    args.push('-resize', String(resize), '0');
  } else if (quality) {
    args.push('-q', String(quality));
  }
  args.push(inputPath, '-o', outputPath);
  return args;
}
```

Keep CLI behavior equivalent: `-i` is required; `-o` is optional; default output
extension remains `.webp`; default quality remains `80`.

**Verify**: `node --check scripts/convert-images.js` exits 0.

### Step 2: Replace `exec` with `spawnSync` or `execFile`

Use `spawnSync('cwebp', cwebpArgs, { stdio: 'inherit' })` or
`execFile('cwebp', cwebpArgs, callback)`. Do not pass a single shell command
string and do not use `shell: true`.

The command log may print the executable and argument array, but it must not
construct a shell string for execution.

**Verify**:

```bash
rg -n "exec\\(|shell: true|concatenateFlags|`cwebp" scripts/convert-images.js
```

returns no output.

### Step 3: Add unit tests for argument construction

Create `tests/unit/convertImages.test.js` that imports from
`../../scripts/convert-images-core.js` and covers:

- default quality produces `['-q', '80', inputPath, '-o', outputPath]`,
- resize produces `['-resize', width, '0', inputPath, '-o', outputPath]`,
- resize wins over quality, matching existing behavior,
- output path defaults to the input directory and `.webp` extension,
- paths containing spaces remain single array items.

Do not require `cwebp` to be installed for unit tests.

**Verify**: `yarn test:unit` exits 0.

### Step 4: Keep CLI failure behavior clear

If `cwebp` exits non-zero or is missing, the script should exit non-zero and
print a concise error. Do not swallow errors with `console.error(error)` and
continue as success.

**Verify**: `node scripts/convert-images.js` exits non-zero or prints the same
clear "No input file specified" message. If you change no-input behavior to
exit non-zero, document that in the test.

## Test plan

- `node --check scripts/convert-images.js`
- `yarn test:unit`
- `yarn lint`
- Optional local manual check if `cwebp` is installed:
  `node scripts/convert-images.js -i <safe-test-image> -o /tmp/convert-images-test.webp`

## Done criteria

- [ ] `scripts/convert-images.js` does not import or call `exec`.
- [ ] `scripts/convert-images.js` does not use `shell: true`.
- [ ] Argument parsing/building lives in `scripts/convert-images-core.js` and
  can be imported without running cwebp.
- [ ] cwebp is invoked with an argument array.
- [ ] Unit tests cover argument construction and paths with spaces.
- [ ] `node --check scripts/convert-images.js` exits 0.
- [ ] `yarn test:unit` exits 0.
- [ ] `yarn lint` exits 0.
- [ ] No images or generated assets are modified.
- [ ] No files outside the in-scope list are modified.
- [ ] `plans/README.md` status row updated.

## STOP conditions

Stop and report if:

- The helper is no longer used and the maintainer prefers deleting it.
- Supporting existing CLI behavior requires invoking a shell.
- Tests would require installing or executing `cwebp`.

## Maintenance notes

- Keep local file-processing helpers shell-free unless there is a reviewed need
  for shell features.
- If this helper becomes part of package scripts later, keep the no-shell tests
  as a guard.
