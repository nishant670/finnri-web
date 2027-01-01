"use client";

import React, { createContext, useContext, useEffect, useState } from "react";
import { AUTH_SESSION_EXPIRED_EVENT, User, AuthAPI } from "@/app/lib/api";
import { useRouter } from "next/navigation";
import { rememberAuthReturnTo } from "@/app/lib/auth-return";
import { guestSecret } from "@/app/lib/guest-secret";
import { clearSignedInUser, migrateLegacySession, restoreSignedInUser, storeSignedInUser } from "@/app/lib/session-client";

// The session token lives in an httpOnly cookie set by this site's server
// (app/lib/user-proxy.ts); nothing here can read it. `isSignedIn` follows the
// stored profile, and the API's 401 is what ends a session.

async function postJSON(url: string, body: unknown) {
    const response = await fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
        credentials: "same-origin",
        cache: "no-store",
    });
    return { status: response.status };
}

/** The profile this site's server keeps beside the session cookie, if it has both. */
async function fetchServerProfile() {
    const response = await fetch("/api/session/profile", { credentials: "same-origin", cache: "no-store" });
    if (!response.ok) return null;
    return (await response.json()) as { user?: unknown };
}

interface AuthContextType {
    user: User | null;
    isSignedIn: boolean;
    isLoading: boolean;
    /** Call after a sign-in response; the server has already set the session cookie. */
    login: (user: User) => void;
    updateUser: (user: User) => void;
    logout: () => void;
    loginAsGuest: () => Promise<void>;
    isGuestClaimOpen: boolean;
    beginGuestClaim: () => void;
    closeGuestClaim: () => void;
    claimGuest: (claimToken: string, pin: string) => Promise<User>;
    /** Saves the guest workspace under a Google account; the guest is upgraded in place. */
    claimGuestWithGoogle: (idToken: string, nonce: string) => Promise<User>;
}

const AuthContext = createContext<AuthContextType>({
    user: null,
    isSignedIn: false,
    isLoading: true,
    login: () => { },
    updateUser: () => { },
    logout: () => { },
    loginAsGuest: async () => { },
    isGuestClaimOpen: false,
    beginGuestClaim: () => { },
    closeGuestClaim: () => { },
    claimGuest: async () => { throw new Error("No guest workspace to claim"); },
    claimGuestWithGoogle: async () => { throw new Error("No guest workspace to claim"); },
});

export const useAuth = () => useContext(AuthContext);

export const AuthProvider = ({ children }: { children: React.ReactNode }) => {
    const [user, setUser] = useState<User | null>(null);
    const [isLoading, setIsLoading] = useState(true);
    const [isGuestClaimOpen, setIsGuestClaimOpen] = useState(false);
    const router = useRouter();

    useEffect(() => {
        let cancelled = false;
        const restore = async () => {
            // A browser signed in by an older build still holds its token in
            // localStorage. Move it into the cookie before any API call, so
            // nobody is signed out by the release.
            await migrateLegacySession(localStorage, postJSON);
            if (cancelled) return;
            // Usually the page's own copy. On an iPhone's Home Screen app the
            // first open has the session cookie and no copy; the server's is used.
            const restored = await restoreSignedInUser<User>(localStorage, fetchServerProfile);
            if (cancelled) return;
            setUser(restored);
            setIsLoading(false);
        };
        void restore();
        return () => { cancelled = true; };
    }, []);

    useEffect(() => {
        const expireSession = () => {
            setUser(null);
            // Come back to the page the session ran out on, not to Overview.
            rememberAuthReturnTo(`${window.location.pathname}${window.location.search}${window.location.hash}`);
            sessionStorage.setItem("finnri_auth_notice", "Your session expired. Sign in again to continue.");
            router.replace("/login");
        };
        window.addEventListener(AUTH_SESSION_EXPIRED_EVENT, expireSession);
        return () => window.removeEventListener(AUTH_SESSION_EXPIRED_EVENT, expireSession);
    }, [router]);

    const login = (newUser: User) => {
        setUser(newUser);
        storeSignedInUser(localStorage, newUser);
        sessionStorage.removeItem("finnri_auth_notice");
    };

    const updateUser = (updatedUser: User) => {
        setUser(updatedUser);
        storeSignedInUser(localStorage, updatedUser);
    };

    const logout = () => {
        // Revocation is best-effort so a network outage never traps a user in
        // the app. The proxy clears the cookie whatever the API answers, and
        // the page waits for that so /login does not see a live session.
        setUser(null);
        clearSignedInUser(localStorage);
        void AuthAPI.logout().catch(() => undefined).finally(() => router.push("/login"));
    };

    const loginAsGuest = async () => {
        const storedDeviceId = localStorage.getItem("finnri_web_device_id");
        const deviceId = storedDeviceId || `web_${crypto.randomUUID()}`;
        localStorage.setItem("finnri_web_device_id", deviceId);
        const res = await AuthAPI.loginGuest(deviceId, guestSecret());

        login(res.data.user);
    };

    const claimGuest = async (claimToken: string, pin: string) => {
        if (!user?.is_guest) throw new Error("No guest workspace to claim");
        const storedDeviceId = localStorage.getItem("finnri_web_device_id");
        const deviceId = storedDeviceId || `web_${crypto.randomUUID()}`;
        localStorage.setItem("finnri_web_device_id", deviceId);
        const response = await AuthAPI.register({
            claim_token: claimToken,
            pin,
            guest_uuid: user.uuid,
            device_id: deviceId,
            biometrics_enabled: false,
        });
        login(response.data.user);
        return response.data.user;
    };

    const claimGuestWithGoogle = async (idToken: string, nonce: string) => {
        if (!user?.is_guest) throw new Error("No guest workspace to claim");
        const storedDeviceId = localStorage.getItem("finnri_web_device_id");
        const deviceId = storedDeviceId || `web_${crypto.randomUUID()}`;
        localStorage.setItem("finnri_web_device_id", deviceId);
        const response = await AuthAPI.loginGoogle({ id_token: idToken, nonce, guest_uuid: user.uuid, device_id: deviceId, biometrics_enabled: false });
        login(response.data.user);
        return response.data.user;
    };

    return (
        <AuthContext.Provider value={{ user, isSignedIn: user !== null, isLoading, login, updateUser, logout, loginAsGuest, isGuestClaimOpen, beginGuestClaim: () => setIsGuestClaimOpen(true), closeGuestClaim: () => setIsGuestClaimOpen(false), claimGuest, claimGuestWithGoogle }}>
            {children}
        </AuthContext.Provider>
    );
};
