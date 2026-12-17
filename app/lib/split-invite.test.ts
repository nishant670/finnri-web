import assert from "node:assert/strict";
import test from "node:test";
import { androidInviteIntentURL, invitePlatform, isGeneratedName, joinedGroupPath, openGroupPath, playStoreInviteURL, readJoinedGroupID, readOpenGroupID, withoutGroupParams } from "./split-invite";

test("a join lands on the Groups section carrying the group id", () => {
    assert.equal(joinedGroupPath(42), "/dashboard/splits?joined=42#groups");
});

test("a join without a usable group id still lands on Groups, not Balances", () => {
    for (const id of [null, undefined, 0, -3, 1.5, Number.NaN]) {
        assert.equal(joinedGroupPath(id), "/dashboard/splits#groups");
    }
});

test("the joined id round-trips through the landing URL", () => {
    const search = new URL(joinedGroupPath(42), "https://finnri.app").search;
    assert.equal(readJoinedGroupID(search), 42);
});

test("a missing or malformed joined param is no join", () => {
    for (const search of ["", "?", "?joined=", "?joined=abc", "?joined=0", "?joined=-1", "?joined=1.5", "?joined=1e3", "?other=5"]) {
        assert.equal(readJoinedGroupID(search), null, search);
    }
});

test("clearing the joined param keeps every other param", () => {
    assert.equal(withoutGroupParams("?joined=42"), "");
    assert.equal(withoutGroupParams("?a=1&joined=42&b=2"), "?a=1&b=2");
    assert.equal(withoutGroupParams("?a=1&group=42"), "?a=1");
    assert.equal(withoutGroupParams(""), "");
});

test("opening a group someone is already in is not read as a join", () => {
    const search = new URL(openGroupPath(42), "https://finnri.app").search;
    assert.equal(readOpenGroupID(search), 42);
    assert.equal(readJoinedGroupID(search), null);
    assert.equal(readOpenGroupID("?group=abc"), null);
    assert.equal(readOpenGroupID("?joined=42"), null);
});

const PLAY = "https://play.google.com/store/apps/details?id=com.finnri.app";
const TOKEN = "Ab3_dE-f9GhIjK0lMnOpQr";

test("the Play link carries the invite for the app's first run", () => {
    const url = new URL(playStoreInviteURL(PLAY, TOKEN));
    assert.equal(url.searchParams.get("id"), "com.finnri.app");
    assert.equal(url.searchParams.get("referrer"), `invite=${TOKEN}`);
});

test("the Android intent opens the app, or the Play Store with the invite", () => {
    const intent = androidInviteIntentURL(PLAY, TOKEN);
    assert.ok(intent);
    assert.ok(intent.startsWith(`intent://invite/split/${TOKEN}#Intent;scheme=finnri;package=com.finnri.app;`));
    const fallback = decodeURIComponent(/S\.browser_fallback_url=([^;]+);end$/.exec(intent)?.[1] ?? "");
    assert.equal(fallback, playStoreInviteURL(PLAY, TOKEN));
});

test("a staging invite opens Finnri Preview by its own scheme, falling back to Play", () => {
    const intent = androidInviteIntentURL(PLAY, TOKEN, "com.finnri.app.preview");
    assert.ok(intent);
    assert.ok(intent.startsWith(`intent://invite/split/${TOKEN}#Intent;scheme=finnri-preview;package=com.finnri.app.preview;`));
    const fallback = decodeURIComponent(/S\.browser_fallback_url=([^;]+);end$/.exec(intent)?.[1] ?? "");
    assert.equal(fallback, playStoreInviteURL(PLAY, TOKEN));
});

test("an empty override keeps the Play listing's app", () => {
    for (const override of [null, undefined, "", "  "]) {
        assert.ok(androidInviteIntentURL(PLAY, TOKEN, override)?.includes(";scheme=finnri;package=com.finnri.app;"));
    }
});

test("an unknown package opens by its package-name scheme; a malformed one gives no intent", () => {
    assert.ok(androidInviteIntentURL(PLAY, TOKEN, "com.example.app")?.includes(";scheme=com.example.app;package=com.example.app;"));
    assert.equal(androidInviteIntentURL(PLAY, TOKEN, "com.finnri.app;end"), null);
});

test("a Play link with no package gives no intent", () => {
    assert.equal(androidInviteIntentURL("https://play.google.com/store", TOKEN), null);
});

test("invite platform: Android leads with the app, everything else with the web", () => {
    assert.equal(invitePlatform("Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 Chrome/131 Mobile Safari/537.36"), "android");
    assert.equal(invitePlatform("Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 Version/18.1 Mobile/15E148 Safari/604.1"), "ios");
    assert.equal(invitePlatform("Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 Version/18.1 Safari/605.1.15", 5), "ios");
    assert.equal(invitePlatform("Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 Chrome/131 Safari/537.36", 0), "other");
    assert.equal(invitePlatform("Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/131 Safari/537.36"), "other");
});

test("only a name the API made up is asked to be replaced", () => {
    for (const name of ["Guest_59d8f84f", "user_2c9f4a1b", "", null, undefined]) assert.equal(isGeneratedName(name), true, String(name));
    for (const name of ["Rahul", "Guest", "Guest_house", "Meera 2"]) assert.equal(isGeneratedName(name), false, name);
});
