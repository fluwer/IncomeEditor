import { defineConfig } from 'vitest/config'
import vue from '@vitejs/plugin-vue'

export default defineConfig({
  // относительный base, чтобы сборка работала и на GitHub Pages, и в подпапке
  base: './',
  plugins: [vue()],
  test: {
    include: ['src/**/*.test.ts'],
  },
})
