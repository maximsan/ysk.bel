/**
 * Import aliases (`@constants/*`, `@scripts/*`, `@data/*`), read from `jsconfig.json`
 * `compilerOptions.paths`, the one place they are defined.
 * Consumers: the Node loader hook (`import-aliases-hooks.js`), `vitest.config.js` and the
 * esbuild bundle in `eleventy.config.js`.
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const repoRoot = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const { paths } = JSON.parse(
  fs.readFileSync(path.join(repoRoot, 'jsconfig.json'), 'utf8'),
).compilerOptions;

/** Each alias prefix, such as `@data/`, with the absolute folder it stands for. */
export const IMPORT_ALIASES = Object.entries(paths).map(([pattern, [target]]) => ({
  prefix: pattern.replace(/\*$/, ''),
  folder: path.join(repoRoot, target.replace(/\*$/, '')),
}));

/** The absolute file path an aliased specifier points to, or `undefined` when it uses no alias. */
export function aliasedFilePath(specifier) {
  const alias = IMPORT_ALIASES.find(({ prefix }) => specifier.startsWith(prefix));
  return alias && path.join(alias.folder, specifier.slice(alias.prefix.length));
}
