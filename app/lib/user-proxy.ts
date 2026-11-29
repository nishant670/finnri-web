// The server half of the web dashboard's sign-in (SEC-4).
//
// The user's API session token used to live in `localStorage`, where any
// script that ran on finnri.app could read it and send it elsewhere. Now it
// lives in an httpOnly cookie that only this server sees: the browser calls
// `/api/v1/...` on this origin, and the route in `app/api/v1/[...path]` hands
// the request to `forwardUserRequest`, which attaches the token as
// `Authorization: Bearer` and passes the call on to the API.
//
// Kept free of `next/*` imports so `npm test` can exercise it under plain Node.

import { adminProxyResponseHeaders } from "./admin-proxy-headers";

export const SESSION_COOKIE = "finnri_session";

/**
 * How long the browser keeps the cookie. The API is the authority on whether a
 * session is still good: it slides a session's expiry forward while it is used
 * (`renewedSessionExpiry` in finnri-api `internal/http/auth.go`) and never past
 * 180 days from sign-in. It does not tell the client about a renewal, so the
 * cookie is kept for that whole wall and an expired session is learnt from the
 * API's 401, which clears the cookie.
 */
export const SESSION_MAX_AGE_SECONDS = 180 * 24 * 60 * 60;

export type SessionCookieOptions = {
    httpOnly: true;
    secure: boolean;
    sameSite: "lax";
    path: "/";
    maxAge: number;
};

export function sessionCookieOptions(production: boolean, maxAge = SESSION_MAX_AGE_SECONDS): SessionCookieOptions {
    return { httpOnly: true, secure: production, sameSite: "lax", path: "/", maxAge };
}

// The routes that hand out a session. Their 401 is a wrong PIN or a refused
// Google token, not the end of a session, so it never clears the cookie.
const SIGN_IN_PATHS = new Set([
    "auth/guest",
    "auth/google",
    "auth/login",
    "auth/register",
    "auth/pin/reset",
    "auth/identify",
    "auth/otp/send",
    "auth/otp/verify",
]);

export function isSignInPath(path: string) {
    return SIGN_IN_PATHS.has(path);
}

/**
 * Paths this proxy refuses. Admin calls have their own proxy and their own
 * cookie (`app/api/admin/[...path]`); a user session must not reach them.
 * Anything with an empty, `.` or `..` segment is refused too, so the joined
 * path cannot climb out of `/v1/`.
 */
export function isForwardablePath(segments: string[]) {
    if (segments.length === 0) return false;
    if (segments.some((segment) => segment === "" || segment === "." || segment === ".." || segment.includes("/") || segment.includes("\\"))) return false;
    if (segments[0] === "admin") return false;
    if (segments[0] === "auth" && segments[1] === "admin") return false;
    return true;
}

export function userBackendURL(base: string, segments: string[], search: string) {
    const path = segments.map(encodeURIComponent).join("/");
    return `${base.replace(/\/$/, "")}/v1/${path}${search}`;
}

// Request headers the browser may pass through. Authorization is not among
// them: the bearer comes from the cookie and nowhere else.
const FORWARDED_REQUEST_HEADERS = ["content-type", "accept", "idempotency-key"];

/**
 * Whether a state-changing request came from this site's own pages.
 *
 * The bearer used to travel in a header page scripts set, which no other site
 * could make a browser send. A cookie is sent by the browser itself, and
 * SameSite=Lax still sends it from any `*.finnri.app` page (same site, not same
 * origin), so writes also have to prove they came from this origin.
 */
export function isSameOriginWrite(method: string, headers: Headers, selfOrigin: string) {
    if (method === "GET" || method === "HEAD") return true;
    const fetchSite = headers.get("sec-fetch-site");
    if (fetchSite) return fetchSite === "same-origin";
    return headers.get("origin") === selfOrigin;
}

export type ProxyRequest = {
    method: string;
    /** This site's origin, for `isSameOriginWrite`. */
    selfOrigin: string;
    segments: string[];
    search: string;
    headers: Headers;
    body?: ArrayBuffer;
    sessionToken?: string;
};

/** What the route should do with the cookie: set it, clear it, or leave it. */
export type SessionChange = { set: string } | { clear: true } | null;

export type ProxyResult = {
    status: number;
    headers: Headers;
    body: BodyInit | null;
    session: SessionChange;
};

type FetchLike = (url: string, init: RequestInit) => Promise<Response>;

function jsonResult(status: number, payload: unknown, session: SessionChange = null): ProxyResult {
    return { status, headers: adminProxyResponseHeaders(new Headers()), body: JSON.stringify(payload), session };
}

export async function forwardUserRequest(request: ProxyRequest, base: string, fetchImpl: FetchLike): Promise<ProxyResult> {
    const { segments } = request;
    if (!isForwardablePath(segments)) return jsonResult(404, { error: "not_found" });
    if (!isSameOriginWrite(request.method, request.headers, request.selfOrigin)) return jsonResult(403, { error: "cross_origin_request" });
    const path = segments.join("/");
    const signIn = isSignInPath(path);
    const logout = path === "auth/logout";

    const headers = new Headers();
    for (const name of FORWARDED_REQUEST_HEADERS) {
        const value = request.headers.get(name);
        if (value) headers.set(name, value);
    }
    // Sign-ins carry the current session too: when a guest saves the
    // workspace under Google or a PIN, the guest's own session is the API's
    // proof that this browser owns that guest (`readGuestUpgradeProof` in
    // finnri-api `internal/http/auth.go`).
    if (request.sessionToken) headers.set("Authorization", `Bearer ${request.sessionToken}`);

    const init: RequestInit = { method: request.method, headers, cache: "no-store", redirect: "manual" };
    if (request.method !== "GET" && request.method !== "HEAD" && request.body) init.body = request.body;

    let upstream: Response;
    try {
        upstream = await fetchImpl(userBackendURL(base, segments, request.search), init);
    } catch {
        return jsonResult(502, { error: "backend_unavailable" });
    }
    const bytes = await upstream.arrayBuffer();
    const responseHeaders = adminProxyResponseHeaders(upstream.headers);

    if (signIn && upstream.ok && (responseHeaders.get("content-type") || "").includes("json")) {
        let payload: Record<string, unknown> | null = null;
        try {
            payload = JSON.parse(new TextDecoder().decode(bytes)) as Record<string, unknown>;
        } catch {
            payload = null;
        }
        if (payload && typeof payload.token === "string" && payload.token) {
            const token = payload.token;
            delete payload.token;
            return { status: upstream.status, headers: responseHeaders, body: JSON.stringify(payload), session: { set: token } };
        }
    }

    let session: SessionChange = null;
    // Signing out ends the session here whatever the API says, so an outage
    // never leaves a browser signed in that its owner thinks is signed out.
    if (logout) session = { clear: true };
    else if (upstream.status === 401 && !signIn && request.sessionToken) session = { clear: true };
    return { status: upstream.status, headers: responseHeaders, body: request.method === "HEAD" ? null : bytes, session };
}

/**
 * One-time move of a token an older build left in `localStorage`. The token is
 * checked against the API before the cookie is set, so a dead token answers
 * 401 and the browser deletes it; an outage answers 502 and the browser keeps
 * it for the next load rather than signing its owner out.
 */
export async function verifyLegacyToken(token: string, base: string, fetchImpl: FetchLike): Promise<ProxyResult> {
    if (!token || token.length > 512 || /[\s\r\n]/.test(token)) return jsonResult(400, { error: "invalid_token" });
    let upstream: Response;
    try {
        upstream = await fetchImpl(userBackendURL(base, ["notifications", "unread-count"], ""), {
            method: "GET",
            headers: { Authorization: `Bearer ${token}`, Accept: "application/json" },
            cache: "no-store",
            redirect: "manual",
        });
    } catch {
        return jsonResult(502, { error: "backend_unavailable" });
    }
    if (upstream.ok) return jsonResult(200, { migrated: true }, { set: token });
    if (upstream.status === 401) return jsonResult(401, { error: "session_expired" });
    return jsonResult(502, { error: "backend_unavailable" });
}
