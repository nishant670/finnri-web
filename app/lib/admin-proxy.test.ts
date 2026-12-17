import assert from "node:assert/strict";
import test from "node:test";
import { adminBackendURL, adminCookieOptions, adminRoute, forwardAdminRequest, isAdminPathSegment, refuseAdminRequest, type AdminProxyRequest } from "./admin-proxy";

const BASE = "https://api.example.test";
const SELF = "https://finnri.example.test";
const SAME_ORIGIN = { "Sec-Fetch-Site": "same-origin" };

type Call = { url: string; init: RequestInit };

function fakeFetch(status: number, body: unknown, headers: Record<string, string> = { "Content-Type": "application/json" }) {
    const calls: Call[] = [];
    const impl = async (url: string, init: RequestInit) => {
        calls.push({ url, init });
        return new Response(typeof body === "string" ? body : JSON.stringify(body), { status, headers });
    };
    return { calls, impl };
}

function request(overrides: Partial<AdminProxyRequest>): AdminProxyRequest {
    return { method: "GET", selfOrigin: SELF, segments: ["me"], search: "", headers: new Headers(), adminToken: "adm_session", staticBearer: "static_bearer", ...overrides };
}

function sentHeaders(call: Call) {
    return new Headers(call.init.headers);
}

function json(body: unknown) {
    return new TextEncoder().encode(JSON.stringify(body)).buffer as ArrayBuffer;
}

// What Next hands the route for a crafted URL: it splits on literal `/` and
// decodes each segment, so `..%2Fentries` is the single segment `../entries`.
const ESCAPES: string[][] = [
    ["..", "entries"],
    ["."],
    ["users", "..", "..", "entries"],
    ["../entries"],
    ["..%2Fentries"],
    ["x", "../../../health"],
    ["..\\..\\health"],
    ["%2e%2e", "user"],
    ["%2E%2E"],
    ["..%252Fentries"],
    ["users", ""],
    [""],
    ["users", "1?x=1"],
    ["users", "1#frag"],
    ["users", "1 2"],
    ["users", "1\n"],
    ["https:", "", "evil.example", "x"],
    ["@evil.example"],
    ["..", "auth", "admin", "register"],
    [],
];

test("a normal admin GET reaches /v1/admin with the static bearer and the session", async () => {
    const upstream = fakeFetch(200, { users: [] });
    const result = await forwardAdminRequest(request({ segments: ["users", "12", "ai-usage"], search: "?page_size=50" }), BASE, upstream.impl);
    assert.equal(result.status, 200);
    assert.equal(upstream.calls.length, 1);
    assert.equal(upstream.calls[0].url, `${BASE}/v1/admin/users/12/ai-usage?page_size=50`);
    assert.equal(upstream.calls[0].init.method, "GET");
    assert.equal(upstream.calls[0].init.redirect, "manual");
    const sent = sentHeaders(upstream.calls[0]);
    assert.equal(sent.get("authorization"), "Bearer static_bearer");
    assert.equal(sent.get("x-admin-session"), "adm_session");
    assert.equal(result.headers.get("cache-control"), "private, no-store");
    assert.equal(result.session, null);
});

test("a normal admin POST from this site goes through with its body and idempotency key", async () => {
    const upstream = fakeFetch(201, { granted: 3 });
    const body = json({ user_ids: [1, 2, 3], kind: "credits", credits: 50 });
    const result = await forwardAdminRequest(
        request({
            method: "POST",
            segments: ["gifts", "bulk"],
            headers: new Headers({ ...SAME_ORIGIN, "Content-Type": "application/json", "Idempotency-Key": "gift-123" }),
            body,
        }),
        BASE,
        upstream.impl,
    );
    assert.equal(result.status, 201);
    assert.equal(upstream.calls[0].url, `${BASE}/v1/admin/gifts/bulk`);
    assert.equal(upstream.calls[0].init.method, "POST");
    assert.equal(upstream.calls[0].init.body, body);
    const sent = sentHeaders(upstream.calls[0]);
    assert.equal(sent.get("content-type"), "application/json");
    assert.equal(sent.get("idempotency-key"), "gift-123");
    assert.equal(sent.get("authorization"), "Bearer static_bearer");
});

test("every path the console builds is accepted", () => {
    const paths = [
        "me",
        "overview",
        "users/12",
        "users/12/credits/adjustments",
        "users/12/passes/4/revoke",
        "users/12/test",
        "gifts/bulk",
        "ai/metrics/timeseries",
        "ai/model-pricing",
        "ai/abuse-blocks/9",
        "card-products/hdfc-millennia",
        "plans/pass_monthly",
        "billing/lifetime-quotes/3",
        "credit-requests",
        "credit-requests/5/approve",
        "credit-requests/5/decline",
        "card-products",
        "ai/abuse-blocks",
        "ai/limit-events",
        "credits/summary",
        "trials",
        "audience",
        "revenue",
        "subscriptions",
        "billing/lifetime-quotes",
        "health",
        "feedback/12/attachments/0",
        "analytics/feature-adoption",
        "audit-log",
        "admin-users",
        "export/users.csv",
        "export/ai-usage.csv",
        "export/subscriptions.csv",
    ];
    for (const path of paths) {
        const route = adminRoute(path.split("/"));
        assert.ok(route, path);
        assert.equal(adminBackendURL(BASE, route, ""), `${BASE}/v1/admin/${path}`);
    }
});

test("path tricks never leave /v1/admin and never reach the API", async () => {
    for (const segments of ESCAPES) {
        assert.equal(adminRoute(segments), null, JSON.stringify(segments));
        const upstream = fakeFetch(200, {});
        const result = await forwardAdminRequest(request({ segments }), BASE, upstream.impl);
        assert.equal(result.status, 404, JSON.stringify(segments));
        assert.equal(upstream.calls.length, 0, JSON.stringify(segments));
    }
});

test("segments are checked one by one", () => {
    for (const bad of ["", ".", "..", "a/b", "a\\b", "%2F", "%2f", "%5C", "%2E", "%2e%2e", "a%2Fb", "a b", "a?b", "a#b", "a;b", "é"]) {
        assert.equal(isAdminPathSegment(bad), false, bad);
    }
    for (const good of ["users", "12", "users.csv", "pass_monthly", "hdfc-millennia", "...x"]) {
        assert.equal(isAdminPathSegment(good), true, good);
    }
});

test("only login and logout alone go to /v1/auth/admin", () => {
    assert.equal(adminBackendURL(BASE, adminRoute(["login"])!, ""), `${BASE}/v1/auth/admin/login`);
    assert.equal(adminBackendURL(BASE, adminRoute(["logout"])!, ""), `${BASE}/v1/auth/admin/logout`);
    assert.equal(adminBackendURL(BASE, adminRoute(["login", "x"])!, ""), `${BASE}/v1/admin/login/x`);
    assert.equal(adminBackendURL(BASE, adminRoute(["users", "login"])!, ""), `${BASE}/v1/admin/users/login`);
    assert.equal(adminBackendURL(BASE, adminRoute(["auth", "admin", "register"])!, ""), `${BASE}/v1/admin/auth/admin/register`);
});

test("the built URL is refused if the parser would move it, even past the segment check", () => {
    // Second line of defence: routes the segment check would never produce.
    for (const pathname of ["/v1/admin/../entries", "/v1/admin/%2e%2e/entries", "/v1/admin/x/../../health", "/v1/entries", "/v1/auth/admin/register", "/v1/admin/me?x=1", "/v1/admin/me#x", "//evil.example/v1/admin/me"]) {
        assert.equal(adminBackendURL(BASE, { pathname, kind: "admin" }, ""), null, pathname);
    }
});

test("the built URL keeps the API's host and any base path", () => {
    assert.equal(adminBackendURL("https://api.example.test/", adminRoute(["me"])!, ""), "https://api.example.test/v1/admin/me");
    assert.equal(adminBackendURL("https://gw.example.test/finnri", adminRoute(["me"])!, ""), "https://gw.example.test/finnri/v1/admin/me");
    assert.equal(adminBackendURL("not a url", adminRoute(["me"])!, ""), null);
    assert.equal(adminBackendURL("https://user:secret@api.example.test", adminRoute(["me"])!, ""), null);
    assert.equal(adminBackendURL(BASE, adminRoute(["me"])!, "page=2"), null);
    assert.equal(adminBackendURL(BASE, adminRoute(["me"])!, "?a=1#x"), null);
    // A query cannot change the path, whatever it holds.
    assert.equal(adminBackendURL(BASE, adminRoute(["me"])!, "?next=/../../v1/entries"), `${BASE}/v1/admin/me?next=/../../v1/entries`);
});

test("methods the console does not use are refused", async () => {
    for (const method of ["DELETE", "OPTIONS", "TRACE", "CONNECT", "PROPFIND", "get "]) {
        const upstream = fakeFetch(200, {});
        const result = await forwardAdminRequest(request({ method, headers: new Headers(SAME_ORIGIN) }), BASE, upstream.impl);
        assert.equal(result.status, 405, method);
        assert.equal(result.headers.get("allow"), "GET, HEAD, POST, PUT, PATCH");
        assert.equal(upstream.calls.length, 0, method);
    }
    for (const method of ["GET", "HEAD", "POST", "PUT", "PATCH"]) {
        const upstream = fakeFetch(200, {});
        const result = await forwardAdminRequest(request({ method, headers: new Headers(SAME_ORIGIN) }), BASE, upstream.impl);
        assert.equal(result.status, 200, method);
        assert.equal(upstream.calls.length, 1, method);
    }
});

test("login and logout answer POST only", async () => {
    for (const segments of [["login"], ["logout"]]) {
        const upstream = fakeFetch(200, {});
        const result = await forwardAdminRequest(request({ method: "GET", segments }), BASE, upstream.impl);
        assert.equal(result.status, 405);
        assert.equal(upstream.calls.length, 0);
    }
});

test("a write from another origin is refused before it reaches the API", async () => {
    const cases: Record<string, string>[] = [
        { "Sec-Fetch-Site": "cross-site" },
        { "Sec-Fetch-Site": "same-site" },
        { "Sec-Fetch-Site": "none" },
        { Origin: "https://evil.example" },
        { Origin: "https://admin.finnri.example.test" },
        { Origin: "null" },
        // No Origin and no Sec-Fetch-Site: refused, as the user proxy does.
        {},
        // Sec-Fetch-Site wins when a browser sends both.
        { "Sec-Fetch-Site": "cross-site", Origin: SELF },
    ];
    for (const method of ["POST", "PUT", "PATCH"]) {
        for (const headers of cases) {
            for (const segments of [["users", "12", "credits", "adjustments"], ["login"], ["logout"]]) {
                if (segments.length === 1 && method !== "POST") continue;
                const upstream = fakeFetch(200, { token: "should-not-be-issued" });
                const result = await forwardAdminRequest(request({ method, segments, headers: new Headers(headers), body: json({}) }), BASE, upstream.impl);
                assert.equal(result.status, 403, `${method} ${segments.join("/")} ${JSON.stringify(headers)}`);
                assert.equal(upstream.calls.length, 0);
                assert.equal(result.session, null);
            }
        }
    }
});

test("a write from this origin passes on either signal", async () => {
    for (const headers of [{ "Sec-Fetch-Site": "same-origin" }, { Origin: SELF }] as Record<string, string>[]) {
        const upstream = fakeFetch(200, {});
        const result = await forwardAdminRequest(request({ method: "PATCH", segments: ["feedback", "3"], headers: new Headers(headers), body: json({ status: "done" }) }), BASE, upstream.impl);
        assert.equal(result.status, 200);
        assert.equal(upstream.calls[0].url, `${BASE}/v1/admin/feedback/3`);
    }
});

test("reads need no origin proof (the cookie is SameSite=Strict)", async () => {
    const upstream = fakeFetch(200, "id,email\n", { "Content-Type": "text/csv", "Content-Disposition": 'attachment; filename="users.csv"' });
    const result = await forwardAdminRequest(request({ segments: ["export", "users.csv"] }), BASE, upstream.impl);
    assert.equal(result.status, 200);
    assert.equal(result.headers.get("content-disposition"), 'attachment; filename="users.csv"');
});

test("only the content type and idempotency key are passed on from the browser", async () => {
    const upstream = fakeFetch(200, {});
    await forwardAdminRequest(
        request({
            method: "POST",
            segments: ["ai", "abuse-blocks"],
            headers: new Headers({
                ...SAME_ORIGIN,
                "Content-Type": "application/json",
                Authorization: "Bearer injected",
                "X-Admin-Session": "injected",
                "X-Admin-Token": "injected",
                "X-Forwarded-For": "1.2.3.4",
                Cookie: "finnri_admin_session=injected",
                Accept: "text/html",
            }),
            body: json({}),
        }),
        BASE,
        upstream.impl,
    );
    const sent = sentHeaders(upstream.calls[0]);
    assert.deepEqual([...sent.keys()].sort(), ["authorization", "content-type", "x-admin-session"]);
    assert.equal(sent.get("authorization"), "Bearer static_bearer");
    assert.equal(sent.get("x-admin-session"), "adm_session");
});

test("login sets the cookie and the token never reaches the page", async () => {
    const upstream = fakeFetch(200, { token: "adm_new", role: "owner", user: { id: 5 } });
    const result = await forwardAdminRequest(
        request({ method: "POST", segments: ["login"], headers: new Headers({ ...SAME_ORIGIN, "Content-Type": "application/json" }), body: json({ email: "a@b.test", pin: "1234" }), adminToken: undefined }),
        BASE,
        upstream.impl,
    );
    assert.equal(upstream.calls[0].url, `${BASE}/v1/auth/admin/login`);
    assert.equal(sentHeaders(upstream.calls[0]).get("authorization"), null, "login never carries the static bearer");
    assert.deepEqual(result.session, { set: "adm_new" });
    const payload = JSON.parse(String(result.body)) as Record<string, unknown>;
    assert.equal("token" in payload, false);
    assert.equal(payload.role, "owner");
    assert.equal(result.headers.get("cache-control"), "private, no-store");
});

test("logout carries the session as its bearer and clears the cookie", async () => {
    const upstream = fakeFetch(500, { error: "boom" });
    const result = await forwardAdminRequest(request({ method: "POST", segments: ["logout"], headers: new Headers(SAME_ORIGIN) }), BASE, upstream.impl);
    assert.equal(upstream.calls[0].url, `${BASE}/v1/auth/admin/logout`);
    assert.equal(sentHeaders(upstream.calls[0]).get("authorization"), "Bearer adm_session");
    assert.equal(sentHeaders(upstream.calls[0]).get("x-admin-session"), null);
    assert.deepEqual(result.session, { clear: true });
});

test("a 401 clears the cookie; other answers leave it", async () => {
    const expired = await forwardAdminRequest(request({}), BASE, fakeFetch(401, { error: "admin_unauthorized" }).impl);
    assert.deepEqual(expired.session, { clear: true });
    const forbidden = await forwardAdminRequest(request({}), BASE, fakeFetch(403, { error: "admin_access_denied" }).impl);
    assert.equal(forbidden.session, null);
});

test("an unreachable API answers 502", async () => {
    const result = await forwardAdminRequest(request({}), BASE, async () => {
        throw new Error("connect ECONNREFUSED");
    });
    assert.equal(result.status, 502);
    assert.equal(JSON.parse(String(result.body)).error, "admin_backend_unavailable");
});

test("the admin cookie stays httpOnly, SameSite=Strict, Secure in production, 8 hours", () => {
    assert.deepEqual(adminCookieOptions(true), { httpOnly: true, secure: true, sameSite: "strict", path: "/", maxAge: 8 * 60 * 60 });
    assert.equal(adminCookieOptions(false, 0).maxAge, 0);
    assert.equal(adminCookieOptions(false).secure, false);
});

test("a login answer that is not a JSON object is a 502, never a crash or a session", async () => {
    for (const body of ["null", "[1]", '"adm_new"', "42", "not json"]) {
        const result = await forwardAdminRequest(
            request({ method: "POST", segments: ["login"], headers: new Headers(SAME_ORIGIN), body: json({}) }),
            BASE,
            fakeFetch(200, body).impl,
        );
        assert.equal(result.status, 502, body);
        assert.equal(result.session, null, body);
    }
});

test("the route's early check refuses exactly what the proxy would refuse", async () => {
    const meta = (overrides: Partial<AdminProxyRequest>) => {
        const { body: _body, ...rest } = request(overrides);
        return rest;
    };
    assert.equal(refuseAdminRequest(meta({ segments: ["../entries"] }), BASE)?.status, 404);
    assert.equal(refuseAdminRequest(meta({ method: "DELETE", segments: ["releases", "1"] }), BASE)?.status, 405);
    assert.equal(refuseAdminRequest(meta({ method: "POST", segments: ["gifts", "bulk"], headers: new Headers({ Origin: "https://evil.example" }) }), BASE)?.status, 403);
    assert.equal(refuseAdminRequest(meta({ method: "GET", segments: ["login"] }), BASE)?.status, 405);
    assert.equal(refuseAdminRequest(meta({ method: "POST", segments: ["gifts", "bulk"], headers: new Headers(SAME_ORIGIN) }), BASE), null);
    assert.equal(refuseAdminRequest(meta({ segments: ["users", "12"] }), BASE), null);
});
