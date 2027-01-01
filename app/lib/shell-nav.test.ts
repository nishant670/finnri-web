import assert from "node:assert/strict";
import test from "node:test";
import { isPage, PLACES, placeFor, sectionTabs, SIDEBAR, sidebarRowFor } from "./shell-nav";

test("the phone's bottom bar is Insights, Money, Home, Splits, Profile, in that order", () => {
    assert.deepEqual(PLACES.map((place) => place.name), ["Insights", "Money", "Home", "Splits", "Profile"]);
});

test("the desktop sidebar is Home, Transactions, Insights, Money, Splits", () => {
    assert.deepEqual(SIDEBAR.map((row) => row.name), ["Home", "Transactions", "Insights", "Money", "Splits"]);
});

test("every page the old menu had still has a place", () => {
    const old = ["/dashboard", "/dashboard/transactions", "/dashboard/reports", "/dashboard/tools", "/dashboard/accounts", "/dashboard/splits", "/dashboard/billing", "/dashboard/settings"];
    const filed = PLACES.flatMap((place) => place.pages.map((page) => page.href));
    for (const href of old) assert.ok(filed.includes(href), `${href} is not in any place`);
    assert.equal(new Set(filed).size, filed.length, "a page is filed twice");
});

test("each place opens on its own first page", () => {
    for (const place of PLACES) assert.equal(place.href, place.pages[0].href);
});

test("pages are filed under the place the owner chose", () => {
    assert.equal(placeFor("/dashboard").id, "home");
    assert.equal(placeFor("/dashboard/transactions").id, "home");
    assert.equal(placeFor("/dashboard/reports").id, "insights");
    assert.equal(placeFor("/dashboard/accounts").id, "money");
    assert.equal(placeFor("/dashboard/tools").id, "money");
    assert.equal(placeFor("/dashboard/splits").id, "splits");
    assert.equal(placeFor("/dashboard/settings").id, "profile");
    assert.equal(placeFor("/dashboard/billing").id, "profile");
});

test("an address nobody filed lands on Home, and Home never swallows its neighbours", () => {
    assert.equal(placeFor("/dashboard/somewhere-new").id, "home");
    assert.equal(isPage("/dashboard", "/dashboard/splits"), false);
    assert.equal(isPage("/dashboard", "/dashboard/"), true);
    assert.equal(isPage("/dashboard/tools", "/dashboard/toolshed"), false);
    assert.equal(isPage("/dashboard/splits", "/dashboard/splits/"), true);
});

test("the sidebar lights Transactions by itself and nothing for Profile", () => {
    assert.equal(sidebarRowFor("/dashboard"), "home");
    assert.equal(sidebarRowFor("/dashboard/transactions"), "transactions");
    assert.equal(sidebarRowFor("/dashboard/tools"), "money");
    assert.equal(sidebarRowFor("/dashboard/billing"), null);
});

test("a place with several pages shows them as tabs; one page shows none", () => {
    assert.deepEqual(sectionTabs("/dashboard/tools", false).map((page) => page.name), ["Accounts", "Budgets & bills"]);
    assert.deepEqual(sectionTabs("/dashboard/billing", true).map((page) => page.name), ["Settings", "Plan & billing"]);
    assert.deepEqual(sectionTabs("/dashboard/splits", false), []);
    assert.deepEqual(sectionTabs("/dashboard/reports", true), []);
});

test("Transactions is a tab of Home on a phone and a sidebar row on a desktop", () => {
    assert.deepEqual(sectionTabs("/dashboard", false).map((page) => page.name), ["Overview", "Transactions"]);
    assert.deepEqual(sectionTabs("/dashboard/transactions", false).map((page) => page.name), ["Overview", "Transactions"]);
    assert.deepEqual(sectionTabs("/dashboard", true), []);
    assert.deepEqual(sectionTabs("/dashboard/transactions", true), []);
});
