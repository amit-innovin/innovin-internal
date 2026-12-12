import { defineConfig, devices } from "@playwright/test";
import { MOCK_URL } from "./e2e/mock-url";

// E2E runs against production builds (`next build` first — see `npm run test:e2e`).
//   one server on :3210
// Storage: E2E_DATABASE_URL → Postgres; otherwise isolated JSON files under .test-data/.
// Browser: CHROME_PATH → use a local Chromium-based browser instead of Playwright's download.
export const MAIN_URL = "http://localhost:3210";

const db = process.env.E2E_DATABASE_URL;
// Fake office at 12.935,77.624 — e2e geolocation tests check in from inside/outside this geofence.
const serverEnv = (name: string) => ({
  ADMIN_PASSCODE: "1704",
  ALLOWED_EMAIL_DOMAINS: "innovinlabs.com",
  // Never reach out to fast.com or public image APIs from tests — offline mode keeps e2e deterministic.
  SPEEDTEST_PROVIDER: "self",
  SNACK_IMAGE_PROVIDER: "off",
  // Bootstrap admin for the role tests (e2e/access.spec.ts, e2e/roles.spec.ts).
  ADMIN_EMAILS: "admin@innovinlabs.com",
  OFFICE_LAT: "12.935",
  OFFICE_LNG: "77.624",
  OFFICE_RADIUS_M: "1000",
  // Google sign-in against the local OAuth mock (e2e/google-mock.ts, started in global-setup).
  GOOGLE_CLIENT_ID: "e2e-client",
  GOOGLE_CLIENT_SECRET: "e2e-secret",
  GOOGLE_AUTH_URL: `${MOCK_URL}/auth`,
  GOOGLE_TOKEN_URL: `${MOCK_URL}/token`,
  GOOGLE_TOKENINFO_URL: `${MOCK_URL}/tokeninfo`,
  GOOGLE_REVOKE_URL: `${MOCK_URL}/revoke`,
  GOOGLE_CALENDAR_URL: `${MOCK_URL}/calendar/v3`,
  // A fixed test key (32 bytes, hex). Real deployments set their own secret.
  CALENDAR_TOKEN_KEY: "00112233445566778899aabbccddeeff00112233445566778899aabbccddeeff",
  SESSION_SECRET: "e2e-session-secret",
  // The suite signs in far more than 30 times per run (desktop + mobile share one server),
  // so the per-IP auth ceiling needs headroom it wouldn't need in production.
  AUTH_IP_LIMIT: "500",
  // Turns on the interaction lab (/lab and /api/lab) that e2e/lab.spec.ts drives. Never set in production.
  INHOUSE_LAB: "1",
  // DATABASE_URL must be blanked in JSON mode too — the built server loads .env at runtime,
  // which carries the real production DATABASE_URL and would write test data to prod.
  ...(db ? { DATABASE_URL: db } : { DATA_FILE: `.test-data/${name}.json`, DATABASE_URL: "" }),
});

const launchOptions = process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : {};

export default defineConfig({
  testDir: "./e2e",
  globalSetup: "./e2e/global-setup.ts",
  fullyParallel: false,
  workers: 1,
  retries: process.env.CI ? 1 : 0,
  forbidOnly: !!process.env.CI,
  timeout: 45_000,
  expect: { timeout: 10_000 },
  reporter: process.env.CI ? [["list"], ["html", { open: "never" }]] : [["list"]],
  use: {
    baseURL: MAIN_URL,
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
    launchOptions,
  },
  projects: [
    { name: "desktop", testIgnore: /api\.spec/, use: { ...devices["Desktop Chrome"], viewport: { width: 1280, height: 900 }, launchOptions } },
    { name: "mobile", testIgnore: /api\.spec/, use: { ...devices["Pixel 7"], launchOptions } },
    // Opt-in (E2E_IOS=1): the same UI specs in iPhone Safari.
    ...(process.env.E2E_IOS ? [{ name: "ios", testIgnore: /api\.spec/, use: { ...devices["iPhone 13"], browserName: "webkit" as const } }] : []),
    // API tests run last: they deliberately trip rate limits.
    { name: "api", testMatch: /api\.spec/, dependencies: ["desktop", "mobile"] },
  ],
  webServer: [
    { command: "npm run start -- -p 3210", url: MAIN_URL, env: serverEnv("main"), reuseExistingServer: false, timeout: 60_000 },
  ],
});
