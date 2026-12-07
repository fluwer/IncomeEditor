import { defineConfig } from 'vitest/config'
import vue from '@vitejs/plugin-vue'
import tailwindcss from '@tailwindcss/vite'

export default defineConfig({
  // относительный base: сборка работает и в корне сайта, и в подпапке (nginx, см. nginx.conf)
  base: './',
  plugins: [vue(), tailwindcss()],
  test: {
    include: ['src/**/*.test.ts'],
  },
})
