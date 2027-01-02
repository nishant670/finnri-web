import { expect, test, type Page } from "@playwright/test";

// QA-2: one pass through the path a new visitor takes — landing page, sign-in
// page, guest sign-in, dashboard, reload, sign out — in a real browser against
// the production build. It exists to catch what unit tests cannot: a script
// the Content-Security-Policy blocks, a page that throws while hydrating, a
// session cookie that never reaches the API.

const SESSION_COOKIE = "finnri_session";

/** Uncaught errors and CSP refusals seen on the page, for one assertion at the end. */
function watchForBreakage(page: Page) {
    const problems: string[] = [];
    page.on("pageerror", (error) => problems.push(`uncaught: ${error.message}`));
    page.on("console", (message) => {
        if (message.type() === "error" && /content security policy/i.test(message.text())) problems.push(`csp: ${message.text()}`);
    });
    return problems;
}

test.beforeEach(async ({ context, baseURL }) => {
    // Nothing leaves the machine: fonts, Google sign-in and analytics are not
    // what this test is about, and a slow third party must not fail it.
    const own = new URL(baseURL!).origin;
    await context.route((url) => url.origin !== own, (route) => route.abort());
});

test("landing page renders under its Content-Security-Policy", async ({ page }) => {
    const problems = watchForBreakage(page);
    const response = await page.goto("/");

    expect(response?.status()).toBe(200);
    const policy = response?.headers()["content-security-policy"] || "";
    expect(policy).toContain("'nonce-");
    expect(policy).not.toMatch(/script-src[^;]*'unsafe-inline'/);

    await expect(page.getByRole("heading", { level: 1 })).toBeVisible();
    // Hydration ran: the page's scripts were allowed to execute.
    await page.waitForLoadState("networkidle");
    expect(problems).toEqual([]);
});

test("a guest can sign in, see the dashboard, reload, and sign out", async ({ page, context }) => {
    const problems = watchForBreakage(page);

    await page.goto("/login");
    await page.getByRole("button", { name: /Start for free/ }).click();

    await page.waitForURL("**/dashboard");
    // ₹12,345 is the figure e2e/mock-api.mjs answers with, and it only answers
    // a request that carries the session.
    await expect(page.getByText("12,345").first()).toBeVisible();

    // The session is in a cookie page scripts cannot read (SEC-4), and nowhere else.
    const session = (await context.cookies()).find((cookie) => cookie.name === SESSION_COOKIE);
    expect(session?.httpOnly).toBe(true);
    expect(session?.sameSite).toBe("Lax");
    const stored = await page.evaluate(() => JSON.stringify({ ...localStorage, ...sessionStorage }) + document.cookie);
    expect(stored).not.toContain(session!.value);

    await page.reload();
    await expect(page).toHaveURL(/\/dashboard/);
    await expect(page.getByText("12,345").first()).toBeVisible();

    // Signing out lives under Profile: the person's row at the foot of the sidebar.
    await page.getByRole("link", { name: /Profile and settings/ }).click();
    await page.getByRole("button", { name: "Sign out" }).click();
    await page.waitForURL("**/login");
    expect((await context.cookies()).find((cookie) => cookie.name === SESSION_COOKIE)?.value || "").toBe("");
    // The profile kept beside the session goes with it.
    expect((await context.cookies()).find((cookie) => cookie.name === "finnri_profile")?.value || "").toBe("");

    expect(problems).toEqual([]);
});

test("the dashboard sends a visitor with no session to sign in", async ({ page }) => {
    await page.goto("/dashboard");
    await page.waitForURL("**/login**");
    await expect(page.getByRole("button", { name: /Start for free/ })).toBeVisible();
});
