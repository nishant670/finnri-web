import { expect, test, type Page } from "@playwright/test";

// Joining a split group from a shared link. The thing under test is where the
// visitor ends up: in the group they were invited to, however they were (or
// were not) signed in when they opened the link, and never on Overview.

const TOKEN = "Ab3_dE-f9GhIjK0lMnOpQr";
const INVITE = `/invite/split/${TOKEN}`;
const GROUP = { id: 42, user_id: 9, name: "Test group", archived: false, members: [], viewer_role: "member", viewer_members: [{ slot: "owner", friend_id: 3, name: "Asha", is_viewer: false }, { slot: "7", friend_id: 0, name: "", is_viewer: true }], created_at: "2026-12-01T00:00:00Z", updated_at: "2026-12-01T00:00:00Z" };
const PROFILE = { id: 1, uuid: "00000000-0000-4000-8000-000000000001", username: "Guest_59d8f84f", is_guest: true, has_pin: false, biometrics_enabled: false };

/**
 * The split half of the API, answered in the browser so each test owns its own
 * membership. Sign-in still goes through the real proxy to e2e/mock-api.mjs.
 */
async function mockSplits(page: Page, start: { signedIn: boolean; member: boolean; expired?: "for newcomers" | "just now" }) {
    // "just now": past its 3 days, but the API still lets a signed-in reader finish.
    const state = { expired: "" as string | undefined, ...start, accepts: 0, joinedAs: "" };
    const gone = { error: "split_group_invite_expired", message: "This invite link has expired. Ask your friend for a new one." };
    page.on("response", (response) => { if (response.url().endsWith("/api/v1/auth/guest") && response.ok()) state.signedIn = true; });
    await page.route("**/api/v1/split/**", async (route) => {
        const url = new URL(route.request().url());
        const path = url.pathname.replace("/api/v1/split", "");
        const json = (body: unknown, status = 200) => route.fulfill({ status, json: body });
        if (path === `/invites/${TOKEN}/preview` && state.expired) return json(gone, 410);
        if (path === `/invites/${TOKEN}/preview`) return json({ token: TOKEN, group_id: GROUP.id, group_name: GROUP.name, owner_name: "Asha", member_count: 1, status: "active" });
        if (!state.signedIn) {
            // The real proxy ends the session with the API's 401: the session
            // cookie goes, and the profile it keeps beside it.
            await page.context().clearCookies({ name: "finnri_session" });
            await page.context().clearCookies({ name: "finnri_profile" });
            return json({ error: "unauthorized" }, 401);
        }
        if (path.startsWith(`/invites/${TOKEN}`) && state.expired === "for newcomers" && !state.member) return json(gone, 410);
        if (path === `/invites/${TOKEN}`) return json({ token: TOKEN, group: GROUP, owner_name: "Asha", member_count: 1, status: "active" });
        if (path === `/invites/${TOKEN}/accept`) {
            state.accepts += 1;
            state.member = true;
            state.joinedAs = route.request().postDataJSON()?.display_name ?? "";
            return json({ group: GROUP, user: { ...PROFILE, username: state.joinedAs } });
        }
        if (path === "/groups") return json(state.member ? [GROUP] : []);
        if (path === "/activity") return json({ items: [], page: 1, page_size: 100, total: 0 });
        if (path.startsWith("/settlements")) return json({ settlements: [] });
        return json([]);
    });
    return state;
}

const rememberProfile = (page: Page, username = PROFILE.username) => page.addInitScript((profile) => {
    // Once per tab: a later navigation must not undo what the page did to it.
    if (sessionStorage.getItem("seeded")) return;
    sessionStorage.setItem("seeded", "1");
    localStorage.setItem("finnri_user", JSON.stringify(profile));
}, { ...PROFILE, username });

/** Signed in for real: the proxy holds a cookie and the page knows the profile. */
async function signIn(page: Page) {
    await page.goto("/login");
    await page.getByRole("button", { name: /Start for free/ }).click();
    await page.waitForURL("**/dashboard");
}

async function giveName(page: Page) {
    await page.getByLabel("Your name").fill("Rahul");
    await page.getByRole("button", { name: "Join as a guest" }).click();
}

async function expectInGroup(page: Page) {
    await page.waitForURL("**/dashboard/splits**");
    await expect(page.getByRole("heading", { level: 2, name: GROUP.name })).toBeVisible();
}

test.beforeEach(async ({ context, baseURL }) => {
    const own = new URL(baseURL!).origin;
    await context.route((url) => url.origin !== own, (route) => route.abort());
});

test("a guest who signs in from an invite is asked only for their name", async ({ page }) => {
    const state = await mockSplits(page, { signedIn: false, member: false });
    await page.goto(INVITE);
    await page.getByRole("button", { name: "Sign in and join" }).click();
    await page.getByRole("button", { name: /Start for free/ }).click();
    await giveName(page);
    await expectInGroup(page);
    await expect(page.getByText("You joined Test group")).toBeVisible();
    expect(state.accepts).toBe(1);
});

test("a browser whose session has expired still lands in the group after signing in", async ({ page }) => {
    const state = await mockSplits(page, { signedIn: false, member: false });
    await rememberProfile(page);
    await page.goto(INVITE);
    await page.getByRole("button", { name: "Sign in and join" }).click();
    await page.waitForURL("**/login");
    await page.getByRole("button", { name: /Start for free/ }).click();
    await giveName(page);
    await expectInGroup(page);
    expect(state.accepts).toBe(1);
});

test("a session that dies on the join click comes back to the same join", async ({ page }) => {
    const state = await mockSplits(page, { signedIn: true, member: false });
    await rememberProfile(page, "Rahul");
    await page.goto(INVITE);
    const join = page.getByRole("button", { name: "Join on the web" });
    await expect(join).toBeVisible();
    state.signedIn = false;
    await join.click();
    await page.waitForURL("**/login");
    await page.getByRole("button", { name: /Start for free/ }).click();
    await giveName(page);
    await expectInGroup(page);
    expect(state.accepts).toBe(1);
});

test("someone already in the group goes straight to it, and is not joined twice", async ({ page }) => {
    const state = await mockSplits(page, { signedIn: true, member: true });
    await signIn(page);
    await page.goto(INVITE);
    await expectInGroup(page);
    await expect(page.getByText("You joined Test group")).toHaveCount(0);
    // The address is tidied, so a refresh does not pin the page to this group.
    await expect(page).not.toHaveURL(/group=/);
    expect(state.accepts).toBe(0);
});

test("someone signed in but not yet a member is asked before joining", async ({ page }) => {
    const state = await mockSplits(page, { signedIn: true, member: false });
    await signIn(page);
    await page.evaluate((profile) => localStorage.setItem("finnri_user", JSON.stringify(profile)), { ...PROFILE, username: "Rahul" });
    await page.goto(INVITE);
    await expect(page.getByRole("heading", { name: "Join Test group" })).toBeVisible();
    expect(state.accepts).toBe(0);
    await page.getByRole("button", { name: "Join on the web" }).click();
    await expectInGroup(page);
    expect(state.accepts).toBe(1);
});

test("a session that expires inside the dashboard returns to the same page", async ({ page }) => {
    const state = await mockSplits(page, { signedIn: true, member: true });
    await signIn(page);
    state.signedIn = false;
    await page.goto("/dashboard/splits");
    await page.waitForURL("**/login");
    await page.getByRole("button", { name: /Start for free/ }).click();
    await page.waitForURL("**/dashboard/splits");
});

test("a guest joins from the invite itself, under a name, and sees who is there", async ({ page }) => {
    const state = await mockSplits(page, { signedIn: false, member: false });
    await page.goto(INVITE);
    await page.getByRole("button", { name: "Join as a guest" }).click();
    await page.getByRole("button", { name: "Join as a guest" }).click();
    await expect(page.getByText("Enter your name so the group knows who you are.")).toBeVisible();
    expect(state.signedIn).toBe(false);
    await giveName(page);
    await expectInGroup(page);
    expect(state.accepts).toBe(1);
    expect(state.joinedAs).toBe("Rahul");
    const people = page.getByRole("region", { name: "People in this group" });
    await expect(people.getByText("Asha")).toBeVisible();
    await expect(people.getByText("You")).toBeVisible();
    expect(await page.evaluate(() => JSON.parse(localStorage.getItem("finnri_user") || "{}").username)).toBe("Rahul");
});

test("a tap on sign-in shows at once, however slow the network", async ({ page }) => {
    await mockSplits(page, { signedIn: false, member: false });
    let release = () => {};
    const held = new Promise<void>((resolve) => { release = resolve; });
    await page.route(/\/login\?_rsc=/, async (route) => { await held; await route.continue(); });
    await page.goto(INVITE);
    await page.getByRole("button", { name: "Sign in and join" }).click();
    await expect(page.getByRole("button", { name: "Opening sign-in" })).toBeDisabled();
    release();
    await page.waitForURL("**/login");
});

test("a guest whose browser storage was cleared is still the same guest", async ({ page, context }) => {
    await mockSplits(page, { signedIn: true, member: false });
    await signIn(page);
    const kept = (await context.cookies()).find((cookie) => cookie.name === "finnri_guest");
    expect(kept?.httpOnly).toBe(true);
    // Safari clears a site's storage after a week away; here the session has
    // ended too, so the only thing left is the guest cookie.
    await page.evaluate(() => localStorage.clear());
    await context.clearCookies({ name: "finnri_session" });
    await context.clearCookies({ name: "finnri_profile" });
    await signIn(page);
    expect((await context.cookies()).find((cookie) => cookie.name === "finnri_guest")?.value).toBe(kept?.value);
});

test("a browser that lost its storage but kept its session is still signed in", async ({ page }) => {
    await mockSplits(page, { signedIn: true, member: true });
    await signIn(page);
    await page.evaluate(() => localStorage.clear());
    await page.goto("/dashboard/splits");
    await expect(page.getByRole("heading", { level: 1, name: "Splits" })).toBeAttached();
    await expect(page).toHaveURL(/\/dashboard\/splits/);
    expect(await page.evaluate(() => JSON.parse(localStorage.getItem("finnri_user") || "{}").uuid)).toBe(PROFILE.uuid);
});

test("someone removed from the group has to join again", async ({ page }) => {
    const state = await mockSplits(page, { signedIn: true, member: false });
    await page.route("**/api/v1/split/groups", (route) => route.fulfill({ json: [{ ...GROUP, viewer_members: null }] }));
    await rememberProfile(page, "Rahul");
    await page.goto(INVITE);
    await expect(page.getByRole("button", { name: "Join on the web" })).toBeVisible();
    expect(state.accepts).toBe(0);
});

test("an expired link says so, and offers no way to join", async ({ page }) => {
    await mockSplits(page, { signedIn: false, member: false, expired: "for newcomers" });
    await page.goto(INVITE);
    await expect(page.getByRole("heading", { name: "This invite link has expired." })).toBeVisible();
    await expect(page.getByText("Ask your friend to share a new one.")).toBeVisible();
    await expect(page.getByRole("button", { name: /join/i })).toHaveCount(0);
});

test("someone signed in who never joined sees that the link has expired", async ({ page }) => {
    const state = await mockSplits(page, { signedIn: true, member: false, expired: "for newcomers" });
    await signIn(page);
    await page.goto(INVITE);
    await expect(page.getByRole("heading", { name: "This invite link has expired." })).toBeVisible();
    await expect(page.getByRole("button", { name: /sign in/i })).toHaveCount(0);
    expect(state.accepts).toBe(0);
});

test("a member opens the group from an expired link", async ({ page }) => {
    const state = await mockSplits(page, { signedIn: true, member: true, expired: "for newcomers" });
    await signIn(page);
    await page.goto(INVITE);
    await expectInGroup(page);
    expect(state.accepts).toBe(0);
});

test("a member who is signed out gets back in from an expired link", async ({ page }) => {
    const state = await mockSplits(page, { signedIn: false, member: true, expired: "for newcomers" });
    await page.goto(INVITE);
    await page.getByRole("button", { name: "Sign in to open it" }).click();
    await page.getByRole("button", { name: /Start for free/ }).click();
    await expectInGroup(page);
    expect(state.accepts).toBe(0);
});

test("a link that expires while someone signs in still lets them join", async ({ page }) => {
    const state = await mockSplits(page, { signedIn: false, member: false });
    await page.goto(INVITE);
    await page.getByRole("button", { name: "Sign in and join" }).click();
    state.expired = "just now";
    await page.getByRole("button", { name: /Start for free/ }).click();
    await giveName(page);
    await expectInGroup(page);
    expect(state.accepts).toBe(1);
});

test("a link that expires on an open page says so when they tap Join", async ({ page }) => {
    const state = await mockSplits(page, { signedIn: true, member: false });
    await rememberProfile(page, "Rahul");
    await page.goto(INVITE);
    const join = page.getByRole("button", { name: "Join on the web" });
    await expect(join).toBeVisible();
    state.expired = "for newcomers";
    await join.click();
    await expect(page.getByRole("heading", { name: "This invite link has expired." })).toBeVisible();
    await expect(page.getByRole("alert").filter({ hasText: "expired" })).toHaveCount(0);
});
