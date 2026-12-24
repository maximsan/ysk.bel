import { defineConfig } from 'vitest/config';

import { IMPORT_ALIASES } from './scripts/import-aliases.js';

export default defineConfig({
  resolve: {
    // Vite matches a string alias as a whole path segment, so `@data` (not `@data/`).
    alias: IMPORT_ALIASES.map(({ prefix, folder }) => ({
      find: prefix.replace(/\/$/, ''),
      replacement: folder,
    })),
  },
  test: {
    environment: 'happy-dom',
    include: ['tests/unit/**/*.test.js'],
  },
});
