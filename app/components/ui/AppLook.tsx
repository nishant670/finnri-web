import type { ReactNode } from "react";
import { Plus_Jakarta_Sans } from "next/font/google";
import { cn } from "@/app/lib/utils";

// The Android app's typeface, self-hosted at build time by next/font so the
// CSP's `font-src 'self'` covers it. `latin-ext` is the subset that carries ₹.
const appFont = Plus_Jakarta_Sans({ subsets: ["latin", "latin-ext"], variable: "--font-app-face", display: "swap" });

/**
 * The app's look (direction A, "Warm layers"): its colours, light and warm
 * dark, and its typeface. Wraps the signed-in app, sign in and split invites;
 * the public pages, the legal pages and the admin console stay outside it.
 * The colours live in `app/globals.css` under `.app-look`.
 *
 * `#app-portal` is where dialogs and sheets are drawn, so they wear the look
 * too (see `app/components/ui/Dialog.tsx`).
 */
export default function AppLook({ children, className }: { children: ReactNode; className?: string }) {
    return (
        <div className={cn(appFont.variable, "app-look", className)}>
            {children}
            <div id="app-portal" />
        </div>
    );
}

/** The browser chrome's colour around the app, for a layout's `viewport` export. */
export const APP_GROUND = { light: "#F6EDE8", dark: "#1A1513" } as const;
export const APP_BLOCK = { light: "#FFD9CB", dark: "#3B2319" } as const;

export function appViewport(tone: { light: string; dark: string }) {
    return {
        themeColor: [
            { media: "(prefers-color-scheme: light)", color: tone.light },
            { media: "(prefers-color-scheme: dark)", color: tone.dark },
        ],
        colorScheme: "light dark" as const,
        // Lets the page reach under the iPhone's notch and home bar; the app
        // pads itself back with env(safe-area-inset-*).
        viewportFit: "cover" as const,
    };
}
