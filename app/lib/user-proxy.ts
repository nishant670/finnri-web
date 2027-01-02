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

/**
 * Who a guest is, kept where only this server reads it.
 *
 * A guest proves themselves with a device id and secret that the page keeps in
 * `localStorage`. Safari deletes that after seven days without a visit, so on
 * an iPhone a guest who joined a trip and came back a fortnight later was a new
 * guest, outside their own group and listed in it twice once they rejoined. A
 * cookie set by the server is not cleared that way.
 */
export const GUEST_COOKIE = "finnri_guest";

/**
 * The signed-in person's profile (name, email or phone, guest and PIN flags),
 * kept beside the session cookie.
 *
 * The page keeps the same profile in `localStorage` and treats its presence as
 * "signed in". A browser can keep the session cookie and lose that copy: Safari
 * clears a site's `localStorage` after a week without a visit and leaves
 * cookies the server set, and a Mac's "Add to Dock" copies Safari's cookies
 * into the new app and none of its storage. The session is alive there and the
 * page cannot tell. This cookie is how it finds out
 * (`GET /api/session/profile`, then `restoreSignedInUser` in
 * session-client.ts). It does not help an iPhone's Home Screen app, which gets
 * no cookies from Safari at all and starts signed out. It is not a credential: it opens nothing without the
 * session cookie, and the API's 401 still ends a session.
 */
export const PROFILE_COOKIE = "finnri_profile";

const PROFILE_FIELDS = ["id", "uuid", "username", "email", "phone", "is_guest", "has_pin", "biometrics_enabled", "created_at"] as const;
// A browser drops a cookie over about 4 KB, name and attributes included.
const PROFILE_COOKIE_MAX_LENGTH = 2400;

function toBase64URL(text: string) {
    let binary = "";
    for (const byte of new TextEncoder().encode(text)) binary += String.fromCharCode(byte);
    return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function fromBase64URL(value: string) {
    const binary = atob(value.replace(/-/g, "+").replace(/_/g, "/"));
    return new TextDecoder().decode(Uint8Array.from(binary, (char) => char.charCodeAt(0)));
}

/** The cookie's value for a sign-in answer's `user`, or null when there is nothing usable to keep. */
export function profileCookieValue(user: unknown): string | null {
    if (!user || typeof user !== "object") return null;
    const source = user as Record<string, unknown>;
    if (typeof source.id !== "number" || typeof source.uuid !== "string" || !source.uuid) return null;
    const kept: Record<string, string | number | boolean> = {};
    for (const field of PROFILE_FIELDS) {
        const value = source[field];
        if (typeof value === "string" || typeof value === "number" || typeof value === "boolean") kept[field] = value;
    }
    const encoded = toBase64URL(JSON.stringify(kept));
    return encoded.length <= PROFILE_COOKIE_MAX_LENGTH ? encoded : null;
}

/** The profile a cookie holds, or null for a missing, cut-off or hand-made value. */
export function readProfileCookie(value: string | undefined): Record<string, string | number | boolean> | null {
    if (!value || value.length > PROFILE_COOKIE_MAX_LENGTH || !/^[A-Za-z0-9_-]+$/.test(value)) return null;
    try {
        const parsed = JSON.parse(fromBase64URL(value)) as Record<string, unknown>;
        if (!parsed || typeof parsed !== "object" || typeof parsed.id !== "number" || typeof parsed.uuid !== "string" || !parsed.uuid) return null;
        const kept: Record<string, string | number | boolean> = {};
        for (const field of PROFILE_FIELDS) {
            const item = parsed[field];
            if (typeof item === "string" || typeof item === "number" || typeof item === "boolean") kept[field] = item;
        }
        return kept;
    } catch {
        return null;
    }
}

type GuestCredentials = { device_id: string; guest_secret: string };

const GUEST_COOKIE_PATTERN = /^([A-Za-z0-9_-]{1,128})\.([A-Za-z0-9_-]{32,128})$/;

export function readGuestCookie(value: string | undefined): GuestCredentials | null {
    const match = GUEST_COOKIE_PATTERN.exec(value || "");
    return match ? { device_id: match[1], guest_secret: match[2] } : null;
}

function guestCookieValue(credentials: GuestCredentials): string | null {
    const value = `${credentials.device_id}.${credentials.guest_secret}`;
    return GUEST_COOKIE_PATTERN.test(value) ? value : null;
}

function readGuestBody(body: ArrayBuffer | undefined): GuestCredentials | null {
    if (!body) return null;
    try {
        const parsed = JSON.parse(new TextDecoder().decode(body)) as Partial<GuestCredentials>;
        return typeof parsed.device_id === "string" && typeof parsed.guest_secret === "string" ? { device_id: parsed.device_id, guest_secret: parsed.guest_secret } : null;
    } catch {
        return null;
    }
}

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
 * The two writes whose answer carries the caller's own profile after it has
 * changed: a new name (`PUT /v1/user`), and joining a split group under a name
 * (`POST /v1/split/invites/<token>/accept`). The profile cookie follows them,
 * or a guest who joined as "Rohan" would come back, storage cleared, as
 * "Guest_59d8f84f". Named one by one on purpose: a `user` in any other answer
 * may be somebody else.
 */
export function answersWithOwnProfile(method: string, segments: string[]) {
    if (method === "PUT") return segments.length === 1 && segments[0] === "user";
    if (method === "POST") return segments.length === 4 && segments[0] === "split" && segments[1] === "invites" && segments[3] === "accept";
    return false;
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
    /** The `GUEST_COOKIE` value, read only when signing in as a guest. */
    guestCookie?: string;
    /**
     * The browser's address as the host saw it, and the secret shared with
     * the API (`WEB_PROXY_SECRET` on both). Every request here reaches the API
     * from this server's address, so without them the API would count all
     * web guests as one network for its guest-trial cap. Sent only together.
     */
    clientIP?: string;
    proxySecret?: string;
};

/** Tells the API a request came from the website (finnri-api `clientInfoFromRequest`). */
export const CLIENT_PLATFORM_HEADER = "x-finnri-platform";

/** The headers the API reads with `WEB_PROXY_SECRET` (finnri-api `guestTrialClientIP`). */
export const PROXY_CLIENT_IP_HEADER = "x-finnri-client-ip";
export const PROXY_SECRET_HEADER = "x-finnri-proxy-secret";

/**
 * The browser's address from the host's headers. Vercel sets `x-real-ip` and
 * the first `x-forwarded-for` entry itself, overwriting what a client sends.
 * Anything that isn't a plain IPv4 or IPv6 address is dropped.
 */
export function clientIPFromHeaders(headers: Headers): string | undefined {
    const candidate = (headers.get("x-real-ip") || headers.get("x-forwarded-for")?.split(",")[0] || "").trim();
    if (!candidate || candidate.length > 45) return undefined;
    return /^[0-9a-fA-F:.]+$/.test(candidate) && (candidate.includes(".") || candidate.includes(":")) ? candidate : undefined;
}

/** What the route should do with the cookie: set it, clear it, or leave it. */
export type SessionChange = { set: string } | { clear: true } | null;

export type ProxyResult = {
    status: number;
    headers: Headers;
    body: BodyInit | null;
    session: SessionChange;
    /** Present after a guest sign-in: keep these credentials, or drop refused ones. */
    guest?: SessionChange;
    /** The profile cookie (`PROFILE_COOKIE`): set with a new session, cleared with an ended one. */
    profile?: SessionChange;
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
    // The API records which app or browser each person uses (finnri-api
    // `recordUserClient`). From this server it would see no browser at all, so
    // say it's the website: friendly split reminders go only to people on an
    // app or site that can open them.
    headers.set(CLIENT_PLATFORM_HEADER, "web");
    if (request.proxySecret && request.clientIP) {
        headers.set(PROXY_CLIENT_IP_HEADER, request.clientIP);
        headers.set(PROXY_SECRET_HEADER, request.proxySecret);
    }

    const init: RequestInit = { method: request.method, headers, cache: "no-store", redirect: "manual" };
    if (request.method !== "GET" && request.method !== "HEAD" && request.body) init.body = request.body;

    // The cookie outlives the page's copy, so it decides which guest this is.
    let guest: GuestCredentials | null = null;
    if (path === "auth/guest") {
        guest = readGuestCookie(request.guestCookie) || readGuestBody(request.body);
        if (guest) init.body = JSON.stringify(guest);
    }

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
            const kept = guest && guestCookieValue(guest);
            // A new session is a new person as far as the profile goes: keep
            // theirs, or drop the last one's when this answer carries none.
            const profile = profileCookieValue(payload.user);
            return { status: upstream.status, headers: responseHeaders, body: JSON.stringify(payload), session: { set: token }, ...(kept ? { guest: { set: kept } } : {}), profile: profile ? { set: profile } : { clear: true } };
        }
    }

    let session: SessionChange = null;
    // Signing out ends the session here whatever the API says, so an outage
    // never leaves a browser signed in that its owner thinks is signed out.
    if (logout) session = { clear: true };
    else if (upstream.status === 401 && !signIn && request.sessionToken) session = { clear: true };

    // A changed profile is kept too. The answer itself goes back untouched.
    let changedProfile: string | null = null;
    if (upstream.ok && request.sessionToken && answersWithOwnProfile(request.method, segments) && (responseHeaders.get("content-type") || "").includes("json")) {
        try {
            changedProfile = profileCookieValue((JSON.parse(new TextDecoder().decode(bytes)) as Record<string, unknown> | null)?.user);
        } catch {
            changedProfile = null;
        }
    }
    // Refused credentials would be refused every time; let the page's own try next.
    const refusedGuest = guest !== null && upstream.status === 401 && request.guestCookie;
    return { status: upstream.status, headers: responseHeaders, body: request.method === "HEAD" ? null : bytes, session, ...(refusedGuest ? { guest: { clear: true as const } } : {}), ...(session && "clear" in session ? { profile: { clear: true as const } } : changedProfile ? { profile: { set: changedProfile } } : {}) };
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
