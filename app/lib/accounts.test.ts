import assert from "node:assert/strict";
import test from "node:test";
import { ACCOUNT_PAYMENT_MODES, ACCOUNT_TYPES, PAYMENT_MODES, accountTint, assetTotals, creditCardPosition, paymentModeForAccountType, resolvePaymentMode } from "./accounts";

test("every account type has an explicit payment-mode decision", () => {
    assert.deepEqual(Object.keys(ACCOUNT_PAYMENT_MODES), ACCOUNT_TYPES.map((account) => account.value));
    assert.equal(paymentModeForAccountType("bank"), "Bank Account");
    assert.equal(paymentModeForAccountType("debit_card"), "Bank Account");
    assert.equal(paymentModeForAccountType("credit_card"), "Credit Card");
    assert.equal(paymentModeForAccountType("other"), null);
});

test("payment mode parsing accepts only the canonical vocabulary", () => {
    for (const mode of PAYMENT_MODES) assert.equal(resolvePaymentMode(` ${mode.toLowerCase()} `), mode);
    assert.equal(resolvePaymentMode("Debit Card"), null);
    assert.equal(resolvePaymentMode(""), null);
});

test("credit-card positions distinguish debt from an overpayment", () => {
    assert.deepEqual(creditCardPosition(13512), { label: "Outstanding", displayAmount: 13512, owedAmount: 13512 });
    assert.deepEqual(creditCardPosition(-13512), { label: "In credit", displayAmount: 13512, owedAmount: 0 });
    assert.deepEqual(creditCardPosition(undefined), { label: "Outstanding", displayAmount: 0, owedAmount: 0 });
});

test("a linked debit card or UPI account adds no balance and is not missing one", () => {
    const bank = { type: "bank" as const, balance: 100000, summary: { running_balance: 113535, entries_total: 4 } };
    // Linked: no running balance on purpose, and an old stored figure.
    const debit = { type: "debit_card" as const, balance: 113535, linked_account_id: 1, summary: { entries_total: 3 } };
    const upi = { type: "upi" as const, balance: 0, linked_account_id: 1, summary: { entries_total: 9 } };
    const unlinkedWallet = { type: "wallet" as const, balance: 0, linked_account_id: null, summary: { entries_total: 2 } };
    const card = { type: "credit_card" as const, balance: 5000 };

    const totals = assetTotals([bank, debit, upi, unlinkedWallet, card]);
    assert.equal(totals.knownBalance, 113535);
    // Only the wallet has entries and genuinely no opening balance.
    assert.equal(totals.withoutBaseline, 1);
    assert.equal(totals.assets.length, 4);
    assert.equal(totals.holdingCount, 2);

    // An API without linking sends no linked_account_id: nothing changes.
    const old = assetTotals([bank, { type: "debit_card" as const, balance: 0, summary: { entries_total: 3 } }]);
    assert.equal(old.withoutBaseline, 1);
});

test("a bank spent from only through its linked card still needs an opening balance", () => {
    const bank = { id: 7, type: "bank" as const, balance: 0, summary: { entries_total: 0 } };
    const debit = { id: 8, type: "debit_card" as const, balance: 0, linked_account_id: 7, summary: { entries_total: 5 } };
    const totals = assetTotals([bank, debit]);
    assert.equal(totals.withoutBaseline, 1);
    assert.equal(totals.knownBalance, 0);
});

test("an account's tint is its colour, and a Look is not one", () => {
    assert.equal(accountTint("#42A5F5"), "#42A5F5");
    assert.equal(accountTint("look:tint"), undefined);
    assert.equal(accountTint(""), undefined);
});
