import { defineConfig, mergeConfig } from 'vitest/config'
import viteConfig from './vite.config.js'

// Test-only settings; the app build (vite.config.js) is unchanged.
export default mergeConfig(
  viteConfig,
  defineConfig({
    test: {
      environment: 'jsdom',
      // A real origin so jsdom provides localStorage (used by several pages).
      environmentOptions: { jsdom: { url: 'http://localhost/' } },
      include: ['src/**/*.test.{js,jsx}'],
      setupFiles: ['./src/test/setup.js'],
      restoreMocks: true
    }
  })
)
