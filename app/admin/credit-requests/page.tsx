"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { Gift, HandHeart, X } from "lucide-react";
import StatTile from "@/app/components/admin/StatTile";
import RoleGate from "@/app/components/admin/RoleGate";
import ConfirmDialog from "@/app/components/ui/ConfirmDialog";
import { PageSkeleton } from "@/app/components/ui/Skeleton";
import { useToast } from "@/app/components/ui/Toast";
import { AdminAPI, AdminAPIError, withQuery } from "@/app/lib/admin-api";
import {
    CREDIT_GIFT_EXPIRY,
    CREDIT_REQUEST_FILTERS,
    creditGiftBody,
    creditGiftProblem,
    creditRequestHistoryLine,
    creditRequestOutcome,
    type CreditRequestItem,
    type CreditRequestPage,
    type CreditRequestStatus,
} from "@/app/lib/credit-requests";
import { formatDate } from "@/app/lib/format";
import { cn } from "@/app/lib/utils";

const PAGE_SIZE = 50;

type Pending = { kind: "gift" | "decline"; item: CreditRequestItem; credits: number; expiryDays: number | null };

/** People asking for free AI credits: gift them, or decline with the fixed reply. */
export default function CreditRequestsPage() {
    const { toast } = useToast();
    const [status, setStatus] = useState<CreditRequestStatus | "all">("pending");
    const [pageNumber, setPageNumber] = useState(1);
    const [page, setPage] = useState<CreditRequestPage | null>(null);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState("");
    // Per-request drafts: the amount to gift and how long it lasts.
    const [amounts, setAmounts] = useState<Record<number, string>>({});
    const [expiries, setExpiries] = useState<Record<number, string>>({});
    const [confirming, setConfirming] = useState<Pending | null>(null);
    const [busy, setBusy] = useState(false);

    // Clears nothing it didn't set: a failed decision's message must outlive
    // the reload that follows it.
    const load = useCallback(async () => {
        setLoading(true);
        try {
            setPage(await AdminAPI.get<CreditRequestPage>(withQuery("credit-requests", { status, page: pageNumber, page_size: PAGE_SIZE })));
        } catch (reason) {
            setError(reason instanceof Error ? reason.message : "Unable to load credit requests");
        } finally {
            setLoading(false);
        }
    }, [status, pageNumber]);
    useEffect(() => {
        void load();
    }, [load]);

    async function decide() {
        if (!confirming) return;
        const { kind, item } = confirming;
        setBusy(true);
        setError("");
        try {
            if (kind === "gift") {
                await AdminAPI.post(`credit-requests/${item.request.id}/approve`, creditGiftBody(confirming.credits, confirming.expiryDays));
                toast({ title: `Gifted ${confirming.credits.toLocaleString("en-IN")} credits to ${item.user.username}` });
            } else {
                await AdminAPI.post(`credit-requests/${item.request.id}/decline`, {});
                toast({ title: `Declined ${item.user.username}'s request` });
            }
        } catch (reason) {
            const decidedElsewhere = reason instanceof AdminAPIError && reason.status === 409;
            setError(
                decidedElsewhere
                    ? "That request was already decided (maybe in another tab, or withdrawn). The list is refreshed."
                    : reason instanceof Error
                      ? reason.message
                      : "Unable to save the decision",
            );
        } finally {
            setBusy(false);
            setConfirming(null);
            void load();
        }
    }

    if (loading && !page) return <PageSkeleton />;
    const items = page?.requests ?? [];
    const declineReply = page?.decline_reply ?? "Sorry, we can't accept your request this time.";

    return (
        <div className="space-y-7">
            <header>
                <h1 className="font-display text-[30px] font-bold leading-tight max-lg:sr-only sm:text-[34px]">Credit requests</h1>
                <p className="mt-2 text-sm text-muted">
                    People who asked for free AI credits from the app. Gift what they asked for (or another amount), or decline with the fixed reply.
                </p>
            </header>

            <section className="grid grid-cols-2 gap-3 sm:gap-4 xl:grid-cols-4">
                <StatTile label="Waiting" value={page?.pending_count ?? 0} />
                <StatTile label={`${CREDIT_REQUEST_FILTERS.find((f) => f.value === status)?.label ?? ""} in total`} value={page?.total ?? 0} />
            </section>

            <div className="flex flex-wrap gap-2" role="tablist" aria-label="Request status">
                {CREDIT_REQUEST_FILTERS.map((filter) => (
                    <button
                        key={filter.value}
                        role="tab"
                        aria-selected={status === filter.value}
                        onClick={() => {
                            setStatus(filter.value);
                            setPageNumber(1);
                            setError("");
                        }}
                        className={cn(
                            "h-10 rounded-full border px-4 text-sm font-bold",
                            status === filter.value ? "border-accent bg-selected text-accent" : "border-border bg-card hover:bg-track",
                        )}
                    >
                        {filter.label}
                        {filter.value === "pending" && page?.pending_count ? ` (${page.pending_count})` : ""}
                    </button>
                ))}
            </div>

            {error && <div className="rounded-xl bg-negative/10 p-4 text-sm text-negative">{error}</div>}

            <section className="grid gap-4 xl:grid-cols-2">
                {items.map((item) => {
                    const { request, user } = item;
                    const amountText = amounts[request.id] ?? String(request.credits);
                    const expiryValue = expiries[request.id] ?? "";
                    const problem = creditGiftProblem(amountText);
                    const expiryDays = CREDIT_GIFT_EXPIRY.find((option) => option.value === expiryValue)?.days ?? null;
                    return (
                        <article key={request.id} className="rounded-2xl border border-border bg-card p-6" data-testid={`credit-request-${request.id}`}>
                            <div className="flex items-start justify-between gap-4">
                                <div className="flex gap-3">
                                    <span className="grid h-10 w-10 shrink-0 place-items-center rounded-[10px] bg-selected text-accent">
                                        <HandHeart className="h-4 w-4" />
                                    </span>
                                    <div>
                                        <Link href={`/admin/users/${user.id}`} className="font-bold hover:text-accent">
                                            {user.username}
                                        </Link>
                                        <p className="mt-0.5 text-xs text-muted">
                                            {[user.email, user.is_guest ? "Guest" : null, user.is_test ? "Test user" : null].filter(Boolean).join(" · ") || "Account"}
                                        </p>
                                    </div>
                                </div>
                                <div className="text-right">
                                    <p className="font-display text-2xl font-bold leading-none">{request.credits.toLocaleString("en-IN")}</p>
                                    <p className="mt-1 text-xs text-muted">credits asked</p>
                                </div>
                            </div>

                            <p className="mt-5 whitespace-pre-wrap text-sm leading-6">{request.reason}</p>

                            <dl className="mt-5 grid grid-cols-2 gap-3 border-t border-border pt-4 text-xs sm:grid-cols-3">
                                <div>
                                    <dt className="text-muted">Asked</dt>
                                    <dd className="mt-0.5 font-semibold">{formatDate(request.created_at)}</dd>
                                </div>
                                <div>
                                    <dt className="text-muted">Credits now</dt>
                                    <dd className="mt-0.5 font-semibold">{item.credits_remaining != null ? item.credits_remaining.toLocaleString("en-IN") : "—"}</dd>
                                </div>
                                <div>
                                    <dt className="text-muted">Before</dt>
                                    <dd className="mt-0.5 font-semibold">{creditRequestHistoryLine(item)}</dd>
                                </div>
                            </dl>

                            {request.status === "pending" ? (
                                <RoleGate minimum="support" fallback={<p className="mt-4 text-xs font-bold text-accent">Waiting for a decision</p>}>
                                    <div className="mt-5 grid gap-3 sm:grid-cols-[0.7fr_1fr_auto_auto]">
                                        <label className="block">
                                            <span className="sr-only">Credits to gift</span>
                                            <input
                                                inputMode="numeric"
                                                value={amountText}
                                                onChange={(event) => setAmounts((current) => ({ ...current, [request.id]: event.target.value.replace(/[^0-9]/g, "") }))}
                                                aria-invalid={Boolean(problem)}
                                                className="min-h-10 w-full rounded-xl border border-border bg-background px-3 text-sm font-bold"
                                            />
                                        </label>
                                        <select
                                            value={expiryValue}
                                            onChange={(event) => setExpiries((current) => ({ ...current, [request.id]: event.target.value }))}
                                            aria-label="When the gifted credits expire"
                                            className="min-h-10 rounded-xl border border-border bg-background px-3 text-xs font-bold"
                                        >
                                            {CREDIT_GIFT_EXPIRY.map((option) => (
                                                <option key={option.value} value={option.value}>
                                                    {option.label}
                                                </option>
                                            ))}
                                        </select>
                                        <button
                                            disabled={Boolean(problem)}
                                            onClick={() => setConfirming({ kind: "gift", item, credits: Number(amountText), expiryDays })}
                                            className="inline-flex h-10 items-center justify-center gap-2 rounded-full bg-accent px-4 text-sm font-bold text-on-accent disabled:opacity-50"
                                        >
                                            <Gift className="h-4 w-4" />
                                            Gift
                                        </button>
                                        <button
                                            onClick={() => setConfirming({ kind: "decline", item, credits: request.credits, expiryDays: null })}
                                            className="inline-flex h-10 items-center justify-center gap-2 rounded-full border border-border px-4 text-sm font-bold hover:bg-track"
                                        >
                                            <X className="h-4 w-4" />
                                            Decline
                                        </button>
                                    </div>
                                    {problem && <p className="mt-2 text-xs text-negative">{problem}</p>}
                                </RoleGate>
                            ) : (
                                <p className={cn("mt-4 text-xs font-bold", request.status === "approved" ? "text-positive" : "text-muted")}>
                                    {creditRequestOutcome(request)}
                                    {request.decided_at ? ` · ${formatDate(request.decided_at)}` : ""}
                                </p>
                            )}
                        </article>
                    );
                })}
                {!items.length && (
                    <div className="col-span-full rounded-2xl border border-dashed border-border p-12 text-center text-muted">
                        {status === "pending" ? "No one is waiting. New requests from the app land here." : "No requests match this filter."}
                    </div>
                )}
            </section>

            {page && page.total > page.page_size && (
                <nav className="flex items-center justify-between gap-3 text-sm" aria-label="Pages">
                    <span className="text-muted">
                        {(page.page - 1) * page.page_size + 1}–{Math.min(page.page * page.page_size, page.total)} of {page.total}
                    </span>
                    <div className="flex gap-2">
                        <button
                            disabled={page.page <= 1 || loading}
                            onClick={() => setPageNumber((n) => Math.max(1, n - 1))}
                            className="h-10 rounded-full border border-border px-4 font-bold hover:bg-track disabled:opacity-50"
                        >
                            Previous
                        </button>
                        <button
                            disabled={page.page * page.page_size >= page.total || loading}
                            onClick={() => setPageNumber((n) => n + 1)}
                            className="h-10 rounded-full border border-border px-4 font-bold hover:bg-track disabled:opacity-50"
                        >
                            Next
                        </button>
                    </div>
                </nav>
            )}

            <ConfirmDialog
                open={confirming !== null}
                busy={busy}
                destructive={confirming?.kind === "decline"}
                title={
                    confirming?.kind === "gift"
                        ? `Gift ${confirming.credits.toLocaleString("en-IN")} credits to ${confirming.item.user.username}?`
                        : `Decline ${confirming?.item.user.username ?? ""}'s request?`
                }
                description={
                    confirming?.kind === "gift"
                        ? `They get the credits now${confirming.expiryDays ? `, valid for ${confirming.expiryDays} days` : ""}, and a notification saying the request was approved.`
                        : `They'll get this reply: “${declineReply}” They can ask again in a week.`
                }
                confirmLabel={confirming?.kind === "gift" ? "Gift credits" : "Decline"}
                onConfirm={decide}
                onClose={() => !busy && setConfirming(null)}
            />
        </div>
    );
}
