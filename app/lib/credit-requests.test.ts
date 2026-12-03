import assert from "node:assert/strict";
import test from "node:test";
import { creditGiftBody, creditGiftProblem, creditRequestHistoryLine, creditRequestOutcome, type CreditRequest } from "./credit-requests";

const request = (overrides: Partial<CreditRequest>): CreditRequest => ({
    id: 1,
    user_id: 7,
    credits: 200,
    reason: "Scanning a month of trip bills.",
    status: "pending",
    credits_granted: 0,
    reply: "",
    created_at: "2026-12-02T05:00:00Z",
    ...overrides,
});

test("history line gives the context for a new ask", () => {
    assert.equal(creditRequestHistoryLine({ past_approved: 0, past_declined: 0, past_credits_gifted: 0 }), "First request");
    assert.equal(
        creditRequestHistoryLine({ past_approved: 2, past_declined: 1, past_credits_gifted: 1500 }),
        "2 gifts before (1,500 credits) · 1 decline before",
    );
});

test("gift body carries an expiry only when one was picked", () => {
    const now = new Date("2026-12-02T00:00:00Z");
    assert.deepEqual(creditGiftBody(150, null, now), { credits: 150 });
    assert.deepEqual(creditGiftBody(150, 30, now), { credits: 150, expires_at: "2027-01-01T00:00:00.000Z" });
});

test("gift amount must be a whole number in range", () => {
    assert.equal(creditGiftProblem("150"), null);
    assert.equal(creditGiftProblem("1.5"), "Enter a whole number of credits");
    assert.equal(creditGiftProblem("0"), "Between 1 and 10,000 credits");
    assert.equal(creditGiftProblem("20000"), "Between 1 and 10,000 credits");
});

test("outcome says what was given against what was asked", () => {
    assert.equal(creditRequestOutcome(request({ status: "approved", credits_granted: 200 })), "Gifted 200 credits");
    assert.equal(creditRequestOutcome(request({ status: "approved", credits_granted: 100 })), "Gifted 100 credits (asked for 200)");
    assert.equal(creditRequestOutcome(request({ status: "declined", reply: "Sorry." })), "Declined: “Sorry.”");
});
