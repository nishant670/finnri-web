import { formatDate, formatMoney } from "./format";

/**
 * The public settle-up page (`/settle/[token]`): someone who owes a Finnri
 * user opens a link, sees what they owe and pays by UPI. Finnri never holds
 * or moves money; the Pay button only opens the payer's own UPI app.
 *
 * Everything here is pure so `npm test` covers the copy, the money and the
 * UPI link without a browser.
 */

export interface SettleItem {
    title: string;
    date: string;
    share: string | number;
    group_name?: string;
}

/** `GET /v1/split/share/:token`. Money values are rupees; the API sends JSON numbers (1500), older code strings ("1500.00"). */
export interface SettlePage {
    state: "open" | "settled";
    owner_name: string;
    friend_name: string;
    amount: string | number;
    currency: string;
    upi_id?: string;
    items: SettleItem[];
    claim_pending: boolean;
    expires_at: string;
}

export const UPI_NOTE = "Finnri: shared expenses";

function toAmount(value: string | number | null | undefined): number {
    const amount = typeof value === "string" ? Number(value.replace(/[\s,]/g, "")) : Number(value ?? 0);
    return Number.isFinite(amount) ? amount : 0;
}

/**
 * Rupees with Indian grouping: ₹1,500, ₹1,50,000, ₹1,500.50. Whole rupees
 * go through `formatMoney` unchanged; paise are always two digits, so an
 * amount someone is about to pay never reads "₹1,500.5".
 */
export function settleMoney(value: string | number | null | undefined): string {
    const amount = toAmount(value);
    const paise = Math.round(amount * 100);
    if (paise % 100 === 0) return formatMoney(paise / 100);
    return new Intl.NumberFormat("en-IN", { style: "currency", currency: "INR", minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(paise / 100);
}

/**
 * The list is recent expenses only; the total also nets payments already made
 * and money in groups the friend shares. When the two disagree the page says
 * why, rather than showing a total its own list can't add up to.
 */
export function itemsTotalNote(page: Pick<SettlePage, "amount" | "items">): string | null {
    if (page.items.length === 0) return null;
    const listed = page.items.reduce((sum, item) => sum + Math.round(toAmount(item.share) * 100), 0);
    if (listed === Math.round(toAmount(page.amount) * 100)) return null;
    return "The total also counts payments already made and other shared costs.";
}

/** "1 Dec" (with the year when it is not this year). */
export function settleDate(value: string): string {
    return formatDate(value);
}

/** The amount as UPI wants it: always two decimals, no grouping. */
export function upiAmount(value: string | number): string {
    return (Math.round(toAmount(value) * 100) / 100).toFixed(2);
}

/** A display name, or "" for a blank one. Only the first word is used. */
function firstWord(name: string | null | undefined): string {
    return name?.trim().split(/\s+/)[0] ?? "";
}

// UPI apps read the query as `key=value` pairs and some are strict about it,
// so every value is percent-encoded — but `@` in the payee address is left
// alone: several apps fail to match an encoded `%40` handle.
function upiParam(value: string): string {
    return encodeURIComponent(value).replace(/%40/g, "@");
}

/**
 * The Pay button's link. Nothing here is printed on the page: owner decision
 * S3 keeps the UPI ID inside the link only. `pn` is left out when the owner
 * has no usable first name; the payer's app shows the bank-registered name
 * either way.
 */
export function buildUpiURL({ upiId, ownerName, amount }: { upiId: string; ownerName: string; amount: string | number }): string {
    const parts = [`pa=${upiParam(upiId.trim())}`];
    const payee = firstWord(ownerName);
    if (payee) parts.push(`pn=${upiParam(payee)}`);
    parts.push(`am=${upiAmount(amount)}`, "cu=INR", `tn=${upiParam(UPI_NOTE)}`);
    return `upi://pay?${parts.join("&")}`;
}

/** Who is owed, mid-sentence: "Nishant" or "your friend". */
export function ownerLabel(page: Pick<SettlePage, "owner_name">): string {
    return firstWord(page.owner_name) || "your friend";
}

/** The same, at the start of a sentence. */
export function ownerLabelStart(page: Pick<SettlePage, "owner_name">): string {
    const label = ownerLabel(page);
    return label.charAt(0).toUpperCase() + label.slice(1);
}

/**
 * "Hi Rahul, your share with Nishant is ₹1,500", dropping the greeting without
 * a name. Friendly and guilt-free for both people (SPL-AUTOREMIND, owner 19 Dec
 * 2026): never "you owe".
 */
export function settleHeading(page: Pick<SettlePage, "owner_name" | "friend_name" | "amount">): string {
    const friend = firstWord(page.friend_name);
    const share = `your share with ${ownerLabel(page)} is ${settleMoney(page.amount)}`;
    return friend ? `Hi ${friend}, ${share}` : share.charAt(0).toUpperCase() + share.slice(1);
}

/** Under the heading: no hurry, from either side. */
export const NO_RUSH_LINE = "No rush. Settle whenever it suits you.";

export function settledLine(page: Pick<SettlePage, "owner_name">): string {
    return `You're all settled up with ${ownerLabel(page)}. 🎉`;
}

export function claimedLine(page: Pick<SettlePage, "owner_name">): string {
    return `Thanks — ${ownerLabel(page)} will see it and mark it settled.`;
}

export function payNudgeLine(page: Pick<SettlePage, "owner_name">): string {
    return `Paid? Tap I've paid so ${ownerLabel(page)} knows.`;
}

export function noUpiLine(page: Pick<SettlePage, "owner_name">): string {
    return `${ownerLabelStart(page)} hasn't added a UPI ID yet — pay the way you usually do, then tap I've paid.`;
}

export function sourceFootnote(page: Pick<SettlePage, "owner_name">): string {
    return `Based on what ${ownerLabel(page)} logged in Finnri.`;
}

/**
 * Where a failed request leaves the page.
 *
 * "gone" is the server's verdict (404 never existed, 410 revoked or expired).
 * "settled" is a claim that raced a settle-up (409). "invalid" is a refused
 * amount (422). Everything else — offline, the API down, a 5xx, the proxy's
 * 502 — is "retry": no verdict at all, so the page must not say the link is
 * dead.
 */
export type SettleFailure = "gone" | "settled" | "invalid" | "told" | "retry";

export function settleFailure(status: number | undefined, code?: unknown): SettleFailure {
    if (status === 404 || status === 410) return "gone";
    if (status === 409 || code === "share_already_settled") return "settled";
    if (status === 422) return "invalid";
    // Three "I've paid" taps already today: the friend has been told.
    if (code === "too_many_claims") return "told";
    return "retry";
}

export const TOLD_LINE = "You've already told them today. They'll see it when they next open Finnri.";

export const GONE_LINE = "This link has expired or was turned off. Ask your friend for a new one.";
