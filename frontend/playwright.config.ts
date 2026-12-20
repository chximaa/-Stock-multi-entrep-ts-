import { defineConfig } from "@playwright/test";
export default defineConfig({
  testDir: "tests",
  workers: 1,
  timeout: 90000,
  expect: { timeout: 15000 },
  use: {
    baseURL: process.env.WMS_URL || "http://127.0.0.1:8090",
    channel: process.env.BROWSER_CHANNEL || "chrome",
    viewport: { width: 1440, height: 960 },
    launchOptions: { args: ["--enable-unsafe-swiftshader"] },
  },
});
