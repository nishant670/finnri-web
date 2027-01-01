import assert from "node:assert/strict";
import test from "node:test";
import { clearSignedInUser, LEGACY_TOKEN_STORAGE_KEY, migrateLegacySession, readStoredUser, restoreSignedInUser, storeSignedInUser, USER_STORAGE_KEY } from "./session-client";

function memoryStorage(initial: Record<string, string> = {}) {
    const values = new Map(Object.entries(initial));
    return {
        values,
        getItem: (key: string) => values.get(key) ?? null,
        setItem: (key: string, value: string) => void values.set(key, value),
        removeItem: (key: string) => void values.delete(key),
    };
}

test("signing in stores the profile and no token", () => {
    const storage = memoryStorage();
    storeSignedInUser(storage, { id: 7, username: "Rahul", is_guest: true });
    assert.deepEqual([...storage.values.keys()], [USER_STORAGE_KEY]);
    assert.equal(JSON.stringify([...storage.values.values()]).includes("token"), false);
    assert.deepEqual(readStoredUser(storage), { id: 7, username: "Rahul", is_guest: true });
});

test("signing in removes a token an older build left behind", () => {
    const storage = memoryStorage({ [LEGACY_TOKEN_STORAGE_KEY]: "fnr_old" });
    storeSignedInUser(storage, { id: 7 });
    assert.equal(storage.getItem(LEGACY_TOKEN_STORAGE_KEY), null);
});

test("signing out leaves nothing behind", () => {
    const storage = memoryStorage({ [USER_STORAGE_KEY]: "{}", [LEGACY_TOKEN_STORAGE_KEY]: "fnr_old" });
    clearSignedInUser(storage);
    assert.equal(storage.values.size, 0);
});

test("a stored token moves to the cookie once and is then deleted", async () => {
    const storage = memoryStorage({ [USER_STORAGE_KEY]: "{\"id\":7}", [LEGACY_TOKEN_STORAGE_KEY]: "fnr_old" });
    const posts: unknown[] = [];
    const outcome = await migrateLegacySession(storage, async (url, body) => { posts.push({ url, body }); return { status: 200 }; });
    assert.equal(outcome, "migrated");
    assert.deepEqual(posts, [{ url: "/api/session/migrate", body: { token: "fnr_old" } }]);
    assert.equal(storage.getItem(LEGACY_TOKEN_STORAGE_KEY), null);
    assert.equal(storage.getItem(USER_STORAGE_KEY), "{\"id\":7}");
    assert.equal(await migrateLegacySession(storage, async () => { throw new Error("must not post again"); }), "none");
});

test("an expired stored token signs the browser out instead of migrating", async () => {
    const storage = memoryStorage({ [USER_STORAGE_KEY]: "{\"id\":7}", [LEGACY_TOKEN_STORAGE_KEY]: "fnr_dead" });
    assert.equal(await migrateLegacySession(storage, async () => ({ status: 401 })), "expired");
    assert.equal(storage.values.size, 0);
});

test("an outage keeps the stored token for the next load", async () => {
    const storage = memoryStorage({ [USER_STORAGE_KEY]: "{\"id\":7}", [LEGACY_TOKEN_STORAGE_KEY]: "fnr_old" });
    assert.equal(await migrateLegacySession(storage, async () => ({ status: 502 })), "retry");
    assert.equal(await migrateLegacySession(storage, async () => { throw new Error("offline"); }), "retry");
    assert.equal(storage.getItem(LEGACY_TOKEN_STORAGE_KEY), "fnr_old");
});

test("no browser code reads or writes the session token in localStorage", async () => {
    const { readFile } = await import("node:fs/promises");
    for (const file of ["app/lib/api.ts", "app/context/AuthContext.tsx", "app/login/page.tsx"]) {
        const source = await readFile(file, "utf8");
        assert.doesNotMatch(source, /localStorage\.(getItem|setItem)\(\s*["']finnri_token["']/, file);
        assert.doesNotMatch(source, /Authorization\s*=\s*`Bearer/, file);
    }
});

test("the page's own profile is used without asking the server", async () => {
    const storage = memoryStorage({ [USER_STORAGE_KEY]: JSON.stringify({ id: 7, username: "Nishant" }) });
    let asked = 0;
    const user = await restoreSignedInUser(storage, async () => { asked += 1; return { user: { id: 9 } }; });
    assert.deepEqual(user, { id: 7, username: "Nishant" });
    assert.equal(asked, 0);
});

test("a Home Screen app with a session and no saved profile takes the server's copy and keeps it", async () => {
    const storage = memoryStorage();
    const user = await restoreSignedInUser(storage, async () => ({ user: { id: 7, username: "Nishant", is_guest: true } }));
    assert.deepEqual(user, { id: 7, username: "Nishant", is_guest: true });
    assert.deepEqual(readStoredUser(storage), { id: 7, username: "Nishant", is_guest: true });
});

test("no session, or a server that can't be reached, is simply not signed in", async () => {
    assert.equal(await restoreSignedInUser(memoryStorage(), async () => ({ user: null })), null);
    assert.equal(await restoreSignedInUser(memoryStorage(), async () => null), null);
    const storage = memoryStorage();
    assert.equal(await restoreSignedInUser(storage, async () => { throw new Error("offline"); }), null);
    assert.equal(storage.values.size, 0);
});
