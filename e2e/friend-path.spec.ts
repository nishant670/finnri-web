import { expect, test, type APIRequestContext, type Locator, type Page } from "@playwright/test";

// The friend's path (web refresh, step 1), at iPhone size: someone with no
// account opens a split invite in Safari, joins as a guest under a name, sees
// the group and what they owe, adds an expense from inside the group, and
// records a payment. Everything goes through the site's real proxy to the
// made-up trip in e2e/mock-api.mjs, so what is checked is what the site sends
// and what it draws from the answer.

const API = `http://127.0.0.1:${Number(process.env.SMOKE_API_PORT || 8161)}`;
const INVITE = "/invite/split/Fr1end_Path-T0kenAbCdE";
const IPHONE_SAFARI = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_2 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.2 Mobile/15E148 Safari/604.1";
const IPHONE = { viewport: { width: 390, height: 844 }, userAgent: IPHONE_SAFARI, hasTouch: true, isMobile: true, deviceScaleFactor: 3 };

test.use(IPHONE);

const reset = (request: APIRequestContext, options: Record<string, unknown> = {}) => request.post(`${API}/test/reset`, { data: options });
const received = async (request: APIRequestContext) => (await (await request.get(`${API}/test/state`)).json()) as { joined: boolean; accepts: Array<{ display_name?: string }>; entries: Array<Record<string, unknown>>; settlements: Array<Record<string, unknown>> };

test.beforeEach(async ({ context, baseURL, request }) => {
    await reset(request);
    const own = new URL(baseURL!).origin;
    await context.route((url) => url.origin !== own, (route) => route.abort());
});
// The trip is one server's memory: leave it as the other specs expect it.
test.afterEach(async ({ request }) => { await reset(request); });

/** Opens the invite, joins as a guest called Rohan, and waits for the group. */
async function joinAsGuest(page: Page) {
    await page.goto(INVITE);
    await expect(page.getByRole("heading", { level: 1, name: "Join Goa trip" })).toBeVisible();
    await page.getByRole("button", { name: "Join as a guest" }).click();
    await page.getByLabel("Your name").fill("Rohan");
    await page.getByRole("button", { name: "Join as a guest" }).click();
    await page.waitForURL("**/dashboard/splits**");
    await expect(page.getByRole("heading", { level: 2, name: "Goa trip" })).toBeVisible();
}

/** Someone who has an account: signs in, then joins from the invite. */
async function joinWithAccount(page: Page, request: APIRequestContext) {
    await reset(request, { has_account: true });
    await page.goto("/login");
    await page.getByRole("button", { name: /Start for free/ }).click();
    await page.waitForURL("**/dashboard");
    await page.goto(INVITE);
    await page.getByRole("button", { name: "Join on the web" }).click();
    await page.waitForURL("**/dashboard/splits**");
    await expect(page.getByRole("heading", { level: 2, name: "Goa trip" })).toBeVisible();
}

const group = (page: Page) => page.getByRole("region", { name: "Goa trip" });

/** Waits for a sheet or a message to finish sliding in, so where things are can be measured. */
const settled = (sheet: Locator) => sheet.evaluate((element) => Promise.all(element.getAnimations({ subtree: true }).map((animation) => animation.finished)).then(() => undefined));
/** The message at the edge of the screen that carries this text. */
const message = (page: Page, text: string) => page.getByRole("status").filter({ hasText: text });

test("the invite opens in the app's look and says who invited you", async ({ page }) => {
    await page.goto(INVITE);
    await expect(page.getByText("Split group invite")).toBeVisible();
    await expect(page.getByRole("heading", { level: 1, name: "Join Goa trip" })).toBeVisible();
    await expect(page.getByText("Nishant invited you. 3 people are already in it.")).toBeVisible();
    await expect(page.getByText("The link works for 3 days from when it was shared.")).toBeVisible();
    // An iPhone has no app to be sent to: the web is the way in, signed in or as a guest.
    await expect(page.getByRole("button", { name: "Sign in and join" })).toBeVisible();
    await expect(page.getByRole("button", { name: "Join as a guest" })).toBeVisible();
    await expect(page.getByRole("link", { name: /Finnri app/ })).toHaveCount(0);
    // The app's typeface, served from this site.
    const family = await page.getByRole("heading", { level: 1 }).evaluate((element) => getComputedStyle(element).fontFamily);
    expect(family).toContain("Plus Jakarta Sans");
    // Nothing is wider than the phone.
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
});

test("a guest joins under a name and lands in the group, with what they owe on top", async ({ page, request }) => {
    await joinAsGuest(page);
    await expect(page.getByText("You joined Goa trip")).toBeVisible();
    expect((await received(request)).accepts).toEqual([{ display_name: "Rohan" }]);

    // What you owe, then the two buttons.
    await expect(group(page).getByText("You owe", { exact: true })).toBeVisible();
    await expect(group(page).getByText("₹1,050", { exact: true })).toBeVisible();
    await expect(group(page).getByText("You owe Nishant ₹1,050")).toBeVisible();
    await expect(group(page).getByRole("button", { name: "Add expense" })).toBeVisible();
    await expect(group(page).getByRole("button", { name: "Settle up" })).toBeVisible();

    // Then the bills, each with who paid and your side of it, and no minus signs.
    const dinner = group(page).getByRole("button", { name: "Dinner at Britto’s, bill details" });
    await expect(dinner).toContainText("Nishant paid ₹3,600");
    await expect(dinner).toContainText("₹900");
    await expect(dinner).toContainText("you owe");
    await expect(group(page)).not.toContainText("−");

    // Then the people, the guest under their own name's place as "You".
    const people = page.getByRole("region", { name: "People in this group" });
    for (const name of ["Nishant", "Aditi", "Vikram", "You"]) await expect(people.getByText(name, { exact: true })).toBeVisible();

    // Inside a group the phone shows the group alone: its own way back, no bottom bar.
    await expect(page.getByRole("navigation", { name: "Main" })).toHaveCount(0);
    await page.getByRole("button", { name: "Back to the list" }).click();
    const bar = page.getByRole("navigation", { name: "Main" });
    // Five places, in the app's order; only the one you are in spells out its name.
    await expect(bar.getByRole("link")).toHaveCount(5);
    expect(await bar.getByRole("link").evaluateAll((links) => links.map((link) => link.getAttribute("aria-label")))).toEqual(["Insights", "Money", "Home", "Splits", "Profile"]);
    await expect(bar.getByRole("link")).toHaveText(["", "", "", "Splits", ""]);
    // Every one is a full-size thing to tap.
    for (const box of await bar.getByRole("link").evaluateAll((links) => links.map((link) => link.getBoundingClientRect().toJSON() as { width: number; height: number }))) {
        expect(box.height).toBeGreaterThanOrEqual(44);
        expect(box.width).toBeGreaterThanOrEqual(44);
    }
    await expect(bar.getByRole("link", { name: "Splits" })).toHaveAttribute("aria-current", "page");
});

test("an expense added from the group is split with everyone in it", async ({ page, request }) => {
    await joinAsGuest(page);
    await group(page).getByRole("button", { name: "Add expense" }).click();

    // The shared entry form, as a sheet over the group, with the group chosen.
    const sheet = page.getByRole("dialog", { name: "New split expense" });
    await expect(sheet).toBeVisible();
    // The "You joined" message is still up, and it must not sit on the sheet's
    // Save button: with a sheet open it shows at the top, and Save can be tapped.
    await settled(sheet);
    const joined = await message(page, "You joined Goa trip").boundingBox();
    const save = await sheet.getByRole("button", { name: "Save expense" }).boundingBox();
    expect(joined!.y + joined!.height).toBeLessThan(save!.y);
    await sheet.getByRole("button", { name: "Save expense" }).click({ trial: true, timeout: 1000 });
    // One field to a row: nothing is squeezed or cut off.
    expect((await sheet.getByLabel("What was it for?").boundingBox())!.width).toBeGreaterThan(300);
    await expect(page).toHaveURL(/\/dashboard\/splits/);
    await sheet.getByLabel("Amount").fill("2400");
    await sheet.getByLabel("What was it for?").fill("Breakfast at Infantaria");
    await sheet.getByRole("button", { name: "Save expense" }).click();
    await expect(page.getByText("Saved · split 4 ways")).toBeVisible();

    // What the site sent: ₹2,400 in this group, ₹600 owed by each of the other three.
    const sent = (await received(request)).entries.at(-1) as { amount: number; title: string; split: { group_id: number; participants: Array<{ friend_id: number; share_amount: number; direction: string }> } };
    expect(sent.amount).toBe(2400);
    expect(sent.split.group_id).toBe(7);
    expect(sent.split.participants.map((participant) => [participant.friend_id, participant.share_amount, participant.direction]).sort()).toEqual([[1, 600, "friend_owes_user"], [2, 600, "friend_owes_user"], [3, 600, "friend_owes_user"]]);

    // And the group shows it, with the new standing on top.
    await expect(sheet).toBeHidden();
    const breakfast = group(page).getByRole("button", { name: "Breakfast at Infantaria, bill details" });
    await expect(breakfast).toContainText("You paid ₹2,400");
    await expect(breakfast).toContainText("₹1,800");
    await expect(breakfast).toContainText("you lent");
    await expect(group(page).getByText("You’re owed", { exact: true })).toBeVisible();
    await expect(group(page).getByText("₹750", { exact: true })).toBeVisible();
    await expect(group(page).getByText("You owe Nishant ₹450")).toBeVisible();
    await expect(group(page).getByText("Aditi owes you ₹600")).toBeVisible();
    await expect(group(page).getByText("Vikram owes you ₹600")).toBeVisible();
});

test("a payment is recorded from the group and waits for the other person's yes", async ({ page, request }) => {
    await joinAsGuest(page);
    await group(page).getByRole("button", { name: "Settle up" }).click();

    // It opens on the person you owe and the amount that squares it.
    const sheet = page.getByRole("dialog", { name: "You paid Nishant" });
    await expect(sheet).toBeVisible();
    await expect(sheet.getByLabel("Amount")).toHaveValue("1050");
    await expect(sheet.getByRole("radio", { name: "You paid" })).toBeChecked();
    await expect(sheet.getByRole("radio", { name: /Nishant/ })).toBeChecked();
    await expect(sheet.getByRole("radio", { name: "UPI" })).toBeChecked();
    // The group does not carry Nishant's UPI ID, so there is no Pay button to offer.
    await expect(sheet.getByRole("link", { name: /by UPI/ })).toHaveCount(0);

    await sheet.getByLabel("Amount").fill("450");
    await sheet.getByRole("radio", { name: "Cash" }).click();
    await sheet.getByRole("button", { name: "Save" }).click();
    await expect(page.getByText("₹450 payment recorded with Nishant")).toBeVisible();

    const sent = (await received(request)).settlements.at(-1)!;
    expect(sent).toMatchObject({ friend_id: 1, amount: 450, direction: "user_paid_friend", group_id: 7, payment_mode: "cash" });

    // In the group: the payment, how it was paid, and that it is waiting.
    await expect(sheet).toBeHidden();
    await expect(group(page).getByText("You paid Nishant", { exact: true })).toBeVisible();
    await expect(group(page).getByText("Settlement · Cash")).toBeVisible();
    await expect(group(page).getByText("Awaiting confirmation")).toBeVisible();
    await expect(group(page).getByText("You owe Nishant ₹600")).toBeVisible();
    // A month's figure is its expenses only: a payment you made is not money you are owed.
    await expect(group(page).getByText("you owe ₹1,050")).toBeVisible();
    await expect(group(page).getByText(/you’re owed/)).toHaveCount(0);
});

test("Pay by UPI shows only where you have saved that friend's UPI ID", async ({ page, request }) => {
    await reset(request, { friend_upi_id: "nishant@okbank" });
    await joinAsGuest(page);
    await group(page).getByRole("button", { name: "Settle up" }).click();
    // The sheet's title follows who paid, so it is found here by what it is.
    const sheet = page.getByRole("dialog");
    await expect(sheet).toHaveAccessibleName("You paid Nishant");
    const pay = sheet.getByRole("link", { name: "Pay ₹1,050 by UPI" });
    await expect(pay).toHaveAttribute("href", "upi://pay?pa=nishant@okbank&pn=Nishant&am=1050.00&cu=INR&tn=Finnri%3A%20shared%20expenses");
    // Being paid is not something you can pay for.
    await sheet.getByRole("radio", { name: "Friend paid" }).click();
    await expect(sheet).toHaveAccessibleName("Nishant paid you");
    await expect(sheet.getByRole("link", { name: /by UPI/ })).toHaveCount(0);
    // The ID itself is never printed.
    await expect(sheet).not.toContainText("okbank");
});

test("after the first settle-up, someone signed in on an iPhone is offered the Home Screen", async ({ page, request }) => {
    await joinWithAccount(page, request);
    const card = page.getByRole("complementary", { name: "Put Finnri on your Home Screen" });
    await expect(card).toHaveCount(0);

    await group(page).getByRole("button", { name: "Settle up" }).click();
    await page.getByRole("dialog", { name: "You paid Nishant" }).getByRole("button", { name: "Save" }).click();
    await expect(card).toBeVisible();
    await expect(card).toContainText("Full screen, like an app");
    // The "payment recorded" message is still up: it shows above the card, and the card can be tapped.
    await settled(message(page, "payment recorded with Nishant"));
    const recorded = await message(page, "payment recorded with Nishant").boundingBox();
    expect(recorded!.y + recorded!.height).toBeLessThanOrEqual((await card.boundingBox())!.y);
    await card.getByRole("button", { name: "Show me" }).click({ trial: true, timeout: 1000 });
    // Its second line fits on one line of a 390 px phone.
    expect((await card.getByText("Full screen, like an app").boundingBox())!.height).toBeLessThan(24);

    await card.getByRole("button", { name: "Show me" }).click();
    const steps = page.getByRole("dialog", { name: "Put Finnri on your Home Screen" });
    await expect(steps.getByText("Three taps, about ten seconds.")).toBeVisible();
    await expect(steps.getByRole("listitem")).toHaveCount(3);
    await expect(steps.getByText("Choose “Add to Home Screen”")).toBeVisible();
    // The icon opens its own, signed-out copy of Finnri on an iPhone. The sheet says so.
    await expect(steps.getByText(/asks you to sign in once more/)).toBeVisible();
    await steps.getByRole("button", { name: "Got it" }).click();
    await expect(card).toHaveCount(0);
    // Read once, it does not come back.
    await page.reload();
    await expect(page.getByRole("heading", { level: 1, name: "Splits" })).toBeAttached();
    await expect(card).toHaveCount(0);
});

// An iPhone's Home Screen app shares nothing with Safari, so a guest's group
// could not be opened from the icon. They are not sent there.
test("a guest who settles up is not offered the Home Screen", async ({ page }) => {
    await joinAsGuest(page);
    await group(page).getByRole("button", { name: "Settle up" }).click();
    await page.getByRole("dialog", { name: "You paid Nishant" }).getByRole("button", { name: "Save" }).click();
    await expect(message(page, "payment recorded with Nishant")).toBeVisible();
    await expect(page.getByText("Put Finnri on your Home Screen")).toHaveCount(0);
});

test("the icon opens on Home, and a browser that kept its cookies and lost its storage is still signed in", async ({ page, context }) => {
    await joinAsGuest(page);
    // A Mac's Dock app, or Safari after it cleared this site: the cookies, none of the storage.
    await page.evaluate(() => { localStorage.clear(); sessionStorage.clear(); });
    const profile = (await context.cookies()).find((cookie) => cookie.name === "finnri_profile");
    expect(profile?.httpOnly).toBe(true);

    const manifest = await (await page.request.get("/manifest.webmanifest")).json();
    expect(manifest.start_url).toBe("/dashboard");
    expect(manifest.display).toBe("standalone");

    await page.goto(manifest.start_url);
    await expect(page).toHaveURL(/\/dashboard$/);
    await expect(page.getByRole("navigation", { name: "Main" }).getByRole("link", { name: "Home" })).toHaveAttribute("aria-current", "page");
    expect(await page.evaluate(() => JSON.parse(localStorage.getItem("finnri_user") || "{}").username)).toBe("Rohan");
});

test.describe("on another phone", () => {
    test.use({ userAgent: "Mozilla/5.0 (Linux; Android 15; Pixel 9) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36" });

    test("a settle-up on Android never brings up the iPhone's Home Screen card", async ({ page }) => {
        await joinAsGuest(page);
        await group(page).getByRole("button", { name: "Settle up" }).click();
        await page.getByRole("dialog", { name: "You paid Nishant" }).getByRole("button", { name: "Save" }).click();
        await expect(page.getByText("payment recorded with Nishant")).toBeVisible();
        await expect(page.getByText("Put Finnri on your Home Screen")).toHaveCount(0);
    });
});

test.describe("at desktop width", () => {
    test.use({ viewport: { width: 1280, height: 800 }, userAgent: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36", hasTouch: false, isMobile: false, deviceScaleFactor: 1 });

    test("the sidebar is Home, Transactions, Insights, Money, Splits, with the person at its foot", async ({ page }) => {
        await joinAsGuest(page);
        const sidebar = page.getByRole("navigation", { name: "Main" });
        await expect(sidebar.getByRole("link")).toHaveText(["Home", "Transactions", "Insights", "Money", "Splits"]);
        await expect(sidebar.getByRole("link", { name: "Splits" })).toHaveAttribute("aria-current", "page");
        await expect(page.getByRole("link", { name: /Rohan.*Profile and settings/ })).toHaveAttribute("href", "/dashboard/settings");
        // The group is the right-hand column here; the list stays beside it.
        await expect(page.getByRole("heading", { level: 1, name: "Splits" })).toBeVisible();
        await expect(group(page).getByText("You owe Nishant ₹1,050")).toBeVisible();
    });

    test("settle-up is a panel down the right-hand side", async ({ page }) => {
        await joinAsGuest(page);
        await group(page).getByRole("button", { name: "Settle up" }).click();
        const panel = page.getByRole("dialog", { name: "You paid Nishant" });
        await settled(panel);
        const box = await panel.boundingBox();
        expect(box!.x + box!.width).toBeGreaterThan(1270);
        expect(box!.height).toBeGreaterThan(780);
        expect(box!.width).toBeLessThan(520);
        // The "You joined" message steps aside: it is left of the panel, and Save can be clicked.
        const joined = await message(page, "You joined Goa trip").boundingBox();
        expect(joined!.x + joined!.width).toBeLessThanOrEqual(box!.x);
        await panel.getByRole("button", { name: "Save" }).click({ trial: true, timeout: 1000 });
        // There is no Pay button on a desktop, so nothing tells you to use one.
        await expect(panel.getByText(/Pay opens your UPI app/)).toBeHidden();
    });
});
