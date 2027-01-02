import { AuthProvider } from "@/app/context/AuthContext";
import AppLook, { APP_BLOCK, appViewport } from "@/app/components/ui/AppLook";
import type { Metadata } from "next";

export const metadata: Metadata = {
    title: "Sign in to Finnri | Finnri",
    description: "Sign in with Google or start for free as a guest to open Finnri on the web.",
    robots: { index: false, follow: false },
};

// The top of the page is the tinted block, so the browser's bar takes its colour.
export const viewport = appViewport(APP_BLOCK);

export default function LoginLayout({ children }: Readonly<{ children: React.ReactNode }>) {
    return <AppLook><AuthProvider>{children}</AuthProvider></AppLook>;
}
