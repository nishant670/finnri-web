import assert from "node:assert/strict";
import test from "node:test";
import { isIPhoneSafari, readHomeScreenState, rememberHomeScreenDone, rememberHomeScreenLater, rememberSettleSaved, shouldOfferHomeScreen } from "./home-screen";

const IPHONE_SAFARI = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_2 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.2 Mobile/15E148 Safari/604.1";
const IPHONE_CHROME = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_2 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/131.0.6778.73 Mobile/15E148 Safari/604.1";
const IPHONE_FIREFOX = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_2 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) FxiOS/133.0 Mobile/15E148 Safari/605.1.15";
const IPHONE_IN_APP = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_2 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 Instagram 360.0.0.30.84";
const IPHONE_GOOGLE_APP = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_2 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) GSA/346.0.700893372 Mobile/15E148 Safari/604.1";
const IPAD_SAFARI = "Mozilla/5.0 (iPad; CPU OS 18_2 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.2 Mobile/15E148 Safari/604.1";
const MAC_SAFARI = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.2 Safari/605.1.15";
const ANDROID_CHROME = "Mozilla/5.0 (Linux; Android 15; Pixel 9) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36";

function memoryStorage(initial: Record<string, string> = {}) {
    const values = new Map(Object.entries(initial));
    return {
        values,
        getItem: (key: string) => values.get(key) ?? null,
        setItem: (key: string, value: string) => void values.set(key, value),
        removeItem: (key: string) => void values.delete(key),
    };
}

test("Safari on an iPhone is the only browser that is offered the Home Screen", () => {
    assert.equal(isIPhoneSafari(IPHONE_SAFARI), true);
    for (const other of [IPHONE_CHROME, IPHONE_FIREFOX, IPHONE_IN_APP, IPHONE_GOOGLE_APP, IPAD_SAFARI, MAC_SAFARI, ANDROID_CHROME, ""]) {
        assert.equal(isIPhoneSafari(other), false, other);
    }
});

test("the card waits for the first settle-up", () => {
    const local = memoryStorage();
    const session = memoryStorage();
    const state = () => readHomeScreenState({ userAgent: IPHONE_SAFARI, standalone: false, guest: false, local, session });
    assert.equal(shouldOfferHomeScreen(state()), false);
    rememberSettleSaved(local);
    assert.equal(shouldOfferHomeScreen(state()), true);
});

test("a guest is not offered the icon: the Home Screen app could not open their workspace", () => {
    const local = memoryStorage();
    rememberSettleSaved(local);
    const state = (guest: boolean) => readHomeScreenState({ userAgent: IPHONE_SAFARI, standalone: false, guest, local, session: memoryStorage() });
    assert.equal(shouldOfferHomeScreen(state(true)), false);
    // Once they have signed in, the settle-up they already saved still counts.
    assert.equal(shouldOfferHomeScreen(state(false)), true);
});

test("a phone already opened from its Home Screen icon is not asked", () => {
    const local = memoryStorage();
    rememberSettleSaved(local);
    assert.equal(shouldOfferHomeScreen(readHomeScreenState({ userAgent: IPHONE_SAFARI, standalone: true, guest: false, local, session: memoryStorage() })), false);
});

test("Not now hides the card for this visit; closing it or reading the steps hides it for good", () => {
    const local = memoryStorage();
    const session = memoryStorage();
    rememberSettleSaved(local);
    rememberHomeScreenLater(session);
    assert.equal(shouldOfferHomeScreen(readHomeScreenState({ userAgent: IPHONE_SAFARI, standalone: false, guest: false, local, session })), false);
    // A new visit has a new session store.
    assert.equal(shouldOfferHomeScreen(readHomeScreenState({ userAgent: IPHONE_SAFARI, standalone: false, guest: false, local, session: memoryStorage() })), true);
    rememberHomeScreenDone(local);
    assert.equal(shouldOfferHomeScreen(readHomeScreenState({ userAgent: IPHONE_SAFARI, standalone: false, guest: false, local, session: memoryStorage() })), false);
});

test("a settle-up on Android or a desktop never brings the card up", () => {
    const local = memoryStorage();
    rememberSettleSaved(local);
    for (const other of [ANDROID_CHROME, MAC_SAFARI, IPHONE_CHROME]) {
        assert.equal(shouldOfferHomeScreen(readHomeScreenState({ userAgent: other, standalone: false, guest: false, local, session: memoryStorage() })), false, other);
    }
});
