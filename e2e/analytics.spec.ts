import { expect, test } from "@playwright/test";

test("admin analytics shows install stages and acquisition separately from user events", async ({ page }) => {
    await page.route("**/api/admin/**", async (route) => {
        const path = new URL(route.request().url()).pathname.replace("/api/admin/", "");
        const fixtures: Record<string, unknown> = {
            me: { user: { id: 1, username: "Test admin" }, role: "owner" },
            "analytics/activation": { cohort_size: 3, onboarded: 2, steps: [] },
            "analytics/retention": { weeks: 12, cohorts: [] },
            "analytics/engagement": { series: [] },
            "analytics/feature-adoption": {
                registered_users: 3,
                features: [],
                guest_conversion: { converted: 0, guest_rows_remaining: 0, percent: 0 },
            },
            "analytics/product-funnel": {
                people: 3,
                steps: [{ name: "screen_opened", users: 3, events: 5, labels: [{ label: "home", users: 3, events: 5 }] }],
                installs: {
                    opened: 10, onboarding_completed: 6, signed_in: 4,
                    sources: [
                        { source: "split_invite", opened: 7, onboarding_completed: 4, signed_in: 3 },
                        { source: "", opened: 3, onboarding_completed: 2, signed_in: 1 },
                    ],
                },
            },
        };
        if (path in fixtures) {
            await route.fulfill({ json: fixtures[path] });
        } else {
            await route.fulfill({ status: 404, json: { error: "not_found" } });
        }
    });
    await page.goto("/admin/analytics");

    const installs = page.getByRole("region", { name: "App install funnel, last 30 days" });
    await expect(installs.getByText("40.0% of first opens")).toBeVisible();
    await expect(installs.getByText("6 without a recorded sign-in")).toBeVisible();
    await expect(installs.getByRole("row", { name: "split_invite 7 4 3" })).toBeVisible();
    await expect(installs.getByRole("rowheader", { name: "Unknown" })).toBeVisible();
    await expect(page.getByText("home 3")).toBeVisible();
});
