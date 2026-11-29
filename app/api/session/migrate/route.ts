import { NextRequest, NextResponse } from "next/server";
import { isSameOriginWrite, SESSION_COOKIE, sessionCookieOptions, verifyLegacyToken } from "@/app/lib/user-proxy";

// One-time move for browsers signed in before the session cookie existed: the
// page posts the token an older build left in localStorage, this checks it
// with the API and sets the httpOnly cookie, and the page deletes its copy.
// Remove once those sessions have aged out (180 days after release).

function apiBase() {
    return (process.env.API_URL || process.env.NEXT_PUBLIC_API_URL || "http://localhost:8080").replace(/\/$/, "");
}

export async function POST(request: NextRequest) {
    // Same-origin only: a cross-site form must not be able to plant a session.
    if (!isSameOriginWrite(request.method, request.headers, request.nextUrl.origin)) return NextResponse.json({ error: "forbidden" }, { status: 403 });
    let token = "";
    try {
        const body = (await request.json()) as { token?: unknown };
        token = typeof body.token === "string" ? body.token : "";
    } catch {
        token = "";
    }
    const result = await verifyLegacyToken(token, apiBase(), fetch);
    const response = new NextResponse(result.body, { status: result.status, headers: result.headers });
    if (result.session && "set" in result.session)
        response.cookies.set(SESSION_COOKIE, result.session.set, sessionCookieOptions(process.env.NODE_ENV === "production"));
    return response;
}
