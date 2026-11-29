import type { Metadata } from "next";
import { headers } from "next/headers";
import { Bricolage_Grotesque, Inter } from "next/font/google";
import "./globals.css";
import { SITE_URL } from "./lib/site";
import AnalyticsRouteTracker from "./components/analytics/AnalyticsRouteTracker";

export const metadata: Metadata = {
  metadataBase: new URL(SITE_URL),
  title: "Finnri | Financial insights and planning tools",
  description: "Understand your spending, review recurring patterns, and plan with Finnri’s dashboard.",
  manifest: "/manifest.webmanifest",
  // Icons come from file conventions: app/favicon.ico, app/icon.svg, app/apple-icon.png.
};

export const viewport = {
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#FDF5F7" },
    { media: "(prefers-color-scheme: dark)", color: "#1A1A1A" },
  ],
  colorScheme: "light dark",
};

// Self-hosted at build time by next/font, so the CSP's `font-src 'self'` covers
// them. Only the marketing pages opt in (`.font-display`, `.font-body`); the
// dashboard keeps the system stack until it gets its own pass. `.font-display`
// falls back to Inter for any glyph Bricolage lacks, such as ₹.
const display = Bricolage_Grotesque({ subsets: ["latin"], variable: "--font-display-face", display: "swap" });
const body = Inter({ subsets: ["latin"], variable: "--font-body-face", display: "swap" });

const themeScript = `(function(){try{var t=localStorage.getItem('finnri_theme')||'system';var d=t==='dark'||(t==='system'&&matchMedia('(prefers-color-scheme: dark)').matches);document.documentElement.classList.toggle('dark',d);document.documentElement.style.colorScheme=d?'dark':'light'}catch(e){}})()`;
const plausibleScriptURL = process.env.NEXT_PUBLIC_PLAUSIBLE_SCRIPT_URL?.trim() ?? "";
const plausibleInitScript = `window.plausible=window.plausible||function(){(window.plausible.q=window.plausible.q||[]).push(arguments)};window.plausible.init=window.plausible.init||function(options){window.plausible.o=options||{}};window.plausible.init({autoCapturePageviews:false})`;

export default async function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  // Set per request by proxy.ts. Reading it also renders every page per
  // request, which a nonce requires (see app/lib/csp.ts).
  const nonce = (await headers()).get("x-nonce") ?? undefined;
  return (
    <html lang="en" className={`scroll-smooth ${display.variable} ${body.variable}`} data-scroll-behavior="smooth" suppressHydrationWarning>
      <head>
        <script nonce={nonce} dangerouslySetInnerHTML={{ __html: themeScript }} />
        {plausibleScriptURL && <script nonce={nonce} async src={plausibleScriptURL} />}
        {plausibleScriptURL && <script nonce={nonce} dangerouslySetInnerHTML={{ __html: plausibleInitScript }} />}
      </head>
      <body className="antialiased font-sans"><AnalyticsRouteTracker />{children}</body>
    </html>
  );
}
