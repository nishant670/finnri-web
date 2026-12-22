"use client";

import axios from "axios";
import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { Check, Copy, Loader2, RefreshCw } from "lucide-react";
import BrandMark from "@/app/components/ui/BrandMark";
import { isApiUnreachable, SettleAPI } from "@/app/lib/api";
import {
    itemsTotalNote,
    buildUpiURL,
    claimedLine,
    GONE_LINE,
    NO_RUSH_LINE,
    TOLD_LINE,
    noUpiLine,
    payNudgeLine,
    settleDate,
    settledLine,
    settleFailure,
    settleHeading,
    settleMoney,
    sourceFootnote,
    type SettlePage,
} from "@/app/lib/settle";
import { invitePlatform, type InvitePlatform } from "@/app/lib/split-invite";
import { PLAY_STORE_LISTED, PLAY_STORE_URL } from "@/app/lib/site";

/**
 * Someone a Finnri user shared a balance with, usually from WhatsApp and with
 * no account. Finnri never holds or moves money: Pay only opens the payer's
 * own UPI app, and "I've paid" only tells the owner, who records it.
 *
 * As on the invite page, "gone" (the server said 404/410) and "retry" (no
 * answer at all) are kept apart: a connection blip must not tell someone a
 * good link is dead.
 */
type Phase =
    | { name: "loading" }
    | { name: "open"; page: SettlePage }
    | { name: "settled"; page: SettlePage }
    | { name: "gone" }
    | { name: "retry" };

function failureStatus(error: unknown): number | undefined {
    if (!axios.isAxiosError(error) || isApiUnreachable(error)) return undefined;
    return error.response?.status;
}

function failureCode(error: unknown): unknown {
    return axios.isAxiosError(error) ? (error.response?.data as { error?: unknown } | undefined)?.error : undefined;
}

export default function SettleClient({ token }: { token: string }) {
    const [phase, setPhase] = useState<Phase>({ name: "loading" });
    const [claimed, setClaimed] = useState(false);
    const [claiming, setClaiming] = useState(false);
    const [claimError, setClaimError] = useState("");
    const [payTapped, setPayTapped] = useState(false);
    const [copied, setCopied] = useState<"idle" | "copied" | "failed">("idle");
    // Read after mount so the server render and the first client render agree.
    const [platform, setPlatform] = useState<InvitePlatform>("other");
    useEffect(() => { setPlatform(invitePlatform(navigator.userAgent, navigator.maxTouchPoints)); }, []);

    const load = useCallback(async () => {
        setPhase({ name: "loading" });
        try {
            const { data } = await SettleAPI.get(token);
            if (data.state === "settled") {
                setPhase({ name: "settled", page: data });
            } else {
                setClaimed(data.claim_pending);
                setPhase({ name: "open", page: data });
            }
        } catch (error) {
            setPhase(settleFailure(failureStatus(error)) === "gone" ? { name: "gone" } : { name: "retry" });
        }
    }, [token]);

    useEffect(() => { void load(); }, [load]);

    const markPaid = async () => {
        if (phase.name !== "open") return;
        setClaiming(true);
        setClaimError("");
        try {
            await SettleAPI.markPaid(token);
            setClaimed(true);
        } catch (error) {
            const failure = settleFailure(failureStatus(error), failureCode(error));
            if (failure === "gone") setPhase({ name: "gone" });
            else if (failure === "settled") setPhase({ name: "settled", page: phase.page });
            else if (failure === "told") setClaimError(TOLD_LINE);
            else setClaimError("That didn't go through. Check your connection and try again.");
        } finally {
            setClaiming(false);
        }
    };

    const copyUpiID = async (upiID: string) => {
        try {
            await navigator.clipboard.writeText(upiID);
            setCopied("copied");
            return;
        } catch {
            // In-app browsers and some desktop setups refuse the async
            // clipboard; the old copy command still works in most of them.
        }
        const scratch = document.createElement("textarea");
        scratch.value = upiID;
        scratch.setAttribute("readonly", "");
        scratch.style.position = "fixed";
        scratch.style.opacity = "0";
        document.body.appendChild(scratch);
        scratch.select();
        let ok = false;
        try { ok = document.execCommand("copy"); } catch { ok = false; }
        scratch.remove();
        setCopied(ok ? "copied" : "failed");
    };

    return (
        <main className="font-body flex min-h-screen flex-col items-center bg-background px-4 py-8 text-foreground sm:py-12">
            <section className="w-full max-w-md overflow-hidden rounded-3xl border border-border bg-card shadow-xl">
                <div className="p-6 sm:p-8">
                    {phase.name === "loading" && (
                        <div className="py-10 text-center" role="status">
                            <Loader2 className="mx-auto h-7 w-7 animate-spin text-accent" />
                            <span className="sr-only">Loading</span>
                        </div>
                    )}

                    {phase.name === "open" && (
                        <>
                            <p className="text-xs font-bold uppercase tracking-[0.14em] text-eyebrow">Settle up</p>
                            <h1 className="mt-3 text-3xl font-bold leading-tight font-display">{settleHeading(phase.page)}</h1>
                            <p className="mt-2 text-sm text-muted">{NO_RUSH_LINE}</p>

                            {phase.page.items.length > 0 && (
                                <div className="mt-6">
                                    <h2 className="text-sm font-bold text-muted">Recent shared expenses</h2>
                                    <ul className="mt-2 divide-y divide-border">
                                        {phase.page.items.map((item, index) => (
                                            <li key={`${item.date}-${index}`} className="flex items-baseline justify-between gap-4 py-3">
                                                <span className="min-w-0">
                                                    <span className="block truncate font-semibold">{item.title}</span>
                                                    <span className="block text-xs text-muted">{settleDate(item.date)}{item.group_name ? ` · ${item.group_name}` : ""}</span>
                                                </span>
                                                <span className="shrink-0 font-semibold tabular-nums">{settleMoney(item.share)}</span>
                                            </li>
                                        ))}
                                    </ul>
                                    {itemsTotalNote(phase.page) ? <p className="mt-1 text-xs text-muted">{itemsTotalNote(phase.page)}</p> : null}
                                </div>
                            )}
                            <p className="mt-3 text-xs text-muted">{sourceFootnote(phase.page)}</p>

                            {claimed ? (
                                <p role="status" className="mt-7 flex items-start gap-2 rounded-2xl bg-positive/10 p-4 text-sm font-semibold text-positive">
                                    <Check className="mt-0.5 h-4 w-4 shrink-0" />{claimedLine(phase.page)}
                                </p>
                            ) : (
                                <div className="mt-7 grid gap-3">
                                    {phase.page.upi_id ? (
                                        <>
                                            {/* The UPI ID lives only in this link, never as text (S3). */}
                                            <a
                                                href={buildUpiURL({ upiId: phase.page.upi_id, ownerName: phase.page.owner_name, amount: phase.page.amount })}
                                                onClick={() => setPayTapped(true)}
                                                className="inline-flex min-h-14 items-center justify-center rounded-full bg-accent px-6 font-bold text-on-accent"
                                            >
                                                Pay {settleMoney(phase.page.amount)} by UPI
                                            </a>
                                            {platform === "other" && (
                                                <button
                                                    type="button"
                                                    onClick={() => void copyUpiID(phase.page.upi_id ?? "")}
                                                    className="inline-flex min-h-10 items-center justify-center gap-1.5 text-sm font-bold text-eyebrow hover:underline"
                                                >
                                                    {copied === "copied" ? <><Check className="h-4 w-4" />Copied</> : <><Copy className="h-4 w-4" />Copy UPI ID</>}
                                                </button>
                                            )}
                                            {copied === "failed" && <p role="alert" className="text-center text-xs text-muted">Couldn&apos;t copy here. Open this link on your phone to pay.</p>}
                                            {payTapped && <p role="status" className="text-center text-sm font-semibold">{payNudgeLine(phase.page)}</p>}
                                        </>
                                    ) : (
                                        <p className="rounded-2xl bg-accent/10 p-4 text-sm leading-6">{noUpiLine(phase.page)}</p>
                                    )}
                                    <button
                                        type="button"
                                        disabled={claiming}
                                        onClick={() => void markPaid()}
                                        className={`inline-flex min-h-14 items-center justify-center gap-2 rounded-full px-6 font-bold disabled:opacity-60 ${phase.page.upi_id ? "border border-border" : "bg-accent text-on-accent"}`}
                                    >
                                        {claiming ? <Loader2 className="h-5 w-5 animate-spin" /> : "I've paid"}
                                    </button>
                                    {claimError && <p role="alert" className="text-center text-sm font-semibold text-negative">{claimError}</p>}
                                </div>
                            )}
                        </>
                    )}

                    {phase.name === "settled" && (
                        <div className="py-6 text-center">
                            <h1 className="text-2xl font-bold leading-tight font-display">{settledLine(phase.page)}</h1>
                        </div>
                    )}

                    {phase.name === "gone" && (
                        <div className="py-6 text-center">
                            <h1 className="text-2xl font-bold leading-tight font-display">{GONE_LINE}</h1>
                        </div>
                    )}

                    {phase.name === "retry" && (
                        <div className="py-6 text-center">
                            <h1 className="text-2xl font-bold leading-tight font-display">We couldn&apos;t load this.</h1>
                            <p className="mt-3 text-sm leading-6 text-muted">This is a connection problem, not an expired link. The link will still work.</p>
                            <button type="button" onClick={() => void load()} className="mt-6 inline-flex min-h-12 items-center justify-center gap-2 rounded-full bg-accent px-6 font-bold text-on-accent">Try again <RefreshCw className="h-4 w-4" /></button>
                        </div>
                    )}
                </div>
            </section>

            <footer className="mt-8 flex flex-col items-center gap-3 text-center">
                <p className="max-w-xs text-xs leading-5 text-muted">Finnri never holds your money. Payments go straight from your UPI app.</p>
                <Link href="/" aria-label="Finnri home" className="opacity-80 hover:opacity-100"><BrandMark compact /></Link>
                {PLAY_STORE_LISTED && platform !== "ios" && (
                    <a href={PLAY_STORE_URL} target="_blank" rel="noreferrer" className="text-xs font-bold text-eyebrow hover:underline">Get Finnri on Google Play</a>
                )}
            </footer>
        </main>
    );
}
