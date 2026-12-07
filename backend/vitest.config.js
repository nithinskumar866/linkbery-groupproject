import { defineConfig } from 'vitest/config'

export default defineConfig({
  test: {
    environment: 'node',
    globalSetup: './test/globalSetup.js',
    testTimeout: 20000,
    hookTimeout: 120000,
  },
})
