import assert from "node:assert/strict";
import test from "node:test";
import { netCashflow, transactionMerchantLine, transactionName } from "./transaction-display";

test("the title leads, as in the app", () => {
    assert.equal(transactionName({ title: "Protein supplements", merchant: "Blinkit" }), "Protein supplements");
    assert.equal(transactionMerchantLine({ title: "Protein supplements", merchant: "Blinkit" }), "Blinkit");
});

test("falls back to the merchant, then the category, when there is no title", () => {
    assert.equal(transactionName({ title: "  ", merchant: "Blinkit", category: "Shopping" }), "Blinkit");
    assert.equal(transactionName({ title: "", merchant: "", category: "Shopping" }), "Shopping");
    assert.equal(transactionName({}), "Untitled");
    assert.equal(transactionMerchantLine({ title: "", merchant: "Blinkit" }), null);
});

test("a merchant that repeats the title is not shown twice", () => {
    assert.equal(transactionMerchantLine({ title: "Swiggy", merchant: "swiggy" }), null);
});

test("net cash flow shows only once income is logged", () => {
    assert.equal(netCashflow(0, -121311), null);
    assert.equal(netCashflow(Number.NaN, -10), null);
    assert.deepEqual(netCashflow(50000, -12000), { negative: true, amount: 12000 });
    assert.deepEqual(netCashflow(50000, 8000), { negative: false, amount: 8000 });
});
