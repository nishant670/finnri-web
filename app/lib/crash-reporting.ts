import * as Sentry from "@sentry/nextjs";
import { sanitizeSentryBreadcrumb, sanitizeSentryEvent, siteEnvironment } from "./sentry-privacy";

const dsn = process.env.NEXT_PUBLIC_SENTRY_DSN?.trim() ?? "";

export const isBrowserCrashReportingConfigured = dsn.length > 0;

// The free plan takes 5,000 errors a month across the app, API and website. A
// page that fails in a loop must not spend it from one browser.
const MAX_REPORTS_PER_PAGE = 10;

export function initBrowserCrashReporting() {
    if (!isBrowserCrashReportingConfigured) return;

    let reports = 0;
    Sentry.init({
        dsn,
        environment: process.env.NEXT_PUBLIC_SENTRY_ENVIRONMENT?.trim() || siteEnvironment(window.location.hostname),
        tracesSampleRate: 0,
        replaysSessionSampleRate: 0,
        replaysOnErrorSampleRate: 0,
        sendDefaultPii: false,
        // Its "session" ping goes out on every page view; the privacy page
        // promises a report only when something fails.
        integrations: (defaults) => defaults.filter(({ name }) => name !== "BrowserSession"),
        // Being offline or leaving the page is not a bug to fix.
        ignoreErrors: ["Failed to fetch", "Load failed", "NetworkError", "AbortError"],
        // Browser extensions break in the page's name; only our own code counts.
        denyUrls: [/^chrome-extension:\/\//, /^moz-extension:\/\//, /^safari-(web-)?extension:\/\//],
        beforeSend(event) {
            if (reports >= MAX_REPORTS_PER_PAGE) return null;
            reports += 1;
            return sanitizeSentryEvent(event);
        },
        beforeBreadcrumb: sanitizeSentryBreadcrumb,
    });
}

export function reportBrowserError(error: unknown) {
    if (!isBrowserCrashReportingConfigured) return;
    Sentry.captureException(error);
}
