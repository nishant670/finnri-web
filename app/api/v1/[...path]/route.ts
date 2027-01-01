import { cookies } from "next/headers";
import { NextRequest, NextResponse } from "next/server";
import { clientIPFromHeaders, forwardUserRequest, GUEST_COOKIE, PROFILE_COOKIE, SESSION_COOKIE, sessionCookieOptions } from "@/app/lib/user-proxy";

// Every web-dashboard call to the API goes through here, so the session token
// stays in an httpOnly cookie and never reaches page scripts. The logic lives
// in app/lib/user-proxy.ts, where `npm test` covers it.

function apiBase() {
    return (process.env.API_URL || process.env.NEXT_PUBLIC_API_URL || "http://localhost:8080").replace(/\/$/, "");
}

async function handle(request: NextRequest, context: { params: Promise<{ path: string[] }> }) {
    const { path } = await context.params;
    const cookieStore = await cookies();
    const hasBody = request.method !== "GET" && request.method !== "HEAD";
    const result = await forwardUserRequest(
        {
            method: request.method,
            selfOrigin: request.nextUrl.origin,
            segments: path,
            search: request.nextUrl.search,
            headers: request.headers,
            body: hasBody ? await request.arrayBuffer() : undefined,
            sessionToken: cookieStore.get(SESSION_COOKIE)?.value,
            guestCookie: cookieStore.get(GUEST_COOKIE)?.value,
            clientIP: clientIPFromHeaders(request.headers),
            proxySecret: process.env.WEB_PROXY_SECRET?.trim() || undefined,
        },
        apiBase(),
        fetch,
    );
    const response = new NextResponse(result.body, { status: result.status, headers: result.headers });
    const production = process.env.NODE_ENV === "production";
    if (result.session && "set" in result.session) response.cookies.set(SESSION_COOKIE, result.session.set, sessionCookieOptions(production));
    if (result.session && "clear" in result.session) response.cookies.set(SESSION_COOKIE, "", sessionCookieOptions(production, 0));
    if (result.guest && "set" in result.guest) response.cookies.set(GUEST_COOKIE, result.guest.set, sessionCookieOptions(production));
    if (result.guest && "clear" in result.guest) response.cookies.set(GUEST_COOKIE, "", sessionCookieOptions(production, 0));
    if (result.profile && "set" in result.profile) response.cookies.set(PROFILE_COOKIE, result.profile.set, sessionCookieOptions(production));
    if (result.profile && "clear" in result.profile) response.cookies.set(PROFILE_COOKIE, "", sessionCookieOptions(production, 0));
    return response;
}

export const GET = handle;
export const POST = handle;
export const PUT = handle;
export const PATCH = handle;
export const DELETE = handle;
