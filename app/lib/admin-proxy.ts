// The server half of the admin console (SECC-1).
//
// `/api/admin/...` on this site is handed to `forwardAdminRequest`, which
// passes the call to the API's `/v1/admin/...` with the server-side static
// bearer and the admin session from the httpOnly cookie. Login and logout go
// to `/v1/auth/admin/login|logout` and set or clear that cookie.
//
// The proxy used to join the catch-all segments straight into the upstream
// URL. Next decodes each segment, so `/api/admin/..%2Fentries` arrived as the
// one segment `../entries`, and `fetch` resolved `/v1/admin/../entries` to
// `/v1/entries`, with the static bearer attached. Every segment is now checked
// against a narrow alphabet, and the built URL is checked to still be the one
// that was asked for.
//
// Kept free of `next/*` imports so `npm test` can exercise it under plain Node.

import { adminProxyResponseHeaders, ADMIN_CACHE_CONTROL } from "./admin-proxy-headers";
import { isSameOriginWrite } from "./user-proxy";

export const ADMIN_COOKIE = "finnri_admin_session";
export const ADMIN_MAX_AGE_SECONDS = 8 * 60 * 60;

/**
 * The methods the admin console sends (`app/lib/admin-api.ts`): reads, and
 * POST/PUT/PATCH writes. HEAD comes free with GET. The API's one admin DELETE
 * (`/v1/admin/releases/:id`) has no page on the web, so it stays unreachable
 * from here.
 */
export const ADMIN_PROXY_METHODS = ["GET", "HEAD", "POST", "PUT", "PATCH"] as const;

// Every admin path the console builds is made of ids, slugs and file names
// (`users/12`, `card-products/hdfc-millennia`, `plans/pass_monthly`,
// `export/users.csv`). Nothing else may form a segment: no slash or backslash
// (Next has already decoded `%2F`), no `%` (so a doubly encoded `%252F` or
// `%2E` is refused too), no spaces or control characters.
const SEGMENT_PATTERN = /^[A-Za-z0-9._-]{1,128}$/;

export function isAdminPathSegment(segment: string) {
    if (segment === "" || segment === "." || segment === "..") return false;
    if (segment.includes("/") || segment.includes("\\") || segment.includes("%")) return false;
    return SEGMENT_PATTERN.test(segment);
}

type AdminRoute = { pathname: string; kind: "login" | "logout" | "admin" };

/**
 * Where a set of segments may go upstream, or null if anywhere would be wrong.
 * `login` and `logout` alone are the only ways into `/v1/auth/admin/`; every
 * other path lands under `/v1/admin/`.
 */
export function adminRoute(segments: string[]): AdminRoute | null {
    if (!Array.isArray(segments) || segments.length === 0 || segments.length > 8) return null;
    if (!segments.every(isAdminPathSegment)) return null;
    if (segments.length === 1 && (segments[0] === "login" || segments[0] === "logout")) {
        return { pathname: `/v1/auth/admin/${segments[0]}`, kind: segments[0] };
    }
    return { pathname: `/v1/admin/${segments.join("/")}`, kind: "admin" };
}

/**
 * The upstream URL, or null. Built with the URL parser and then compared
 * with what was asked for, so a base or segment that the parser would
 * rewrite (dot segments, a stray `?` or `#`) can never send the bearer to a
 * different path or host.
 */
export function adminBackendURL(base: string, route: AdminRoute, search: string): string | null {
    let root: URL;
    try {
        root = new URL(base.replace(/\/$/, ""));
    } catch {
        return null;
    }
    // Rebuilding from the origin would quietly drop credentials in the base.
    if (root.username || root.password) return null;
    const prefix = root.pathname.replace(/\/$/, "");
    const expected = `${prefix}${route.pathname}`;
    let url: URL;
    try {
        url = new URL(`${root.origin}${expected}`);
    } catch {
        return null;
    }
    if (url.origin !== root.origin || url.pathname !== expected || url.search !== "" || url.hash !== "") return null;
    const underAdmin = url.pathname.startsWith(`${prefix}/v1/admin/`);
    const adminAuth = url.pathname === `${prefix}/v1/auth/admin/login` || url.pathname === `${prefix}/v1/auth/admin/logout`;
    if (!underAdmin && !adminAuth) return null;
    if (search) {
        if (!search.startsWith("?") || search.includes("#")) return null;
        url.search = search;
    }
    return url.toString();
}

export type AdminCookieOptions = {
    httpOnly: true;
    secure: boolean;
    sameSite: "strict";
    path: "/";
    maxAge: number;
};

export function adminCookieOptions(production: boolean, maxAge = ADMIN_MAX_AGE_SECONDS): AdminCookieOptions {
    return { httpOnly: true, secure: production, sameSite: "strict", path: "/", maxAge };
}

export type AdminProxyRequest = {
    method: string;
    /** This site's origin, for `isSameOriginWrite`. */
    selfOrigin: string;
    segments: string[];
    search: string;
    headers: Headers;
    body?: ArrayBuffer;
    /** The `ADMIN_COOKIE` value. */
    adminToken?: string;
    /** `API_AUTH_BEARER` (the API calls it `AUTH_BEARER`). */
    staticBearer?: string;
};

/** What the route should do with the admin cookie. */
export type AdminSessionChange = { set: string } | { clear: true } | null;

export type AdminProxyResult = {
    status: number;
    headers: Headers;
    body: BodyInit | null;
    session: AdminSessionChange;
};

type FetchLike = (url: string, init: RequestInit) => Promise<Response>;

// Request headers the browser may pass through; the bulk gift dialog sends an
// Idempotency-Key. Authorization, cookies and X-Admin-* never come from the
// browser.
const FORWARDED_REQUEST_HEADERS = ["content-type", "idempotency-key"];

function jsonResult(status: number, payload: unknown, extra?: Record<string, string>): AdminProxyResult {
    const headers = adminProxyResponseHeaders(new Headers());
    if (extra) for (const [name, value] of Object.entries(extra)) headers.set(name, value);
    return { status, headers, body: JSON.stringify(payload), session: null };
}

type Screened = { refused: AdminProxyResult } | { method: string; route: AdminRoute; target: string };

function screen(request: Omit<AdminProxyRequest, "body">, base: string): Screened {
    const method = request.method.toUpperCase();
    if (!(ADMIN_PROXY_METHODS as readonly string[]).includes(method)) {
        return { refused: jsonResult(405, { error: "method_not_allowed" }, { allow: ADMIN_PROXY_METHODS.join(", ") }) };
    }
    const route = adminRoute(request.segments);
    if (!route) return { refused: jsonResult(404, { error: "not_found" }) };
    if (route.kind !== "admin" && method !== "POST") return { refused: jsonResult(405, { error: "method_not_allowed" }, { allow: "POST" }) };
    if (!isSameOriginWrite(method, request.headers, request.selfOrigin)) return { refused: jsonResult(403, { error: "cross_origin_request" }) };
    const target = adminBackendURL(base, route, request.search);
    if (!target) return { refused: jsonResult(404, { error: "not_found" }) };
    return { method, route, target };
}

/**
 * The refusal for a request the proxy would never forward, or null. The route
 * asks this before reading the body, so a refused request is not buffered.
 */
export function refuseAdminRequest(request: Omit<AdminProxyRequest, "body">, base: string): AdminProxyResult | null {
    const screened = screen(request, base);
    return "refused" in screened ? screened.refused : null;
}

export async function forwardAdminRequest(request: AdminProxyRequest, base: string, fetchImpl: FetchLike): Promise<AdminProxyResult> {
    const screened = screen(request, base);
    if ("refused" in screened) return screened.refused;
    const { method, route, target } = screened;

    const headers = new Headers();
    for (const name of FORWARDED_REQUEST_HEADERS) {
        const value = request.headers.get(name);
        if (value) headers.set(name, value);
    }
    if (route.kind === "admin") {
        if (request.staticBearer) headers.set("Authorization", `Bearer ${request.staticBearer}`);
        if (request.adminToken) headers.set("X-Admin-Session", request.adminToken);
    } else if (request.adminToken) {
        headers.set("Authorization", `Bearer ${request.adminToken}`);
    }

    const init: RequestInit = { method, headers, cache: "no-store", redirect: "manual" };
    if (method !== "GET" && method !== "HEAD" && request.body) init.body = request.body;

    let upstream: Response;
    let bytes: ArrayBuffer;
    try {
        upstream = await fetchImpl(target, init);
        bytes = await upstream.arrayBuffer();
    } catch {
        return jsonResult(502, { error: "admin_backend_unavailable" });
    }

    if (route.kind === "login" && upstream.ok) {
        let parsed: unknown;
        try {
            parsed = JSON.parse(new TextDecoder().decode(bytes));
        } catch {
            return jsonResult(502, { error: "admin_backend_unavailable" });
        }
        if (parsed === null || typeof parsed !== "object" || Array.isArray(parsed)) return jsonResult(502, { error: "admin_backend_unavailable" });
        const payload = parsed as Record<string, unknown>;
        const token = typeof payload.token === "string" ? payload.token : "";
        delete payload.token;
        const headers = new Headers({ "content-type": "application/json", "cache-control": ADMIN_CACHE_CONTROL });
        return { status: upstream.status, headers, body: JSON.stringify(payload), session: token ? { set: token } : null };
    }

    const session: AdminSessionChange = route.kind === "logout" || upstream.status === 401 ? { clear: true } : null;
    return { status: upstream.status, headers: adminProxyResponseHeaders(upstream.headers), body: method === "HEAD" ? null : bytes, session };
}
