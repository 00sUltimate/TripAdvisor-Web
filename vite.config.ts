/// <reference types="vitest/config" />
import { defineConfig, loadEnv } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), '')
  return {
    plugins: [react(), tailwindcss()],
    // WAS 는 CORS 를 열지 않으므로 개발 중에는 프록시로만 붙는다. VITE_ 접두사가 없어 번들에 들어가지 않는다.
    server: {
      proxy: { '/api/': env.API_PROXY_TARGET || 'http://localhost:8080' },
    },
    test: {
      environment: 'jsdom',
      restoreMocks: true,
      setupFiles: ['./src/test-setup.ts'],
    },
  }
})
