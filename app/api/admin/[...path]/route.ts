import { cookies } from "next/headers";
import { NextRequest, NextResponse } from "next/server";
import { ADMIN_COOKIE, adminCookieOptions, forwardAdminRequest, refuseAdminRequest, type AdminProxyResult } from "@/app/lib/admin-proxy";

// Every admin console call to the API goes through here. The path, method and
// origin guards live in app/lib/admin-proxy.ts, where `npm test` covers them.

function apiBase() {
    return (process.env.API_URL || process.env.NEXT_PUBLIC_API_URL || "http://localhost:8080").replace(/\/$/, "");
}

function toResponse(result: AdminProxyResult) {
    const response = new NextResponse(result.body, { status: result.status, headers: result.headers });
    const production = process.env.NODE_ENV === "production";
    if (result.session && "set" in result.session) response.cookies.set(ADMIN_COOKIE, result.session.set, adminCookieOptions(production));
    if (result.session && "clear" in result.session) response.cookies.set(ADMIN_COOKIE, "", adminCookieOptions(production, 0));
    return response;
}

async function proxy(request: NextRequest, context: { params: Promise<{ path: string[] }> }) {
    const { path } = await context.params;
    const cookieStore = await cookies();
    const base = apiBase();
    const meta = {
        method: request.method,
        selfOrigin: request.nextUrl.origin,
        segments: path,
        search: request.nextUrl.search,
        headers: request.headers,
        adminToken: cookieStore.get(ADMIN_COOKIE)?.value,
        staticBearer: process.env.API_AUTH_BEARER || process.env.AUTH_BEARER,
    };
    // Refused before the body is read, so a refused request is never buffered.
    const refused = refuseAdminRequest(meta, base);
    if (refused) return toResponse(refused);
    const hasBody = request.method !== "GET" && request.method !== "HEAD";
    const body = hasBody ? await request.arrayBuffer() : undefined;
    return toResponse(await forwardAdminRequest({ ...meta, body }, base, fetch));
}

// DELETE is left out on purpose: the console never sends one (see
// ADMIN_PROXY_METHODS), so Next answers it with 405.
export const GET = proxy;
export const POST = proxy;
export const PUT = proxy;
export const PATCH = proxy;
