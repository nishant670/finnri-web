import { cookies } from "next/headers";
import { NextResponse } from "next/server";
import { PROFILE_COOKIE, readProfileCookie, SESSION_COOKIE } from "@/app/lib/user-proxy";

// The signed-in person's profile, for a page that has a session cookie and no
// saved profile of its own: a browser that cleared its storage, a Mac's Dock app (see
// PROFILE_COOKIE in app/lib/user-proxy.ts). It answers from this site's own
// cookies and never calls the API; without a session cookie it says nobody.

export async function GET() {
    const cookieStore = await cookies();
    const user = cookieStore.get(SESSION_COOKIE)?.value ? readProfileCookie(cookieStore.get(PROFILE_COOKIE)?.value) : null;
    return NextResponse.json({ user }, { headers: { "Cache-Control": "private, no-store" } });
}
