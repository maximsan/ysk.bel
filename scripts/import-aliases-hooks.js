/**
 * Node module hook: resolve the import aliases defined in `jsconfig.json` (see `import-aliases.js`)
 * like esbuild (Eleventy bundle) and Vitest. Preload with:
 * `node --import ./scripts/import-aliases-hooks.js …` (from repo root);
 * see `scripts/run-with-import-aliases.js`.
 */
import { registerHooks } from 'node:module';
import { pathToFileURL } from 'node:url';

import { aliasedFilePath } from './import-aliases.js';

registerHooks({
  resolve(specifier, context, nextResolve) {
    const filePath = aliasedFilePath(specifier);
    if (filePath) {
      return { url: pathToFileURL(filePath).href, shortCircuit: true };
    }

    return nextResolve(specifier, context);
  },
});
