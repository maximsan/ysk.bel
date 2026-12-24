/**
 * Node module hook: resolve `@constants/*`, `@scripts/*`, and `@data/*` like
 * esbuild (Eleventy bundle) and Vitest. Preload with:
 * `node --import ./scripts/import-aliases-hooks.js …` (from repo root);
 * see `scripts/run-with-import-aliases.js`.
 * Keep the folders in sync with `jsconfig.json` and `vitest.config.js`.
 */
import { registerHooks } from 'node:module';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const cwd = process.cwd();

const ALIAS_FOLDERS = {
  '@constants/': 'src/scripts/constants',
  '@scripts/': 'src/scripts',
  '@data/': 'src/data',
};

registerHooks({
  resolve(specifier, context, nextResolve) {
    for (const [prefix, folder] of Object.entries(ALIAS_FOLDERS)) {
      if (specifier.startsWith(prefix)) {
        const filePath = path.join(cwd, folder, specifier.slice(prefix.length));
        return { url: pathToFileURL(filePath).href, shortCircuit: true };
      }
    }

    return nextResolve(specifier, context);
  },
});
