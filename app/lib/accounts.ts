/**
 * Account types and their canonical payment modes live together so adding an
 * account type cannot silently fall through to an unrelated mode.
 *
 * PAYMENT_MODES mirrors `canonicalModes` in
 * finnri-api/internal/http/payment_modes.go and `PAYMENT_MODES` in
 * finnri-app/lib/payment-modes.ts. The web does not send an inferred mode for
 * recognised account types; the API derives it from account_id. This map tells
 * the form when derivation is possible and is the compile-time drift guard.
 */

export type AccountType = "cash" | "upi" | "bank" | "credit_card" | "debit_card" | "wallet" | "other";

export const PAYMENT_MODES = ["Cash", "Bank Account", "UPI", "Credit Card", "Wallets"] as const;
export type PaymentMode = (typeof PAYMENT_MODES)[number];

export const ACCOUNT_TYPES: ReadonlyArray<{ value: AccountType; label: string }> = [
    { value: "cash", label: "Cash" },
    { value: "upi", label: "UPI" },
    { value: "bank", label: "Bank account" },
    { value: "credit_card", label: "Credit card" },
    { value: "debit_card", label: "Debit card" },
    { value: "wallet", label: "Wallet" },
    { value: "other", label: "Other" },
];

export const ACCOUNT_PAYMENT_MODES: Readonly<Record<AccountType, PaymentMode | null>> = {
    cash: "Cash",
    upi: "UPI",
    bank: "Bank Account",
    credit_card: "Credit Card",
    // A debit card draws directly from its bank account. The linked account
    // retains the more specific debit-card identity for account-level reports.
    debit_card: "Bank Account",
    wallet: "Wallets",
    // "Other" has no honest inference. The form asks the user explicitly.
    other: null,
};

export function paymentModeForAccountType(accountType: AccountType): PaymentMode | null {
    return ACCOUNT_PAYMENT_MODES[accountType];
}

export function resolvePaymentMode(value: string | null | undefined): PaymentMode | null {
    const normalized = value?.trim().toLowerCase();
    return PAYMENT_MODES.find((mode) => mode.toLowerCase() === normalized) || null;
}

export function creditCardPosition(outstanding: number | null | undefined) {
    const amount = Number.isFinite(outstanding) ? outstanding as number : 0;
    return amount < 0
        ? { label: "In credit", displayAmount: Math.abs(amount), owedAmount: 0 }
        : { label: "Outstanding", displayAmount: amount, owedAmount: amount };
}

/** The parts of an account the totals below read. */
type AccountForTotals = {
    id?: number;
    type: AccountType;
    balance: number;
    linked_account_id?: number | null;
    summary?: { running_balance?: number; entries_total?: number };
};

/**
 * A debit card or UPI account that pays from a bank account
 * (`linked_account_id`, finnri-api#154). It holds no money of its own: its
 * spends come off the bank account's balance, which the API already counts.
 * Absent from an API without linking, so nothing is linked there.
 */
export const isLinkedAccount = (account: Pick<AccountForTotals, "linked_account_id">) =>
    typeof account.linked_account_id === "number" && account.linked_account_id > 0;

/**
 * The "Cash & bank" tile: the balance of every account that holds money and
 * has one, and how many hold money with entries but no opening balance.
 * A linked debit card or UPI account is neither: it has no balance on
 * purpose, and its stored figure must not be added beside its bank's.
 */
export function assetTotals<T extends AccountForTotals>(accounts: T[]) {
    const assets = accounts.filter((account) => account.type !== "credit_card");
    const holding = assets.filter((account) => !isLinkedAccount(account));
    // Activity counts the account's own entries and those of the ways to pay
    // linked to it: a bank spent from only by its debit card has entries too.
    const hasActivity = (account: T) =>
        Boolean(account.summary?.entries_total) ||
        (account.id !== undefined &&
            accounts.some((way) => way.linked_account_id === account.id && Boolean(way.summary?.entries_total)));
    // An account with activity but no opening balance has no balance to add.
    const knownBalance = holding.reduce(
        (sum, account) => sum + (account.summary?.running_balance ?? (hasActivity(account) ? 0 : account.balance)),
        0,
    );
    const withoutBaseline = holding.filter(
        (account) => account.summary?.running_balance === undefined && hasActivity(account),
    ).length;
    return { assets, knownBalance, withoutBaseline, holdingCount: holding.length };
}

/**
 * The icon tint for an account: its colour when it is one. The app now
 * stores a drawn "Look" in the same field ("look:tint", finnri-app#216),
 * which is not a colour; that falls back to the muted default.
 */
export const accountTint = (color: string | null | undefined) =>
    color && /^#[0-9a-f]{3,8}$/i.test(color.trim()) ? color.trim() : undefined;
