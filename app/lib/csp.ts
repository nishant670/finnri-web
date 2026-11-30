// The site's Content-Security-Policy, built once per request by `proxy.ts`
// with a fresh nonce (SEC-4).
//
// `script-src` used to allow 'unsafe-inline', so any injected <script> ran.
// Now an inline script runs only when it carries this request's nonce: Next.js
// stamps its own inline scripts with it (it reads the nonce back out of the
// request's CSP header), and `app/layout.tsx` stamps the theme and Plausible
// snippets. External scripts are still allowed by origin.
//
// No 'strict-dynamic': with it the browser ignores the origin list, and the
// Google and Razorpay scripts that our bundles inject by origin
// (`GoogleSignInButton.tsx`, `billing.ts`) plus the scripts Razorpay's
// checkout.js loads in turn would then depend on trust propagation instead of
// the list we can read here.
//
// `style-src` keeps 'unsafe-inline' on purpose: React `style={...}` props,
// Google's button and Razorpay's sheet all write inline styles, and an
// injected style cannot read the session cookie or run code.
//
// Kept free of `next/*` imports so `npm test` can exercise it under plain Node.

export type CspEnv = {
    NODE_ENV?: string;
    NEXT_PUBLIC_API_URL?: string;
    NEXT_PUBLIC_SENTRY_DSN?: string;
    NEXT_PUBLIC_PLAUSIBLE_SCRIPT_URL?: string;
};

function apiOrigin(env: CspEnv) {
    try {
        return new URL(env.NEXT_PUBLIC_API_URL || "http://localhost:8080").origin;
    } catch {
        throw new Error("NEXT_PUBLIC_API_URL must be an absolute URL");
    }
}

function optionalSentryOrigin(env: CspEnv) {
    const dsn = env.NEXT_PUBLIC_SENTRY_DSN?.trim();
    if (!dsn) return "";
    try {
        return new URL(dsn).origin;
    } catch {
        throw new Error("NEXT_PUBLIC_SENTRY_DSN must be an absolute URL");
    }
}

function optionalAnalyticsOrigins(env: CspEnv) {
    const scriptURL = env.NEXT_PUBLIC_PLAUSIBLE_SCRIPT_URL?.trim();
    if (!scriptURL) return { script: "", connect: "" };
    try {
        return { script: new URL(scriptURL).origin, connect: "https://plausible.io" };
    } catch {
        throw new Error("NEXT_PUBLIC_PLAUSIBLE_SCRIPT_URL must be an absolute URL");
    }
}

/** 128 random bits, base64. Must be fresh for every response. */
export function createNonce(random: Pick<Crypto, "getRandomValues"> = crypto) {
    const bytes = random.getRandomValues(new Uint8Array(16));
    let binary = "";
    for (const byte of bytes) binary += String.fromCharCode(byte);
    return btoa(binary);
}

export function buildContentSecurityPolicy(nonce: string, env: CspEnv): string {
    if (!/^[A-Za-z0-9+/=]{16,}$/.test(nonce)) throw new Error("CSP nonce must be base64");
    const production = env.NODE_ENV === "production";
    const analytics = optionalAnalyticsOrigins(env);
    const join = (parts: string[]) => parts.filter(Boolean).join(" ");
    return [
        "default-src 'self'",
        "base-uri 'self'",
        "form-action 'self'",
        "frame-ancestors 'none'",
        "object-src 'none'",
        // checkout.razorpay.com serves checkout.js, which then loads its risk-detection
        // bundle from cdn.razorpay.com. Blocking that second script does not raise a
        // visible error on the pay page — it degrades the fraud signal Razorpay scores
        // the transaction with, so the failure arrives later as a decline.
        // `next dev` evaluates its modules and React Refresh runtime as strings, so
        // without 'unsafe-eval' the dev server renders a page whose script never
        // runs. Development only — a production build needs no eval.
        join([
            "script-src 'self'",
            `'nonce-${nonce}'`,
            production ? "" : "'unsafe-eval'",
            analytics.script,
            "https://accounts.google.com https://checkout.razorpay.com https://cdn.razorpay.com",
        ]),
        "style-src 'self' 'unsafe-inline' https://accounts.google.com https://*.razorpay.com",
        // Razorpay renders bank, card-network and UPI-app artwork from its CDN, and
        // the checkout sheet draws part of itself in this document rather than only
        // inside its iframe.
        "img-src 'self' data: blob: https://*.googleusercontent.com https://*.gstatic.com https://*.razorpay.com",
        "font-src 'self' data: https://*.razorpay.com",
        // The API origin stays listed although the dashboard now reaches it
        // through `/api/v1` on this origin: removing it is a separate change
        // once nothing in the browser calls it directly.
        join(["connect-src 'self'", apiOrigin(env), optionalSentryOrigin(env), analytics.connect, "https://accounts.google.com https://*.razorpay.com"]),
        "frame-src https://accounts.google.com https://*.razorpay.com",
        "media-src 'self' blob:",
        "worker-src 'self' blob:",
        ...(production ? ["upgrade-insecure-requests"] : []),
    ].join("; ");
}
