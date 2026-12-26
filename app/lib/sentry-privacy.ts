type SentryEventLike = {
    request?: {
        data?: unknown;
        url?: string;
        query_string?: unknown;
        cookies?: unknown;
        headers?: unknown;
    };
    message?: string;
    exception?: { values?: { value?: string }[] };
    extra?: Record<string, unknown>;
    contexts?: Record<string, unknown>;
};

type SentryBreadcrumbLike = {
    category?: string;
    message?: string;
    data?: Record<string, unknown>;
};

const SENSITIVE_KEYS = [
    "amount",
    "title",
    "note",
    "notes",
    "merchant",
    "identifier",
    "phone",
    "email",
    "token",
    "claim_token",
    "otp",
    "pin",
    "transcript",
];

/**
 * Takes what a person typed or logged out of free text: an error message or an
 * address can carry a search, an amount, a phone number or an invite token.
 * The app's `lib/crash-reporting.ts` has the same rules.
 */
export function scrubSentryText(text: string): string {
    return text
        // One token in 200 has no digit, so the rule for ids below would miss it.
        .replace(/(\/(?:invite\/split|settle)\/)[^\s/?#"']+/g, "$1[id]")
        .replace(/((?:https?:\/\/|\/)[^\s?#"']*)[?#][^\s"']*/g, "$1")
        .replace(/\/(?=[A-Za-z_-]*\d)[A-Za-z0-9_-]{12,}/g, "/[id]")
        .replace(/[\w.+-]+@[\w-]+(?:\.[\w-]+)*/g, "[contact]")
        .replace(/(?:₹|\bRs\.?|\bINR)\s*[\d,]+(?:\.\d+)?/gi, "[amount]")
        .replace(/\+?\d[\d ]{8,}\d/g, "[number]");
}

export function redactSentryValues(input: unknown): unknown {
    if (typeof input === "string") return scrubSentryText(input);
    if (Array.isArray(input)) return input.map(redactSentryValues);
    if (input && typeof input === "object") {
        return Object.fromEntries(
            Object.entries(input as Record<string, unknown>).map(([key, value]) => [
                key,
                SENSITIVE_KEYS.some((sensitive) => key.toLowerCase().includes(sensitive))
                    ? "[redacted]"
                    : redactSentryValues(value),
            ]),
        );
    }
    return input;
}

export function sanitizeSentryEvent<T extends SentryEventLike>(event: T): T {
    if (event.request) {
        if (event.request.data) event.request.data = redactSentryValues(event.request.data);
        event.request.url = undefined;
        event.request.query_string = undefined;
        event.request.cookies = undefined;
        event.request.headers = undefined;
    }
    if (event.message) event.message = scrubSentryText(event.message);
    for (const exception of event.exception?.values ?? []) {
        if (exception.value) exception.value = scrubSentryText(exception.value);
    }
    if (event.extra) event.extra = redactSentryValues(event.extra) as Record<string, unknown>;
    if (event.contexts) event.contexts = redactSentryValues(event.contexts) as Record<string, unknown>;
    return event;
}

export function sanitizeSentryBreadcrumb<T extends SentryBreadcrumbLike>(breadcrumb: T): T | null {
    // A click is recorded with the element's label, which can be a bill's title.
    if (breadcrumb.category === "console" || breadcrumb.category?.startsWith("ui.")) return null;
    if (breadcrumb.message) breadcrumb.message = scrubSentryText(breadcrumb.message);
    if (breadcrumb.data) breadcrumb.data = redactSentryValues(breadcrumb.data) as Record<string, unknown>;
    return breadcrumb;
}

/** Staging and preview copies are production builds too, so the address decides. */
export function siteEnvironment(hostname: string): string {
    if (hostname === "finnri.app" || hostname === "www.finnri.app") return "production";
    if (hostname === "localhost" || hostname === "127.0.0.1") return "development";
    return "staging";
}
