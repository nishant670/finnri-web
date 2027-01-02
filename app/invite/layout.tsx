import { AuthProvider } from "@/app/context/AuthContext";
import AppLook, { APP_BLOCK, appViewport } from "@/app/components/ui/AppLook";

// A ready invite opens on the tinted block, so the browser's bar takes its colour.
export const viewport = appViewport(APP_BLOCK);

export default function InviteLayout({ children }: Readonly<{ children: React.ReactNode }>) {
    return <AppLook><AuthProvider>{children}</AuthProvider></AppLook>;
}
