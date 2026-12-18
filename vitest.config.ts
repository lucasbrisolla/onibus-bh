import vue from '@vitejs/plugin-vue';
import { configDefaults, defineConfig } from 'vitest/config';

export default defineConfig({
  plugins: [vue()],
  test: {
    // Só quem monta componente pede jsdom, com `// @vitest-environment jsdom` na primeira linha.
    environment: 'node',
    setupFiles: ['./src/test/setup.ts'],
    exclude: [...configDefaults.exclude, '**/.worktrees/**', 'e2e/**', '.scratch/**'],
  },
});
