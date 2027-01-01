import assert from "node:assert/strict";
import test from "node:test";
import { billEffectWith, billNet, billPaidBy, byMonth, groupBalance, groupEntries, groupLedger, groupStanding, personLedger, type LedgerBill, type LedgerSettlement } from "./split-ledger";

const bills: LedgerBill[] = [
    { id: 1, title: "Villa", date: "2026-10-17", total_amount: 9000, group_id: 7, group: { name: "Goa trip" }, participants: [{ friend_id: 1, share_amount: 3000, direction: "friend_owes_user" }, { friend_id: 2, share_amount: 3000, direction: "friend_owes_user" }] },
    { id: 2, title: "Cab", date: "2026-11-01", total_amount: 800, group_id: 7, group: { name: "Goa trip" }, participants: [{ friend_id: 1, share_amount: 400, direction: "user_owes_friend" }] },
    { id: 3, title: "Coffee", date: "2026-10-20", total_amount: 300, group_id: null, group: null, participants: [{ friend_id: 2, share_amount: 150, direction: "friend_owes_user" }] },
];
const settlements: LedgerSettlement[] = [
    { id: 9, friend_id: 1, amount: 1000, direction: "friend_paid_user", date: "2026-10-25", status: "confirmed" },
    { id: 10, friend_id: 1, amount: 500, direction: "friend_paid_user", date: "2026-10-26", status: "denied" },
];

test("a person's ledger signs each entry by what it did to the balance", () => {
    const ledger = personLedger(1, bills, settlements);
    assert.deepEqual(ledger.map((entry) => [entry.key, entry.effect]), [["bill-2", -400], ["settlement-10", 0], ["settlement-9", -1000], ["bill-1", 3000]]);
    assert.equal(ledger.reduce((total, entry) => total + entry.effect, 0), 1600);
    assert.equal(ledger[0].detail, "Goa trip");
    assert.equal(personLedger(2, bills, settlements).find((entry) => entry.id === 3)?.detail, "Just the two of you");
});

test("a group's balance nets every member's share of its bills", () => {
    assert.deepEqual(groupLedger(7, bills).map((entry) => entry.effect), [-400, 6000]);
    assert.equal(groupBalance(7, bills), 5600);
    assert.equal(groupBalance(99, bills), 0);
});

test("entries group by month, newest first", () => {
    const months = byMonth(personLedger(1, bills, settlements));
    assert.deepEqual(months.map((month) => [month.label, month.entries.length]), [["November 2026", 1], ["October 2026", 3]]);
});

// A group bill another member wrote. Its participants are in the author's
// namespace (friend 55 is the author's row for somebody); viewer_shares is the
// reader's side, with the reader's own friend ids.
const foreign: LedgerBill = {
    id: 40, title: "Villa deposit", date: "2026-11-02", total_amount: 9000, group_id: 7, group: { name: "Goa trip" },
    participants: [{ friend_id: 55, share_amount: 3000, direction: "friend_owes_user" }],
    viewer_shares: [
        { friend_id: 2, name: "Riya", is_viewer: false, paid: 9000, share: 3000 },
        { friend_id: 0, is_viewer: true, paid: 0, share: 3000 },
        { friend_id: 1, name: "Aarav", is_viewer: false, paid: 0, share: 3000 },
    ],
};

test("someone else's bill is read from the viewer's side", () => {
    // Riya paid: you owe Riya your share.
    assert.equal(billEffectWith(foreign, 2), -3000);
    // Aarav didn't pay and neither did you: nothing moved between you two.
    assert.equal(billEffectWith(foreign, 1), null);
    // The author's friend ids mean nothing to the reader.
    assert.equal(billEffectWith(foreign, 55), null);
    assert.equal(billNet(foreign), -3000);
    assert.equal(groupBalance(7, [...bills, foreign]), 2600);
    assert.deepEqual(groupLedger(7, [foreign]).map((entry) => entry.detail), ["Riya, Aarav"]);
});

test("a bill you paid, restated with viewer_shares, matches its participants", () => {
    const own: LedgerBill = { ...bills[0], viewer_shares: [
        { friend_id: 0, is_viewer: true, paid: 9000, share: 3000 },
        { friend_id: 1, name: "Aarav", is_viewer: false, paid: 0, share: 3000 },
        { friend_id: 2, name: "Riya", is_viewer: false, paid: 0, share: 3000 },
    ] };
    assert.equal(billEffectWith(own, 1), billEffectWith(bills[0], 1));
    assert.equal(billNet(own), 6000);
});

// The trip the drawings use: Nishant made the group; the reader joined it
// with Aditi and Vikram. Friend ids are the reader's own rows.
const share = (friend_id: number, name: string, paid: number, amount: number, is_viewer = false) => ({ friend_id, name, is_viewer, paid, share: amount });
const goa: LedgerBill[] = [
    { id: 11, title: "Dinner at Britto’s", date: "2026-12-14", total_amount: 3600, group_id: 7, participants: [], viewer_shares: [share(0, "You", 0, 900, true), share(1, "Nishant", 3600, 900), share(2, "Aditi", 0, 900), share(3, "Vikram", 0, 900)] },
    { id: 12, title: "Cab from the airport", date: "2026-12-13", total_amount: 600, group_id: 7, participants: [], viewer_shares: [share(0, "You", 0, 150, true), share(1, "Nishant", 600, 150), share(2, "Aditi", 0, 150), share(3, "Vikram", 0, 150)] },
    { id: 13, title: "Breakfast at Infantaria", date: "2026-12-17", total_amount: 2400, group_id: 7, participants: [], viewer_shares: [share(0, "You", 2400, 600, true), share(1, "Nishant", 0, 600), share(2, "Aditi", 0, 600), share(3, "Vikram", 0, 600)] },
    { id: 14, title: "Another group’s bill", date: "2026-12-16", total_amount: 100, group_id: 8, participants: [], viewer_shares: [share(0, "You", 0, 50, true), share(1, "Nishant", 100, 50)] },
];

test("a group says who you owe and who owes you, person by person", () => {
    const before = groupStanding(7, goa.filter((bill) => bill.id !== 13), []);
    assert.deepEqual(before, { net: -1050, people: [{ friendID: 1, name: "Nishant", amount: -1050 }] });
    const after = groupStanding(7, goa, []);
    // You owe Nishant 1,050 less the 600 he owes you for breakfast; the others owe you 600 each.
    assert.deepEqual(after.people, [{ friendID: 1, name: "Nishant", amount: -450 }, { friendID: 2, name: "Aditi", amount: 600 }, { friendID: 3, name: "Vikram", amount: 600 }]);
    assert.equal(after.net, 750);
});

test("a payment recorded in the group moves the standing at once, and a denied one moves nothing", () => {
    const paid: LedgerSettlement = { id: 21, friend_id: 1, amount: 450, direction: "user_paid_friend", date: "2026-12-17", status: "pending", group_id: 7, payment_mode: "upi" };
    const standing = groupStanding(7, goa, [paid]);
    assert.deepEqual(standing.people.map((person) => person.name), ["Aditi", "Vikram"]);
    assert.equal(standing.net, 1200);
    assert.equal(groupStanding(7, goa, [{ ...paid, status: "denied" }]).net, 750);
    // A payment recorded outside the group, or in another one, is not this group's.
    assert.equal(groupStanding(7, goa, [{ ...paid, group_id: undefined }]).net, 750);
    assert.equal(groupStanding(7, goa, [{ ...paid, group_id: 8 }]).net, 750);
});

test("a group lists its bills and its own payments, newest first, a payment above a bill of the same day", () => {
    const paid: LedgerSettlement = { id: 21, friend_id: 1, amount: 450, direction: "user_paid_friend", date: "2026-12-17", status: "pending", group_id: 7, payment_mode: "upi" };
    const entries = groupEntries(7, goa, [paid, { ...paid, id: 22, group_id: 8 }]);
    assert.deepEqual(entries.map((entry) => entry.key), ["settlement-21", "bill-13", "bill-11", "bill-12"]);
    assert.deepEqual(entries.map((entry) => entry.effect), [450, 1800, -900, -150]);
    assert.equal(entries[0].paymentMode, "upi");
    assert.equal(entries[0].status, "pending");
    assert.deepEqual(byMonth(entries).map((month) => month.entries.length), [4]);
});

test("a bill says who paid it, in the reader's words", () => {
    assert.equal(billPaidBy(goa[0]), "Nishant");
    assert.equal(billPaidBy(goa[2]), "You");
    assert.equal(billPaidBy({ ...goa[0], viewer_shares: [share(0, "You", 0, 100, true), share(2, "Aditi", 100, 100), share(3, "Vikram", 100, 100)] }), "Aditi and Vikram");
    // The reader's own bills, as written: nobody is owed by them, so they paid.
    assert.equal(billPaidBy(bills[0]), "You");
    assert.equal(billPaidBy({ ...bills[1], participants: [{ friend_id: 1, share_amount: 400, direction: "user_owes_friend", friend: { name: "Nishant" } }] }), "Nishant");
});

test("paise never drift: three people splitting ₹100 leaves no stray paisa", () => {
    const thirds: LedgerBill[] = [1, 2, 3].map((id) => ({ id, title: "Chai", date: "2026-12-01", total_amount: 100, group_id: 5, participants: [], viewer_shares: [share(0, "You", 100, 33.34, true), share(1, "Nishant", 0, 33.33), share(2, "Aditi", 0, 33.33)] }));
    const standing = groupStanding(5, thirds, []);
    assert.deepEqual(standing.people.map((person) => person.amount), [99.99, 99.99]);
    assert.equal(standing.net, 199.98);
});
