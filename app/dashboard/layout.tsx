import { Suspense } from "react";
import DashboardLayout from "@/app/components/dashboard/DashboardLayout";
import { AuthProvider } from "@/app/context/AuthContext";
import AppLook, { APP_GROUND, appViewport } from "@/app/components/ui/AppLook";
import { ThemeProvider } from "@/app/components/ui/ThemeProvider";
import { ToastProvider } from "@/app/components/ui/Toast";

export const viewport = appViewport(APP_GROUND);

export default function DashboardRouteLayout({ children }: Readonly<{ children: React.ReactNode }>) {
    return (
        <AppLook>
            <ThemeProvider>
                <AuthProvider>
                    <Suspense fallback={<div className="grid min-h-dvh place-items-center bg-background text-sm font-semibold text-muted">Opening your dashboard…</div>}>
                        <ToastProvider><DashboardLayout>{children}</DashboardLayout></ToastProvider>
                    </Suspense>
                </AuthProvider>
            </ThemeProvider>
        </AppLook>
    );
}
