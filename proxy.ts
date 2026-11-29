import { NextRequest, NextResponse } from "next/server";
import { buildContentSecurityPolicy, createNonce } from "@/app/lib/csp";

// Next.js 16's request proxy (the file once called middleware.ts). It gives
// every page its own CSP nonce; see app/lib/csp.ts for the policy itself.
//
// Next.js reads the nonce back out of the request's CSP header while it
// renders and stamps its own inline scripts with it; `app/layout.tsx` reads
// `x-nonce` for the snippets it writes itself. That is why every page is now
// rendered per request: a page prerendered at build time has no request to
// take a nonce from, and its inline scripts would be blocked.
export function proxy(request: NextRequest) {
    const nonce = createNonce();
    const policy = buildContentSecurityPolicy(nonce, process.env);

    const requestHeaders = new Headers(request.headers);
    requestHeaders.set("x-nonce", nonce);
    requestHeaders.set("Content-Security-Policy", policy);

    const response = NextResponse.next({ request: { headers: requestHeaders } });
    response.headers.set("Content-Security-Policy", policy);
    return response;
}

export const config = {
    matcher: [
        {
            // Pages only. API routes answer JSON or files, and build assets are
            // never documents.
            source: "/((?!api/|_next/static|_next/image|favicon.ico|.*\\.(?:png|jpg|jpeg|svg|ico|webp|webmanifest|txt|xml|json)$).*)",
            missing: [
                { type: "header", key: "next-router-prefetch" },
                { type: "header", key: "purpose", value: "prefetch" },
            ],
        },
    ],
};
