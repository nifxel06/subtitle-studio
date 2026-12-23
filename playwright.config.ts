import { defineConfig, devices } from "@playwright/test";

const PORT = 3457;
const BASE_URL = `http://127.0.0.1:${PORT}`;

export default defineConfig({
  testDir: "./e2e",
  fullyParallel: false,
  forbidOnly: Boolean(process.env.CI),
  retries: process.env.CI ? 1 : 0,
  workers: 1,
  reporter: "list",
  timeout: 45_000,
  expect: {
    timeout: 10_000,
  },
  use: {
    baseURL: BASE_URL,
    trace: "on-first-retry",
  },
  projects: [
    {
      name: "chromium",
      use: { ...devices["Desktop Chrome"] },
    },
  ],
  webServer: {
    command: `node -e "const fs=require('fs'); fs.cpSync('public','.next/standalone/public',{recursive:true}); fs.cpSync('.next/static','.next/standalone/.next/static',{recursive:true});" && PORT=${PORT} HOSTNAME=127.0.0.1 node .next/standalone/server.js`,
    url: `${BASE_URL}/api/health`,
    reuseExistingServer: !process.env.CI,
    timeout: 60_000,
  },
});
