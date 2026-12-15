/**
 * Where a web invite lands after the join succeeds.
 *
 * The Splits page opens on Balances, which for someone who joined a group a
 * second ago reads "No balances yet" — the join looks like it did nothing. The
 * group id rides along in the query so the page can name the group in a
 * confirmation and scroll to Groups, then drop the param so a refresh does not
 * announce the same join twice.
 */
export const JOINED_GROUP_PARAM = "joined";

const SPLITS_PATH = "/dashboard/splits";

export function joinedGroupPath(groupID: number | null | undefined): string {
    if (!isGroupID(groupID)) return `${SPLITS_PATH}#groups`;
    return `${SPLITS_PATH}?${JOINED_GROUP_PARAM}=${groupID}#groups`;
}

/**
 * Opens a group the visitor was already in, so nothing is announced. Opening an
 * old invite again goes here instead of asking them to join a second time.
 */
export const OPEN_GROUP_PARAM = "group";

export function openGroupPath(groupID: number): string {
    return `${SPLITS_PATH}?${OPEN_GROUP_PARAM}=${groupID}#groups`;
}

/** Reads the joined group id from a `location.search` string; anything malformed is no join. */
export function readJoinedGroupID(search: string): number | null {
    return readGroupID(search, JOINED_GROUP_PARAM);
}

/** Reads the id of a group to open quietly; anything malformed is none. */
export function readOpenGroupID(search: string): number | null {
    return readGroupID(search, OPEN_GROUP_PARAM);
}

function readGroupID(search: string, param: string): number | null {
    const raw = new URLSearchParams(search).get(param);
    if (!raw || !/^\d+$/.test(raw)) return null;
    const id = Number(raw);
    return isGroupID(id) ? id : null;
}

/** The search string with both group params removed, keeping any others. Empty, or starting with `?`. */
export function withoutGroupParams(search: string): string {
    const params = new URLSearchParams(search);
    params.delete(JOINED_GROUP_PARAM);
    params.delete(OPEN_GROUP_PARAM);
    const rest = params.toString();
    return rest ? `?${rest}` : "";
}

function isGroupID(value: number | null | undefined): value is number {
    return typeof value === "number" && Number.isSafeInteger(value) && value > 0;
}

/**
 * Whether a username is one the API made up (`Guest_59d8f84f`). Nobody in a
 * group can tell who that is, so whoever still has one is asked for a name.
 */
export function isGeneratedName(username: string | null | undefined): boolean {
    return !username?.trim() || /^(guest|user)_[0-9a-f]{4,}$/i.test(username.trim());
}

/**
 * The Play Store link for someone installing Finnri from a group invite.
 *
 * Google Play keeps the `referrer` parameter and gives it to the app on its
 * first run, so the app can open this invite rather than a generic welcome
 * (finnri-app `lib/install-referrer-invite.ts` reads `invite=<token>`).
 */
export function playStoreInviteURL(playStoreURL: string, token: string): string {
    const url = new URL(playStoreURL);
    url.searchParams.set("referrer", `invite=${token}`);
    return url.toString();
}

/**
 * The custom scheme each Android build registers. Finnri Preview, the staging
 * build, registers its own so it never answers the Play app's links.
 */
const APP_SCHEMES: Record<string, string> = {
    "com.finnri.app": "finnri",
    "com.finnri.app.preview": "finnri-preview",
};

const PACKAGE_PATTERN = /^[A-Za-z0-9_.]+$/;

/**
 * An Android intent link to the invite: Chrome opens the app when it is
 * installed, and otherwise goes to the Play Store carrying the invite.
 *
 * `finnri://` alone does nothing at all on a phone without the app, which is
 * everyone this page is for: App Links already send people who have the app
 * straight into it. Returns null when the Play link names no package.
 *
 * `appPackage` names the build to open when it is not the Play listing's. The
 * staging site sets it to Finnri Preview: an invite written on staging exists
 * only in the staging database, so the Play app (which talks to production)
 * could only answer "invite not found". The fallback stays the Play listing.
 */
export function androidInviteIntentURL(playStoreURL: string, token: string, appPackage?: string | null): string | null {
    const pkg = appPackage?.trim() || new URL(playStoreURL).searchParams.get("id");
    if (!pkg || !PACKAGE_PATTERN.test(pkg)) return null;
    const scheme = APP_SCHEMES[pkg] ?? pkg;
    const fallback = encodeURIComponent(playStoreInviteURL(playStoreURL, token));
    return `intent://invite/split/${encodeURIComponent(token)}#Intent;scheme=${scheme};package=${pkg};S.browser_fallback_url=${fallback};end`;
}

export type InvitePlatform = "android" | "ios" | "other";

/**
 * Which way into a group the invite page leads with. Android gets the app
 * (installed or from Play); iPhone, iPad and everything else get the web.
 * iPadOS reports itself as a Mac, so a Mac with a touch screen counts as iOS.
 */
export function invitePlatform(userAgent: string, maxTouchPoints = 0): InvitePlatform {
    if (/Android/i.test(userAgent)) return "android";
    if (/iPhone|iPad|iPod/i.test(userAgent)) return "ios";
    if (/Macintosh/i.test(userAgent) && maxTouchPoints > 1) return "ios";
    return "other";
}
