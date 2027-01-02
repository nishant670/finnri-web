// What the browser keeps about the signed-in user (SEC-4).
//
// The session token is not among it: the server keeps it in an httpOnly
// cookie (app/lib/user-proxy.ts) and no script on the page can read it. What
// stays in localStorage is the profile the dashboard draws from — name, email
// or phone, guest and PIN flags — which is shown on screen anyway and opens
// nothing by itself. Its presence is the page's "signed in" hint; the API's
// 401 is the authority and clears it.
//
// Kept free of `next/*` and axios imports so `npm test` can exercise it.

export const USER_STORAGE_KEY = "finnri_user";
/** Where builds before the session cookie kept the bearer token. Read once to migrate, then deleted. */
export const LEGACY_TOKEN_STORAGE_KEY = "finnri_token";

export type KeyValueStorage = Pick<Storage, "getItem" | "setItem" | "removeItem">;

export function readStoredUser<T>(storage: KeyValueStorage): T | null {
    const raw = storage.getItem(USER_STORAGE_KEY);
    if (!raw) return null;
    try {
        return JSON.parse(raw) as T;
    } catch {
        storage.removeItem(USER_STORAGE_KEY);
        return null;
    }
}

export function storeSignedInUser(storage: KeyValueStorage, user: unknown) {
    storage.setItem(USER_STORAGE_KEY, JSON.stringify(user));
    // Any token an older build left behind goes the moment a new session exists.
    storage.removeItem(LEGACY_TOKEN_STORAGE_KEY);
}

export function clearSignedInUser(storage: KeyValueStorage) {
    storage.removeItem(USER_STORAGE_KEY);
    storage.removeItem(LEGACY_TOKEN_STORAGE_KEY);
}

type FetchProfile = () => Promise<{ user?: unknown } | null>;

/**
 * The signed-in profile: the page's own copy, or failing that the copy this
 * site's server keeps beside the session cookie.
 *
 * The second case is a browser that kept its cookies and lost its storage:
 * Safari after it cleared a site it had not seen for a week, or a Mac's Dock
 * app on its first open. The session is alive, and the page has no profile to
 * go by. (An iPhone's Home Screen app is not this case: it gets no cookies.) The server's copy is
 * stored here and the page carries on as signed in. Any failure means "not
 * signed in", which is what the page would have said anyway.
 */
export async function restoreSignedInUser<T>(storage: KeyValueStorage, fetchProfile: FetchProfile): Promise<T | null> {
    const stored = readStoredUser<T>(storage);
    if (stored) return stored;
    try {
        const answer = await fetchProfile();
        const user = answer?.user;
        if (!user || typeof user !== "object") return null;
        storeSignedInUser(storage, user);
        return user as T;
    } catch {
        return null;
    }
}

export function hadStoredSession(storage: KeyValueStorage) {
    return Boolean(storage.getItem(USER_STORAGE_KEY) || storage.getItem(LEGACY_TOKEN_STORAGE_KEY));
}

export type MigrationOutcome = "none" | "migrated" | "expired" | "retry";

type PostJSON = (url: string, body: unknown) => Promise<{ status: number }>;

/**
 * Moves a token an older build stored in localStorage into the session cookie,
 * once, so the release does not sign anybody out.
 *
 * - migrated: the cookie is set; the stored token is deleted.
 * - expired:  the API refused the token; it and the profile are deleted.
 * - retry:    the API could not be reached; the token is kept for next load.
 */
export async function migrateLegacySession(storage: KeyValueStorage, post: PostJSON): Promise<MigrationOutcome> {
    const token = storage.getItem(LEGACY_TOKEN_STORAGE_KEY);
    if (!token) return "none";
    let status: number;
    try {
        ({ status } = await post("/api/session/migrate", { token }));
    } catch {
        return "retry";
    }
    if (status === 200) {
        storage.removeItem(LEGACY_TOKEN_STORAGE_KEY);
        return "migrated";
    }
    if (status === 401 || status === 400) {
        clearSignedInUser(storage);
        return "expired";
    }
    return "retry";
}
