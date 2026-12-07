import { defineConfig } from '@playwright/test';
export default defineConfig({
  testDir: './e2e/live',
  workers: 1,
  retries: 0,
  timeout: 90000,
  reporter: 'list',
  outputDir: 'test-results',
  use: {
    baseURL: process.env.MOTOR_E2E_URL || 'http://127.0.0.1:8187',
    channel: process.env.MOTOR_E2E_BROWSER_CHANNEL || 'chrome',
    viewport: { width: 1440, height: 960 },
    locale: 'zh-CN',
    timezoneId: 'Asia/Shanghai',
    screenshot: 'only-on-failure',
    trace: 'retain-on-failure',
  },
});
