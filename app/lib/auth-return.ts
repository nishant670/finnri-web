const AUTH_RETURN_KEY = "finnri_auth_return_to";

export function rememberAuthReturnTo(path: string) {
    if (typeof window === "undefined" || !isSafeReturnPath(path)) return;
    sessionStorage.setItem(AUTH_RETURN_KEY, path);
}

export function consumeAuthReturnTo() {
    if (typeof window === "undefined") return "/dashboard";
    const path = sessionStorage.getItem(AUTH_RETURN_KEY) || "";
    sessionStorage.removeItem(AUTH_RETURN_KEY);
    return isSafeReturnPath(path) ? path : "/dashboard";
}

// Pressing "Join" while signed out is already the answer to "join this group?".
// The choice waits here through sign-in so the invite page can act on it rather
// than ask again. It is kept in this tab's storage and not in the URL: a link
// that joined whoever opened it could be sent to anyone.
const PENDING_JOIN_KEY = "finnri_pending_group_join";

export function rememberPendingJoin(token: string) {
    sessionStorage.setItem(PENDING_JOIN_KEY, token);
}

export function forgetPendingJoin() {
    sessionStorage.removeItem(PENDING_JOIN_KEY);
}

export function hasPendingJoin(token: string) {
    return sessionStorage.getItem(PENDING_JOIN_KEY) === token;
}

function isSafeReturnPath(path: string) {
    return path.startsWith("/invite/split/") || path.startsWith("/dashboard");
}
