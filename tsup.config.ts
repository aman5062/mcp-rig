import { defineConfig } from 'tsup';

export default defineConfig([
  { entry: ['src/index.ts', 'src/matchers.ts'], format: ['esm', 'cjs'], dts: true, clean: true },
  { entry: ['src/cli.ts'], format: ['esm'] },
]);
