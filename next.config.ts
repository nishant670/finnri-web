import type { NextConfig } from "next";
import { buildContentSecurityPolicy } from "./app/lib/csp";

// The Content-Security-Policy is no longer a static header: it carries a
// fresh nonce per request, so proxy.ts sets it (policy in app/lib/csp.ts).
// Building it once here keeps a malformed NEXT_PUBLIC_* URL a build failure
// rather than a 500 on every page.
buildContentSecurityPolicy("AAAAAAAAAAAAAAAAAAAAAA==", process.env);

const securityHeaders = [
    { key: "Strict-Transport-Security", value: "max-age=63072000; includeSubDomains; preload" },
    { key: "X-Content-Type-Options", value: "nosniff" },
    { key: "X-Frame-Options", value: "DENY" },
    { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
    { key: "Permissions-Policy", value: "camera=(), geolocation=(), microphone=(), payment=(self \"https://checkout.razorpay.com\")" },
];

// Every Vercel deployment that is not production — staging.finnri.app and each
// per-branch preview — is a full copy of the site, and search engines must not
// list it beside the real one. A header rather than a robots.txt rule: a
// crawler has to be allowed to fetch a page to learn it may not index it.
const searchHeaders =
    process.env.VERCEL_ENV === "preview" ? [{ key: "X-Robots-Tag", value: "noindex, nofollow" }] : [];

const nextConfig: NextConfig = {
    poweredByHeader: false,
    productionBrowserSourceMaps: false,
    async headers() {
        return [{ source: "/:path*", headers: [...securityHeaders, ...searchHeaders] }];
    },
    async rewrites() {
        return [
            // The App Router will not route a segment beginning with a dot, and
            // Android insists on this exact path. See app/well-known/assetlinks.
            { source: "/.well-known/assetlinks.json", destination: "/well-known/assetlinks" },
            // Apple fetches the extensionless path declared by the app's
            // `applinks:finnri.app` entitlement.
            {
                source: "/.well-known/apple-app-site-association",
                destination: "/well-known/apple-app-site-association",
            },
        ];
    },
};

export default nextConfig;
