/**
 * Free AI credit requests, as the admin queue shows them. A person asks for
 * some credits and says why; support gifts them (the amount asked or another)
 * or declines with one fixed reply the API owns.
 */

export type CreditRequestStatus = "pending" | "approved" | "declined" | "cancelled";

export type CreditRequest = {
    id: number;
    user_id: number;
    credits: number;
    reason: string;
    status: CreditRequestStatus;
    credits_granted: number;
    reply: string;
    grant_expires_at?: string | null;
    decided_at?: string | null;
    created_at: string;
};

export type CreditRequestItem = {
    request: CreditRequest;
    user: { id: number; username: string; email?: string; is_guest: boolean; is_test: boolean };
    credits_remaining?: number | null;
    past_approved: number;
    past_declined: number;
    past_credits_gifted: number;
};

export type CreditRequestPage = {
    requests: CreditRequestItem[];
    page: number;
    page_size: number;
    total: number;
    pending_count: number;
    decline_reply: string;
};

export const CREDIT_REQUEST_FILTERS: ReadonlyArray<{ value: CreditRequestStatus | "all"; label: string }> = [
    { value: "pending", label: "Waiting" },
    { value: "approved", label: "Gifted" },
    { value: "declined", label: "Declined" },
    { value: "cancelled", label: "Withdrawn" },
    { value: "all", label: "All" },
];

/** How long gifted credits last; "" means they never expire. */
export const CREDIT_GIFT_EXPIRY: ReadonlyArray<{ value: string; label: string; days: number | null }> = [
    { value: "", label: "Never expire", days: null },
    { value: "30", label: "Expire in 30 days", days: 30 },
    { value: "90", label: "Expire in 90 days", days: 90 },
];

export const MAX_CREDIT_GIFT = 10000;

const plural = (n: number, word: string) => `${n.toLocaleString("en-IN")} ${word}${n === 1 ? "" : "s"}`;

/** "First request", or how their earlier ones went — the context for this one. */
export function creditRequestHistoryLine(item: Pick<CreditRequestItem, "past_approved" | "past_declined" | "past_credits_gifted">): string {
    const { past_approved: approved, past_declined: declined, past_credits_gifted: gifted } = item;
    if (approved <= 0 && declined <= 0) return "First request";
    const parts: string[] = [];
    if (approved > 0) parts.push(`${plural(approved, "gift")} before (${plural(gifted, "credit")})`);
    if (declined > 0) parts.push(`${plural(declined, "decline")} before`);
    return parts.join(" · ");
}

/** The approve body: the amount, and an expiry when one was picked. */
export function creditGiftBody(credits: number, expiryDays: number | null, now = new Date()): { credits: number; expires_at?: string } {
    if (expiryDays == null) return { credits };
    return { credits, expires_at: new Date(now.getTime() + expiryDays * 86_400_000).toISOString() };
}

/** Why the gift button is off, or null when the amount can be sent. */
export function creditGiftProblem(text: string): string | null {
    if (!/^\d+$/.test(text.trim())) return "Enter a whole number of credits";
    const credits = Number(text.trim());
    if (credits < 1 || credits > MAX_CREDIT_GIFT) return `Between 1 and ${MAX_CREDIT_GIFT.toLocaleString("en-IN")} credits`;
    return null;
}

/** The outcome line under a decided request. */
export function creditRequestOutcome(request: CreditRequest): string {
    switch (request.status) {
        case "approved":
            return request.credits_granted === request.credits
                ? `Gifted ${plural(request.credits_granted, "credit")}`
                : `Gifted ${plural(request.credits_granted, "credit")} (asked for ${request.credits.toLocaleString("en-IN")})`;
        case "declined":
            return `Declined: “${request.reply}”`;
        case "cancelled":
            return "Withdrawn by the person";
        default:
            return "Waiting for a decision";
    }
}
