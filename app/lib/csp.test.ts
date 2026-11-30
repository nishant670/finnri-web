import assert from "node:assert/strict";
import test from "node:test";
import { buildContentSecurityPolicy, createNonce } from "./csp";

function directive(policy: string, name: string) {
    return policy.split(";").map((part) => part.trim()).find((part) => part.startsWith(`${name} `)) ?? "";
}

const PRODUCTION = { NODE_ENV: "production", NEXT_PUBLIC_API_URL: "https://api.finnri.app", NEXT_PUBLIC_PLAUSIBLE_SCRIPT_URL: "https://plausible.io/js/pa-x.js" };

test("script-src carries the request's nonce and no 'unsafe-inline'", () => {
    const nonce = createNonce();
    const scripts = directive(buildContentSecurityPolicy(nonce, PRODUCTION), "script-src");
    assert.ok(scripts.includes(`'nonce-${nonce}'`));
    assert.equal(scripts.includes("'unsafe-inline'"), false);
    assert.equal(scripts.includes("'unsafe-eval'"), false);
});

test("Google sign-in, Razorpay and analytics stay allowed", () => {
    const policy = buildContentSecurityPolicy(createNonce(), PRODUCTION);
    const scripts = directive(policy, "script-src");
    for (const origin of ["https://accounts.google.com", "https://checkout.razorpay.com", "https://cdn.razorpay.com", "https://plausible.io"]) assert.ok(scripts.includes(origin), origin);
    assert.ok(directive(policy, "frame-src").includes("https://*.razorpay.com"));
    assert.ok(directive(policy, "connect-src").includes("https://plausible.io"));
});

test("styles keep 'unsafe-inline' on purpose", () => {
    assert.ok(directive(buildContentSecurityPolicy(createNonce(), PRODUCTION), "style-src").includes("'unsafe-inline'"));
});

test("every request gets a different nonce", () => {
    const nonces = new Set(Array.from({ length: 50 }, () => createNonce()));
    assert.equal(nonces.size, 50);
    for (const nonce of nonces) assert.match(nonce, /^[A-Za-z0-9+/]{22}==$/);
});

test("development keeps 'unsafe-eval' for next dev and still no 'unsafe-inline'", () => {
    const scripts = directive(buildContentSecurityPolicy(createNonce(), { NODE_ENV: "development" }), "script-src");
    assert.ok(scripts.includes("'unsafe-eval'"));
    assert.equal(scripts.includes("'unsafe-inline'"), false);
});

test("a malformed nonce is refused rather than written into the header", () => {
    assert.throws(() => buildContentSecurityPolicy("abc'; script-src *", PRODUCTION));
});

test("no static header still allows inline scripts", async () => {
    const { readFile } = await import("node:fs/promises");
    const config = await readFile("next.config.ts", "utf8");
    assert.doesNotMatch(config, /script-src[^"`]*'unsafe-inline'/);
    assert.doesNotMatch(config, /key: "Content-Security-Policy"/);
});
