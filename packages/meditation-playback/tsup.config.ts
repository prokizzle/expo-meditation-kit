import { defineConfig } from 'tsup';

export default defineConfig({
  entry: ['src/index.ts'],
  format: ['esm', 'cjs'],
  dts: true,
  sourcemap: true,
  clean: true,
  tsconfig: 'tsconfig.build.json',
  // Workspace siblings and peers stay imports, never bundled copies.
  external: ['@prokizzle/meditation-catalog', '@prokizzle/meditation-health', 'zustand', 'reselect', 'react'],
});
