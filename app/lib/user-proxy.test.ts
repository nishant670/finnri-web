import assert from "node:assert/strict";
import test from "node:test";
import { clientIPFromHeaders, forwardUserRequest, isForwardablePath, profileCookieValue, readProfileCookie, sessionCookieOptions, verifyLegacyToken, type ProxyRequest } from "./user-proxy";

const BASE = "https://api.example.test";
const SELF = "https://finnri.example.test";

type Call = { url: string; init: RequestInit };

function fakeFetch(status: number, body: unknown, headers: Record<string, string> = { "Content-Type": "application/json" }) {
    const calls: Call[] = [];
    const impl = async (url: string, init: RequestInit) => {
        calls.push({ url, init });
        return new Response(typeof body === "string" ? body : JSON.stringify(body), { status, headers });
    };
    return { calls, impl };
}

function request(overrides: Partial<ProxyRequest>): ProxyRequest {
    return { method: "GET", selfOrigin: SELF, segments: ["entries"], search: "", headers: new Headers(), ...overrides };
}

function sentHeaders(call: Call) {
    return new Headers(call.init.headers);
}

test("the proxy attaches the session cookie as the bearer", async () => {
    const upstream = fakeFetch(200, { entries: [] });
    const result = await forwardUserRequest(request({ segments: ["entries"], search: "?page=2", sessionToken: "fnr_session" }), BASE, upstream.impl);
    assert.equal(result.status, 200);
    assert.equal(upstream.calls[0].url, `${BASE}/v1/entries?page=2`);
    assert.equal(sentHeaders(upstream.calls[0]).get("authorization"), "Bearer fnr_session");
    assert.equal(result.session, null);
    assert.equal(result.headers.get("cache-control"), "private, no-store");
});

test("a bearer the page sends is never forwarded", async () => {
    const upstream = fakeFetch(200, {});
    await forwardUserRequest(request({ headers: new Headers({ Authorization: "Bearer injected" }) }), BASE, upstream.impl);
    assert.equal(sentHeaders(upstream.calls[0]).get("authorization"), null);
});

test("a sign-in sets the cookie and the token never reaches the page", async () => {
    const upstream = fakeFetch(200, { token: "fnr_new", expires_at: "2027-01-01T00:00:00Z", user: { id: 1 } });
    const result = await forwardUserRequest(
        request({ method: "POST", segments: ["auth", "guest"], headers: new Headers({ "Sec-Fetch-Site": "same-origin", "Content-Type": "application/json" }), body: new TextEncoder().encode("{}").buffer }),
        BASE,
        upstream.impl,
    );
    assert.deepEqual(result.session, { set: "fnr_new" });
    const payload = JSON.parse(String(result.body)) as Record<string, unknown>;
    assert.equal("token" in payload, false);
    assert.deepEqual(payload.user, { id: 1 });
});

test("a guest's upgrade sign-in still carries the guest session as proof", async () => {
    const upstream = fakeFetch(200, { token: "fnr_account", user: { id: 1 } });
    await forwardUserRequest(request({ method: "POST", segments: ["auth", "google"], headers: new Headers({ "Sec-Fetch-Site": "same-origin" }), sessionToken: "fnr_guest" }), BASE, upstream.impl);
    assert.equal(sentHeaders(upstream.calls[0]).get("authorization"), "Bearer fnr_guest");
});

test("a 401 on a signed-in route clears the cookie", async () => {
    const upstream = fakeFetch(401, { error: "invalid_session" });
    const result = await forwardUserRequest(request({ sessionToken: "fnr_expired" }), BASE, upstream.impl);
    assert.equal(result.status, 401);
    assert.deepEqual(result.session, { clear: true });
});

test("a wrong PIN does not end the session", async () => {
    const upstream = fakeFetch(401, { error: "invalid_pin" });
    const result = await forwardUserRequest(request({ method: "POST", segments: ["auth", "login"], headers: new Headers({ "Sec-Fetch-Site": "same-origin" }), sessionToken: "fnr_guest" }), BASE, upstream.impl);
    assert.equal(result.session, null);
});

test("signing out clears the cookie even when the API is unhappy", async () => {
    const upstream = fakeFetch(500, { error: "failed_revoke_session" });
    const result = await forwardUserRequest(request({ method: "POST", segments: ["auth", "logout"], headers: new Headers({ "Sec-Fetch-Site": "same-origin" }), sessionToken: "fnr_session" }), BASE, upstream.impl);
    assert.deepEqual(result.session, { clear: true });
});

test("a write from another origin is refused before it reaches the API", async () => {
    const upstream = fakeFetch(200, {});
    const crossSite = await forwardUserRequest(request({ method: "POST", headers: new Headers({ "Sec-Fetch-Site": "same-site" }), sessionToken: "fnr_session" }), BASE, upstream.impl);
    const noHeaders = await forwardUserRequest(request({ method: "DELETE", sessionToken: "fnr_session" }), BASE, upstream.impl);
    const sameOrigin = await forwardUserRequest(request({ method: "POST", headers: new Headers({ Origin: SELF }), sessionToken: "fnr_session" }), BASE, upstream.impl);
    assert.equal(crossSite.status, 403);
    assert.equal(noHeaders.status, 403);
    assert.equal(sameOrigin.status, 200);
    assert.equal(upstream.calls.length, 1);
});

test("admin paths and path tricks never leave the proxy", () => {
    assert.equal(isForwardablePath(["admin", "users"]), false);
    assert.equal(isForwardablePath(["auth", "admin", "login"]), false);
    assert.equal(isForwardablePath([".."]), false);
    assert.equal(isForwardablePath(["entries", "..", "admin"]), false);
    assert.equal(isForwardablePath([]), false);
    assert.equal(isForwardablePath(["split", "bills", "12"]), true);
});

test("an unreachable API answers 502, not a dropped connection", async () => {
    const result = await forwardUserRequest(request({ sessionToken: "fnr_session" }), BASE, async () => { throw new Error("ECONNREFUSED"); });
    assert.equal(result.status, 502);
    assert.equal(JSON.parse(String(result.body)).error, "backend_unavailable");
    assert.equal(result.session, null);
});

test("the cookie is httpOnly, SameSite=Lax, Secure in production, and lives as long as the API's session wall", () => {
    const options = sessionCookieOptions(true);
    assert.equal(options.httpOnly, true);
    assert.equal(options.secure, true);
    assert.equal(options.sameSite, "lax");
    assert.equal(options.maxAge, 180 * 24 * 60 * 60);
});

test("a stored token is migrated only when the API accepts it", async () => {
    const accepted = fakeFetch(200, { unread_count: 0 });
    const ok = await verifyLegacyToken("fnr_old", BASE, accepted.impl);
    assert.deepEqual(ok.session, { set: "fnr_old" });
    assert.equal(sentHeaders(accepted.calls[0]).get("authorization"), "Bearer fnr_old");

    const refused = await verifyLegacyToken("fnr_dead", BASE, fakeFetch(401, {}).impl);
    assert.equal(refused.status, 401);
    assert.equal(refused.session, null);

    const down = await verifyLegacyToken("fnr_old", BASE, async () => { throw new Error("down"); });
    assert.equal(down.status, 502);
    assert.equal(down.session, null);
});

const SECRET = "a".repeat(64);
const guestSignIn = (body: unknown, guestCookie?: string) => request({
    method: "POST", segments: ["auth", "guest"], headers: new Headers({ "Sec-Fetch-Site": "same-origin" }),
    body: new TextEncoder().encode(JSON.stringify(body)).buffer as ArrayBuffer, guestCookie,
});

test("a guest's credentials are kept in the cookie after they sign in", async () => {
    const result = await forwardUserRequest(guestSignIn({ device_id: "web_1", guest_secret: SECRET }), BASE, fakeFetch(200, { token: "fnr_g", user: {} }).impl);
    assert.deepEqual(result.guest, { set: `web_1.${SECRET}` });
});

test("a guest whose browser storage was cleared is the same guest, by the cookie", async () => {
    const upstream = fakeFetch(200, { token: "fnr_g", user: {} });
    await forwardUserRequest(guestSignIn({ device_id: "web_new", guest_secret: "b".repeat(64) }, `web_1.${SECRET}`), BASE, upstream.impl);
    assert.deepEqual(JSON.parse(String(upstream.calls[0].init.body)), { device_id: "web_1", guest_secret: SECRET });
});

test("refused guest credentials are dropped, and a malformed cookie is ignored", async () => {
    const refused = await forwardUserRequest(guestSignIn({ device_id: "web_1", guest_secret: SECRET }, `web_1.${SECRET}`), BASE, fakeFetch(401, {}).impl);
    assert.deepEqual(refused.guest, { clear: true });
    const upstream = fakeFetch(200, { token: "fnr_g", user: {} });
    await forwardUserRequest(guestSignIn({ device_id: "web_1", guest_secret: SECRET }, "nonsense"), BASE, upstream.impl);
    assert.equal(JSON.parse(String(upstream.calls[0].init.body)).device_id, "web_1");
});

test("the browser's address goes to the API only with the shared secret", async () => {
    const withSecret = fakeFetch(200, {});
    await forwardUserRequest(request({ clientIP: "203.0.113.9", proxySecret: "s3cret" }), BASE, withSecret.impl);
    assert.equal(sentHeaders(withSecret.calls[0]).get("x-finnri-client-ip"), "203.0.113.9");
    assert.equal(sentHeaders(withSecret.calls[0]).get("x-finnri-proxy-secret"), "s3cret");

    const noSecret = fakeFetch(200, {});
    await forwardUserRequest(request({ clientIP: "203.0.113.9" }), BASE, noSecret.impl);
    assert.equal(sentHeaders(noSecret.calls[0]).get("x-finnri-client-ip"), null);
    assert.equal(sentHeaders(noSecret.calls[0]).get("x-finnri-proxy-secret"), null);
});

test("the API is told every request is from the website, whatever the page says", async () => {
    const upstream = fakeFetch(200, {});
    await forwardUserRequest(request({ headers: new Headers({ "X-Finnri-Platform": "android" }) }), BASE, upstream.impl);
    assert.equal(sentHeaders(upstream.calls[0]).get("x-finnri-platform"), "web");
});

test("a page can't send its own client address or secret", async () => {
    const upstream = fakeFetch(200, {});
    await forwardUserRequest(
        request({ headers: new Headers({ "X-Finnri-Client-IP": "198.51.100.1", "X-Finnri-Proxy-Secret": "guess" }) }),
        BASE,
        upstream.impl,
    );
    assert.equal(sentHeaders(upstream.calls[0]).get("x-finnri-client-ip"), null);
    assert.equal(sentHeaders(upstream.calls[0]).get("x-finnri-proxy-secret"), null);
});

test("the client address comes from the host's headers, and only an address", () => {
    assert.equal(clientIPFromHeaders(new Headers({ "x-real-ip": "203.0.113.5" })), "203.0.113.5");
    assert.equal(clientIPFromHeaders(new Headers({ "x-forwarded-for": "2401:4900::1, 10.0.0.1" })), "2401:4900::1");
    assert.equal(clientIPFromHeaders(new Headers({ "x-real-ip": "not an address" })), undefined);
    assert.equal(clientIPFromHeaders(new Headers()), undefined);
});

const SIGN_IN = { method: "POST", segments: ["auth", "guest"], headers: new Headers({ "Sec-Fetch-Site": "same-origin", "Content-Type": "application/json" }), body: new TextEncoder().encode("{}").buffer as ArrayBuffer };

test("a sign-in keeps the person's profile beside the session, for a browser that loses its storage", async () => {
    const user = { id: 7, uuid: "u-7", username: "Nishant", email: "nishant@example.com", is_guest: false, has_pin: true, biometrics_enabled: false };
    const result = await forwardUserRequest(request(SIGN_IN), BASE, fakeFetch(200, { token: "fnr_new", user }).impl);
    assert.ok(result.profile && "set" in result.profile);
    assert.deepEqual(readProfileCookie(result.profile.set), user);
    // What the cookie holds is the profile and nothing that opens a session.
    assert.equal(JSON.stringify(readProfileCookie(result.profile.set)).includes("fnr_new"), false);
});

test("the profile cookie keeps a name written in another script, and ₹", async () => {
    const value = profileCookieValue({ id: 1, uuid: "u-1", username: "निशांत ₹", is_guest: true });
    assert.ok(value && /^[A-Za-z0-9_-]+$/.test(value));
    assert.equal(readProfileCookie(value)?.username, "निशांत ₹");
});

test("a sign-in answer with no usable profile drops the last person's", async () => {
    const result = await forwardUserRequest(request(SIGN_IN), BASE, fakeFetch(200, { token: "fnr_new", user: { id: 1 } }).impl);
    assert.deepEqual(result.session, { set: "fnr_new" });
    assert.deepEqual(result.profile, { clear: true });
});

test("the profile goes when the session does: signing out, or the API's 401", async () => {
    const signedOut = await forwardUserRequest(request({ method: "POST", segments: ["auth", "logout"], headers: new Headers({ "Sec-Fetch-Site": "same-origin" }), sessionToken: "fnr_session" }), BASE, fakeFetch(500, {}).impl);
    assert.deepEqual(signedOut.profile, { clear: true });
    const expired = await forwardUserRequest(request({ sessionToken: "fnr_dead" }), BASE, fakeFetch(401, { error: "unauthorized" }).impl);
    assert.deepEqual(expired.profile, { clear: true });
    const fine = await forwardUserRequest(request({ sessionToken: "fnr_session" }), BASE, fakeFetch(200, {}).impl);
    assert.equal(fine.profile, undefined);
});

test("the kept profile follows a new name, and a guest who joins a group under one", async () => {
    const write = (method: string, segments: string[]) => request({ method, segments, headers: new Headers({ "Sec-Fetch-Site": "same-origin", "Content-Type": "application/json" }), body: new TextEncoder().encode("{}").buffer as ArrayBuffer, sessionToken: "fnr_session" });
    const user = { id: 7, uuid: "u-7", username: "Rohan", is_guest: true };

    const joined = await forwardUserRequest(write("POST", ["split", "invites", "Ab3_dE-f9GhIjK0lMnOpQr", "accept"]), BASE, fakeFetch(200, { group: { id: 42 }, user }).impl);
    assert.ok(joined.profile && "set" in joined.profile);
    assert.equal(readProfileCookie(joined.profile.set)?.username, "Rohan");
    // The page still gets the whole answer, and the session is left alone.
    assert.deepEqual(JSON.parse(new TextDecoder().decode(joined.body as ArrayBuffer)), { group: { id: 42 }, user });
    assert.equal(joined.session, null);

    const renamed = await forwardUserRequest(write("PUT", ["user"]), BASE, fakeFetch(200, { user: { ...user, username: "Rohan M" } }).impl);
    assert.ok(renamed.profile && "set" in renamed.profile);
    assert.equal(readProfileCookie(renamed.profile.set)?.username, "Rohan M");
});

test("a `user` in any other answer never becomes the kept profile", async () => {
    const someoneElse = { user: { id: 99, uuid: "u-99", username: "Somebody else" } };
    const write = (method: string, segments: string[], signedIn = true) => request({ method, segments, headers: new Headers({ "Sec-Fetch-Site": "same-origin" }), sessionToken: signedIn ? "fnr_session" : undefined });
    for (const [method, segments] of [["GET", ["user"]], ["POST", ["split", "friends"]], ["POST", ["split", "invites", "tok", "preview"]], ["PUT", ["user", "pin"]], ["GET", ["split", "invites", "tok", "accept"]]] as Array<[string, string[]]>) {
        const result = await forwardUserRequest(write(method, segments), BASE, fakeFetch(200, someoneElse).impl);
        assert.equal(result.profile, undefined, `${method} ${segments.join("/")}`);
    }
    // A refused join, a join with no name given, and a write with no session change nothing either.
    assert.equal((await forwardUserRequest(write("POST", ["split", "invites", "tok", "accept"]), BASE, fakeFetch(410, someoneElse).impl)).profile, undefined);
    assert.equal((await forwardUserRequest(write("POST", ["split", "invites", "tok", "accept"]), BASE, fakeFetch(200, { group: { id: 42 } }).impl)).profile, undefined);
    assert.equal((await forwardUserRequest(write("PUT", ["user"], false), BASE, fakeFetch(200, someoneElse).impl)).profile, undefined);
    assert.equal((await forwardUserRequest(write("PUT", ["user"]), BASE, fakeFetch(200, "not json").impl)).profile, undefined);
});

test("only the known profile fields are kept, and a hand-made cookie is ignored", () => {
    const value = profileCookieValue({ id: 3, uuid: "u-3", username: "Nishant", token: "fnr_leak", nested: { a: 1 } });
    assert.deepEqual(readProfileCookie(value ?? undefined), { id: 3, uuid: "u-3", username: "Nishant" });
    assert.equal(profileCookieValue(null), null);
    assert.equal(profileCookieValue({ uuid: "no-id" }), null);
    assert.equal(profileCookieValue({ id: 1, uuid: "u", username: "x".repeat(5000) }), null);
    assert.equal(readProfileCookie(undefined), null);
    assert.equal(readProfileCookie("not base64 json!"), null);
    assert.equal(readProfileCookie("bm90LWpzb24"), null);
    assert.equal(readProfileCookie(Buffer.from(JSON.stringify({ username: "no id" })).toString("base64url")), null);
});
