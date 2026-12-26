import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir: 'e2e',
  fullyParallel: true,
  workers: 4,
  timeout: 40_000,
  use: { channel: 'chrome', baseURL: 'http://localhost:4318', viewport: { width: 1360, height: 860 } },
  webServer: { command: 'npx vite preview --port 4318 --strictPort', port: 4318, reuseExistingServer: false },
});
