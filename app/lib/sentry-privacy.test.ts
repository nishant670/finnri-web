import assert from "node:assert/strict";
import test from "node:test";
import { sanitizeSentryBreadcrumb, sanitizeSentryEvent, scrubSentryText, siteEnvironment } from "./sentry-privacy";

test("Sentry events redact finance and identity fields while keeping useful context", () => {
    const event = sanitizeSentryEvent({
        request: {
            url: "https://finnri.app/invite/secret-token?email=someone@example.com",
            query_string: "email=someone@example.com",
            cookies: "session=secret",
            headers: { authorization: "Bearer secret" },
            data: { amount: 2499, merchant: "Blue Tokai", screen: "transactions" },
        },
        extra: {
            note: "coffee with Priya",
            nested: { pin: "1234", accountIdentifier: "4111", harmless: "ok" },
        },
        contexts: { entry: { email: "someone@example.com", kind: "expense" } },
    });

    assert.deepEqual(event.request.data, { amount: "[redacted]", merchant: "[redacted]", screen: "transactions" });
    assert.equal(event.request.url, undefined);
    assert.equal(event.request.query_string, undefined);
    assert.equal(event.request.cookies, undefined);
    assert.equal(event.request.headers, undefined);
    assert.deepEqual(event.extra, {
        note: "[redacted]",
        nested: { pin: "[redacted]", accountIdentifier: "[redacted]", harmless: "ok" },
    });
    assert.deepEqual(event.contexts, { entry: { email: "[redacted]", kind: "expense" } });
});

test("Sentry drops console breadcrumbs and redacts the rest", () => {
    assert.equal(sanitizeSentryBreadcrumb({ category: "console", data: { amount: 2499 } }), null);
    assert.deepEqual(
        sanitizeSentryBreadcrumb({ category: "navigation", data: { token: "secret", screen: "home" } }),
        { category: "navigation", data: { token: "[redacted]", screen: "home" } },
    );
});

test("Searches, invite tokens, amounts and contacts are taken out of text", () => {
    assert.equal(scrubSentryText("GET https://api.finnri.app/v1/entries?q=zomato failed"), "GET https://api.finnri.app/v1/entries failed");
    assert.equal(scrubSentryText("/invite/split/aB3dE5fG7hJ9kL1m"), "/invite/split/[id]");
    assert.equal(scrubSentryText("saved ₹2,499.50 for priya@okhdfc"), "saved [amount] for [contact]");
    const event = sanitizeSentryEvent({ message: "Rs 500 lost", exception: { values: [{ value: "bad ₹1,200" }] } });
    assert.equal(event.message, "[amount] lost");
    assert.equal(event.exception.values[0].value, "bad [amount]");
    assert.deepEqual(
        sanitizeSentryBreadcrumb({ category: "navigation", data: { to: "/dashboard/transactions?q=rent" } }),
        { category: "navigation", data: { to: "/dashboard/transactions" } },
    );
});

test("Staging never reports as production", () => {
    assert.equal(siteEnvironment("finnri.app"), "production");
    assert.equal(siteEnvironment("staging.finnri.app"), "staging");
    assert.equal(siteEnvironment("finnri-web-git-x.vercel.app"), "staging");
    assert.equal(siteEnvironment("localhost"), "development");
});

test("Clicks are dropped, and an invite or settle token needs no digit to be removed", () => {
    assert.equal(sanitizeSentryBreadcrumb({ category: "ui.click", message: 'button[aria-label="Dinner with Priya, bill details"]' }), null);
    assert.equal(scrubSentryText("/invite/split/aBcDeFgHiJkLmNoP failed"), "/invite/split/[id] failed");
    assert.equal(scrubSentryText("https://finnri.app/settle/aBcDeFgHiJkLmNoP"), "https://finnri.app/settle/[id]");
});
