import { defineConfig, devices } from "@playwright/test";

// The browser smoke test (QA-2): the production build of this site, in a real
// browser, with a fake API behind the server proxy (e2e/mock-api.mjs).
//
// Run `npm run build` first; `npm run test:e2e` then starts both servers.
// Ports are unusual on purpose, so a dev server on 3000 is left alone.
const WEB_PORT = Number(process.env.SMOKE_WEB_PORT || 3161);
const API_PORT = Number(process.env.SMOKE_API_PORT || 8161);

export default defineConfig({
    testDir: "./e2e",
    timeout: 30_000,
    fullyParallel: false,
    workers: 1,
    forbidOnly: Boolean(process.env.CI),
    retries: process.env.CI ? 1 : 0,
    reporter: process.env.CI ? [["github"], ["list"]] : "list",
    use: {
        baseURL: `http://localhost:${WEB_PORT}`,
        trace: "retain-on-failure",
    },
    projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"] } }],
    webServer: [
        {
            command: "node e2e/mock-api.mjs",
            url: `http://127.0.0.1:${API_PORT}/health`,
            env: { MOCK_API_PORT: String(API_PORT) },
            reuseExistingServer: false,
        },
        {
            command: `npx next start -p ${WEB_PORT}`,
            url: `http://localhost:${WEB_PORT}/login`,
            // Read at run time by the proxy route, so the build can stay the
            // one CI already makes.
            env: { API_URL: `http://127.0.0.1:${API_PORT}`, API_AUTH_BEARER: "" },
            reuseExistingServer: false,
            timeout: 60_000,
        },
    ],
});
