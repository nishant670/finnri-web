// The "Put Finnri on your Home Screen" card.
//
// An iPhone has no app to send a friend to, so after their first settle-up the
// web offers the next best thing: its own icon, which opens full screen. Only
// Safari can add one, and a phone that already opened Finnri from its icon has
// no use for the offer, so the card shows in Safari on an iPhone only.
//
// An iPhone's Home Screen app shares nothing with Safari: no cookies and no
// storage, so it opens signed out (tried in the iOS Simulator; only a Mac's
// "Add to Dock" copies Safari's cookies). Someone with an account signs in
// there once. A guest cannot: their workspace exists in this Safari alone, and
// the icon would open an empty Finnri without their group. So a guest is not
// offered the icon until they have signed in.
//
// Kept free of `next/*` and React imports so `npm test` can exercise it.

type KeyValueStorage = Pick<Storage, "getItem" | "setItem" | "removeItem">;

/** Set once this browser has saved a settle-up. */
export const FIRST_SETTLE_KEY = "finnri_first_settle";
/** Set when the card was closed or its steps were read: it does not come back. */
export const HOME_SCREEN_DONE_KEY = "finnri_home_screen_done";
/** Session only: "Not now" hides the card until the browser is opened again. */
export const HOME_SCREEN_LATER_KEY = "finnri_home_screen_later";
/** Fired on `window` when a settle-up saves, so a card already on screen can appear at once. */
export const SETTLE_SAVED_EVENT = "finnri:settle-saved";

// Other iPhone browsers are Safari's engine under another name and say so.
// In-app browsers (a link opened inside a chat app) mostly drop "Safari/".
const OTHER_IPHONE_BROWSER = /CriOS|FxiOS|EdgiOS|OPiOS|OPT\/|DuckDuckGo|GSA\/|YaBrowser|Brave|FBAN|FBAV|FB_IAB|Instagram|Line\/|MicroMessenger|Snapchat|Twitter|LinkedInApp/;

/** Safari itself, on an iPhone. An iPad and every other iPhone browser say no. */
export function isIPhoneSafari(userAgent: string): boolean {
    if (!/\biPhone\b|\biPod\b/.test(userAgent)) return false;
    if (!/Version\/[\d.]+/.test(userAgent) || !/Safari\//.test(userAgent)) return false;
    return !OTHER_IPHONE_BROWSER.test(userAgent);
}

export interface HomeScreenState {
    userAgent: string;
    /** Already running from a Home Screen icon (`navigator.standalone`, or the standalone display mode). */
    standalone: boolean;
    /** A guest's workspace cannot follow them to the Home Screen app (see the top of this file). */
    guest: boolean;
    hasSettled: boolean;
    done: boolean;
    later: boolean;
}

export function shouldOfferHomeScreen(state: HomeScreenState): boolean {
    if (state.standalone || state.guest || !state.hasSettled || state.done || state.later) return false;
    return isIPhoneSafari(state.userAgent);
}

export function readHomeScreenState(input: { userAgent: string; standalone: boolean; guest: boolean; local: KeyValueStorage; session: KeyValueStorage }): HomeScreenState {
    return {
        userAgent: input.userAgent,
        standalone: input.standalone,
        guest: input.guest,
        hasSettled: input.local.getItem(FIRST_SETTLE_KEY) === "1",
        done: input.local.getItem(HOME_SCREEN_DONE_KEY) === "1",
        later: input.session.getItem(HOME_SCREEN_LATER_KEY) === "1",
    };
}

export function rememberSettleSaved(local: KeyValueStorage) {
    local.setItem(FIRST_SETTLE_KEY, "1");
}

export function rememberHomeScreenDone(local: KeyValueStorage) {
    local.setItem(HOME_SCREEN_DONE_KEY, "1");
}

export function rememberHomeScreenLater(session: KeyValueStorage) {
    session.setItem(HOME_SCREEN_LATER_KEY, "1");
}
