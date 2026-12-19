import assert from "node:assert/strict";
import test from "node:test";
import { buildUpiURL, itemsTotalNote, claimedLine, NO_RUSH_LINE, noUpiLine, payNudgeLine, settleDate, settledLine, settleFailure, settleHeading, settleMoney, sourceFootnote, upiAmount } from "./settle";

test("settle money uses Indian grouping and always two paise digits", () => {
    assert.equal(settleMoney("1500.00"), "₹1,500");
    assert.equal(settleMoney("150000.00"), "₹1,50,000");
    assert.equal(settleMoney("1500.50"), "₹1,500.50");
    assert.equal(settleMoney("1500.05"), "₹1,500.05");
    assert.equal(settleMoney("junk"), "₹0");
});

test("UPI amounts always carry two decimals", () => {
    assert.equal(upiAmount("1500"), "1500.00");
    assert.equal(upiAmount("1500.5"), "1500.50");
    assert.equal(upiAmount("150000.00"), "150000.00");
});

test("the UPI link carries the payee, first name, amount and an encoded note", () => {
    const url = buildUpiURL({ upiId: "nishant@okhdfc", ownerName: "Nishant", amount: "1500.00" });
    assert.equal(url, "upi://pay?pa=nishant@okhdfc&pn=Nishant&am=1500.00&cu=INR&tn=Finnri%3A%20shared%20expenses");
});

test("the UPI link drops pn without a name and encodes odd characters", () => {
    const url = buildUpiURL({ upiId: " a.b-c@ybl ", ownerName: "", amount: "99.9" });
    assert.equal(url, "upi://pay?pa=a.b-c@ybl&am=99.90&cu=INR&tn=Finnri%3A%20shared%20expenses");
    const named = buildUpiURL({ upiId: "x@ybl", ownerName: "Ravi & Co", amount: 1 });
    assert.ok(named.includes("&pn=Ravi&"));
});

test("heading greets by name and falls back without names", () => {
    assert.equal(settleHeading({ owner_name: "Nishant", friend_name: "Rahul", amount: "1500.00" }), "Hi Rahul, your share with Nishant is ₹1,500");
    assert.equal(settleHeading({ owner_name: "Nishant", friend_name: "", amount: "1500.00" }), "Your share with Nishant is ₹1,500");
    assert.equal(settleHeading({ owner_name: "", friend_name: "Rahul", amount: "150000.00" }), "Hi Rahul, your share with your friend is ₹1,50,000");
    assert.equal(settleHeading({ owner_name: " ", friend_name: " ", amount: "10" }), "Your share with your friend is ₹10");
});

test("nothing on the page says owe or overdue (SPL-AUTOREMIND)", () => {
    const page = { owner_name: "Nishant", friend_name: "Rahul", amount: "1500.00" };
    for (const line of [settleHeading(page), NO_RUSH_LINE, payNudgeLine(page), noUpiLine(page), claimedLine(page)]) {
        assert.ok(!/\bowe|overdue/i.test(line), line);
    }
});

test("state lines name the owner or say your friend", () => {
    const named = { owner_name: "Nishant" };
    const blank = { owner_name: "" };
    assert.equal(settledLine(named), "You're all settled up with Nishant. 🎉");
    assert.equal(settledLine(blank), "You're all settled up with your friend. 🎉");
    assert.equal(claimedLine(named), "Thanks — Nishant will see it and mark it settled.");
    assert.equal(claimedLine(blank), "Thanks — your friend will see it and mark it settled.");
    assert.equal(payNudgeLine(named), "Paid? Tap I've paid so Nishant knows.");
    assert.equal(noUpiLine(named), "Nishant hasn't added a UPI ID yet — pay the way you usually do, then tap I've paid.");
    assert.equal(noUpiLine(blank), "Your friend hasn't added a UPI ID yet — pay the way you usually do, then tap I've paid.");
    assert.equal(sourceFootnote(named), "Based on what Nishant logged in Finnri.");
});

test("item dates read like 1 Dec", () => {
    const year = new Date().getFullYear();
    assert.equal(settleDate(`${year}-12-01`), "1 Dec");
});

test("only the server's verdict marks a link gone", () => {
    assert.equal(settleFailure(404), "gone");
    assert.equal(settleFailure(410), "gone");
    assert.equal(settleFailure(409), "settled");
    assert.equal(settleFailure(422), "invalid");
    for (const status of [undefined, 500, 502, 503, 400]) assert.equal(settleFailure(status), "retry", String(status));
});

test("itemsTotalNote explains a total the list doesn't add up to", () => {
    const items = [{ title: "Dinner", date: "2026-12-03", share: 300 }, { title: "Villa", date: "2026-12-01", share: "1200.00" }];
    assert.equal(itemsTotalNote({ amount: 1500, items }), null);
    assert.match(itemsTotalNote({ amount: 200, items }) ?? "", /payments already made/);
    assert.equal(itemsTotalNote({ amount: 200, items: [] }), null);
});

test("settleFailure: a fourth I've paid in a day is 'told', not a connection error", () => {
    assert.equal(settleFailure(429, "too_many_claims"), "told");
    assert.equal(settleFailure(429, "rate_limited"), "retry");
});
