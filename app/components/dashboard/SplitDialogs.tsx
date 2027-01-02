"use client";

import React, { FormEvent, ReactNode, useId, useState } from "react";
import Link from "next/link";
import { Calendar, Check, Loader2, Pencil, Smartphone, X } from "lucide-react";
import {
    apiErrorMessage,
    SettlementDirection,
    SettlementPaymentMode,
    SplitAPI,
    SplitBill,
    SplitFriend,
    SplitSettlementInput,
} from "@/app/lib/api";
import { formatDate, formatMoney, toLocalISO } from "@/app/lib/format";
import { rememberSettleSaved, SETTLE_SAVED_EVENT } from "@/app/lib/home-screen";
import { buildUpiURL } from "@/app/lib/settle";
import { billNet } from "@/app/lib/split-ledger";
import { cn } from "@/app/lib/utils";
import Dialog from "@/app/components/ui/Dialog";
import Sheet, { sheetPrimary, sheetQuiet } from "@/app/components/ui/Sheet";
import { useToast } from "@/app/components/ui/Toast";

const labelClass = "text-sm font-semibold text-muted";

function DialogShell({ title, description, onClose, children }: { title: string; description: string; onClose: () => void; children: ReactNode }) {
    const titleId = useId();
    return <Dialog open onClose={onClose} labelledBy={titleId} panelClassName="sm:max-w-lg">
        <div className="sticky top-0 z-10 flex items-start justify-between gap-4 border-b border-border bg-card px-6 py-5">
            <div><h2 id={titleId} className="text-xl font-bold">{title}</h2><p className="mt-0.5 text-sm text-muted">{description}</p></div>
            <button type="button" onClick={onClose} className="grid h-10 w-10 shrink-0 place-items-center rounded-full text-muted hover:bg-track hover:text-foreground" aria-label="Close"><X className="h-5 w-5" /></button>
        </div>
        {children}
    </Dialog>;
}

const MODES: ReadonlyArray<{ value: SettlementPaymentMode; label: string }> = [
    { value: "upi", label: "UPI" },
    { value: "cash", label: "Cash" },
    { value: "bank_transfer", label: "Bank transfer" },
    { value: "other", label: "Other" },
];

/** The group a settle-up was opened from, and where the reader stands with each person in it. */
export interface SettleGroup {
    id: number;
    name: string;
    /** `amount` is positive when they owe the reader. */
    people: Array<{ friend: SplitFriend; amount: number }>;
}

/** Digits and one decimal point, two places at most: what an amount can be while it is typed. */
function cleanAmount(text: string) {
    const [whole = "", ...rest] = text.replace(/[^\d.]/g, "").split(".");
    const paise = rest.join("").slice(0, 2);
    return rest.length ? `${whole}.${paise}` : whole;
}

const amountText = (amount: number) => (amount > 0 ? String(Math.round(amount * 100) / 100) : "");

const chip = (on: boolean) => cn("inline-flex min-h-11 items-center gap-1.5 whitespace-nowrap rounded-full border px-4 text-sm transition", on ? "border-transparent bg-selected font-extrabold" : "border-edge bg-card font-bold shadow-lift");
const row = "flex min-h-14 items-center gap-3 rounded-[20px] border border-edge bg-card px-3 shadow-lift";
const rowIcon = "grid h-9 w-9 shrink-0 place-items-center rounded-full bg-track";

/**
 * Settle up: recording money that changed hands. Finnri never moves money, so
 * this only writes down what happened; the other person is asked to confirm.
 *
 * Opened from a group it names the group on the payment and offers the people
 * in it, each with what is between you. Opened from someone's page it starts
 * on the amount that would square things.
 *
 * "Pay by UPI" is a link into the payer's own UPI app. It shows only when the
 * reader has saved a UPI ID for that friend: a group does not carry its
 * members' UPI IDs, and the API keeps a person's own UPI ID to their
 * pay-me link.
 */
export function SettlementDialog({ friends, suggestedFriend, suggestedBalance, group, onClose, onSaved }: {
    friends: SplitFriend[];
    suggestedFriend?: SplitFriend;
    /** Their net balance: positive when they owe you. */
    suggestedBalance?: number;
    group?: SettleGroup;
    onClose: () => void;
    onSaved: () => void;
}) {
    const { toast } = useToast();
    const [friendID, setFriendID] = useState(suggestedFriend?.id || 0);
    const [direction, setDirection] = useState<SettlementDirection>(suggestedBalance !== undefined && suggestedBalance < 0 ? "user_paid_friend" : "friend_paid_user");
    const [amount, setAmount] = useState(amountText(Math.abs(suggestedBalance ?? 0)));
    const [mode, setMode] = useState<SettlementPaymentMode>("upi");
    const [date, setDate] = useState(toLocalISO());
    const [notes, setNotes] = useState("");
    const [saving, setSaving] = useState(false);
    const [error, setError] = useState("");

    const people = group?.people ?? [];
    const friend = friends.find((item) => item.id === friendID) ?? people.find((person) => person.friend.id === friendID)?.friend;
    const firstName = friend?.name.trim().split(/\s+/)[0] || "";
    const paying = direction === "user_paid_friend";
    const value = Number(amount || 0);
    const upiID = paying && value > 0 ? friend?.upi_id?.trim() : "";
    const upiURL = upiID && friend ? buildUpiURL({ upiId: upiID, ownerName: friend.name, amount: value }) : "";

    const pickPerson = (person: SettleGroup["people"][number]) => {
        setFriendID(person.friend.id);
        setError("");
        // Start on what would square the two of you, whichever way it points.
        if (Math.round(person.amount * 100) !== 0) {
            setDirection(person.amount < 0 ? "user_paid_friend" : "friend_paid_user");
            setAmount(amountText(Math.abs(person.amount)));
        }
    };

    const submit = async (event: FormEvent) => {
        event.preventDefault();
        if (saving) return;
        if (!friendID) { setError("Choose who it was with."); return; }
        if (!(value > 0)) { setError("Enter the amount."); return; }
        setSaving(true); setError("");
        const input: SplitSettlementInput = { friend_id: friendID, amount: value, direction, date, notes: notes.trim(), payment_mode: mode, ...(group ? { group_id: group.id } : {}) };
        try {
            await SplitAPI.createSettlement(input);
            toast({ title: `${formatMoney(value)} payment recorded${friend ? ` with ${friend.name}` : ""}` });
            // The first settle-up is when an iPhone is offered its Home Screen icon.
            rememberSettleSaved(localStorage);
            window.dispatchEvent(new Event(SETTLE_SAVED_EVENT));
            onSaved();
        } catch (requestError) {
            setError(apiErrorMessage(requestError, "We couldn’t record this payment."));
        } finally { setSaving(false); }
    };

    const title = paying ? `You paid ${firstName || "a friend"}` : `${firstName || "A friend"} paid you`;

    return (
        <Sheet
            onClose={onClose}
            onSubmit={submit}
            title={title}
            hero={
                <label className="mt-3 block">
                    <span className="text-[13px] font-bold text-muted">Amount</span>
                    <span className="flex items-baseline gap-0.5 text-[40px] font-extrabold leading-[1.15] tracking-[-0.02em]">
                        <span aria-hidden>₹</span>
                        <input data-big inputMode="decimal" autoComplete="off" value={amount} onChange={(event) => { setAmount(cleanAmount(event.target.value)); setError(""); }} placeholder="0" className="w-full min-w-0 bg-transparent tabular-nums outline-none placeholder:text-muted/50" />
                    </span>
                </label>
            }
            footer={
                <div className="flex gap-2">
                    <button disabled={saving} className={upiURL ? cn(sheetQuiet, "lg:flex-1 lg:bg-accent lg:text-on-accent lg:shadow-button") : sheetPrimary}>{saving && <Loader2 className="h-4 w-4 animate-spin" aria-hidden />}Save</button>
                    {/* A UPI link opens a phone's UPI app; a desktop has none to open. */}
                    {upiURL && <a href={upiURL} className={cn(sheetPrimary, "lg:hidden")}><Smartphone className="h-[18px] w-[18px]" aria-hidden />Pay {formatMoney(value)} by UPI</a>}
                </div>
            }
        >
            <div className="space-y-3">
                <div role="radiogroup" aria-label="Who paid" className="grid grid-cols-2 gap-1 rounded-full bg-track p-1">
                    {([["friend_paid_user", "Friend paid"], ["user_paid_friend", "You paid"]] as const).map(([option, label]) => (
                        <button key={option} type="button" role="radio" aria-checked={direction === option} onClick={() => setDirection(option)} className={cn("min-h-11 rounded-full border text-sm transition", direction === option ? "border-edge bg-card font-extrabold shadow-lift" : "border-transparent font-semibold text-muted")}>{label}</button>
                    ))}
                </div>

                {people.length > 0 ? (
                    <fieldset>
                        <legend className="px-1 pb-2 pt-1 text-[13px] font-bold text-muted">Who</legend>
                        <div role="radiogroup" aria-label="Who" className="flex flex-wrap gap-2">
                            {people.map((person) => (
                                <button key={person.friend.id} type="button" role="radio" aria-checked={friendID === person.friend.id} onClick={() => pickPerson(person)} className={chip(friendID === person.friend.id)}>
                                    {friendID === person.friend.id && <Check className="h-4 w-4 text-eyebrow" strokeWidth={2.6} aria-hidden />}
                                    {person.friend.name}{Math.round(person.amount * 100) !== 0 && <span className="font-semibold text-muted"> · {formatMoney(Math.abs(person.amount))}</span>}
                                </button>
                            ))}
                        </div>
                    </fieldset>
                ) : (
                    <label className="block">
                        <span className="block px-1 pb-2 pt-1 text-[13px] font-bold text-muted">{paying ? "Who you paid" : "Who paid you"}</span>
                        <select value={friendID || ""} onChange={(event) => { setFriendID(Number(event.target.value)); setError(""); }} className="h-14 w-full rounded-[20px] border border-edge bg-card px-4 text-base font-semibold shadow-lift outline-none focus:ring-4 focus:ring-accent/10"><option value="">Choose a friend</option>{friends.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}</select>
                    </label>
                )}

                <fieldset>
                    <legend className="px-1 pb-2 pt-1 text-[13px] font-bold text-muted">How was it paid?</legend>
                    <div role="radiogroup" aria-label="How was it paid?" className="flex flex-wrap gap-2">
                        {MODES.map((option) => (
                            <button key={option.value} type="button" role="radio" aria-checked={mode === option.value} onClick={() => setMode(option.value)} className={chip(mode === option.value)}>
                                {mode === option.value && <Check className="h-4 w-4 text-eyebrow" strokeWidth={2.6} aria-hidden />}{option.label}
                            </button>
                        ))}
                    </div>
                </fieldset>

                <label className={row}>
                    <span className={rowIcon}><Calendar className="h-[18px] w-[18px]" aria-hidden /></span>
                    <span className="flex-1 text-[15px] font-bold">Date</span>
                    <input required type="date" max={toLocalISO()} value={date} onChange={(event) => setDate(event.target.value)} className="min-h-11 bg-transparent text-right font-bold outline-none" />
                </label>

                <label className={row}>
                    <span className={rowIcon}><Pencil className="h-[18px] w-[18px]" aria-hidden /></span>
                    <input value={notes} onChange={(event) => setNotes(event.target.value)} maxLength={280} placeholder="Notes (optional)" aria-label="Notes" className="min-h-11 w-full min-w-0 bg-transparent font-semibold outline-none placeholder:font-normal placeholder:text-muted" />
                </label>

                {error && <p role="alert" className="rounded-2xl bg-negative/10 p-3 text-sm font-semibold text-negative">{error}</p>}
                <p className="px-1 text-[13px] leading-5 text-muted">{upiURL ? <><span className="lg:hidden">Pay opens your UPI app. Come back and tap Save once it has gone through. Finnri doesn’t move money.</span><span className="max-lg:hidden">Only when money has actually changed hands. Finnri doesn’t move money.</span></> : "Only when money has actually changed hands. Finnri doesn’t move money."}{group ? ` Recorded in ${group.name}.` : ""}</p>
            </div>
        </Sheet>
    );
}

/** One line of a bill: who, what they paid, what their share was. */
interface BillLine { key: string; name: string; paid: number | null; share: number; note?: string }

function billLines(bill: SplitBill): BillLine[] {
    if (bill.viewer_shares && bill.viewer_shares.length > 0) {
        return bill.viewer_shares.map((share) => ({ key: share.slot, name: share.is_viewer ? "You" : share.name || "Friend", paid: share.paid, share: share.share }));
    }
    // An older bill without the reader's restatement: only what each friend
    // owes, or is owed, as the person who wrote it recorded it.
    return bill.participants.map((participant) => ({
        key: String(participant.id),
        name: participant.friend?.name || "Friend",
        paid: null,
        share: participant.share_amount,
        note: participant.direction === "friend_owes_user" ? "owes you" : "you owe",
    }));
}

function billEffectWords(net: number) {
    const rounded = Math.round(net * 100) / 100;
    if (rounded === 0) return { text: "Nothing between you and the others", tone: "text-muted" };
    return rounded > 0 ? { text: `You get back ${formatMoney(rounded)}`, tone: "text-positive" } : { text: `You owe ${formatMoney(-rounded)}`, tone: "text-warning" };
}

/**
 * A split bill, read-only: who paid, each person's share, and where it leaves
 * you. Only its author can change it, and they do that on the transaction the
 * bill was saved with, so that is where the edit link goes.
 */
export function BillDetailDialog({ bill, viewerID, onClose }: { bill: SplitBill; viewerID?: number | null; onClose: () => void }) {
    const lines = billLines(bill);
    const effect = billEffectWords(billNet(bill));
    const isAuthor = viewerID !== undefined && viewerID !== null && bill.user_id === viewerID;
    const where = bill.group?.name ? `${bill.group.name} · ` : "";
    return <DialogShell title={bill.title || "Split bill"} description={`${where}${formatDate(bill.date)}`} onClose={onClose}>
        <div className="space-y-5 px-6 py-5">
            <div className="flex items-end justify-between gap-4">
                <div><p className={labelClass}>Bill total</p><p className="text-[26px] font-bold leading-9 tabular-nums">{formatMoney(bill.total_amount)}</p></div>
                <p className={`text-right text-[15px] font-bold ${effect.tone}`}>{effect.text}</p>
            </div>
            <section aria-label="Shares">
                <div className="grid grid-cols-[1fr_auto_auto] gap-x-4 border-b border-border pb-2 text-[13px] font-semibold text-muted"><span>Person</span><span className="text-right">{lines.some((line) => line.paid !== null) ? "Paid" : ""}</span><span className="w-24 text-right">Share</span></div>
                <ul className="divide-y divide-border">
                    {lines.map((line) => <li key={line.key} className="grid grid-cols-[1fr_auto_auto] items-center gap-x-4 py-2.5 text-[15px]">
                        <span className={`truncate ${line.name === "You" ? "font-bold" : "font-semibold"}`}>{line.name}{line.note ? <span className="ml-1.5 text-[13px] font-normal text-muted">{line.note}</span> : null}</span>
                        <span className="text-right tabular-nums text-muted">{line.paid === null ? "" : line.paid > 0 ? formatMoney(line.paid) : "—"}</span>
                        <span className="w-24 text-right font-semibold tabular-nums">{formatMoney(line.share)}</span>
                    </li>)}
                </ul>
            </section>
            {bill.notes?.trim() ? <div><p className={labelClass}>Note</p><p className="mt-1 whitespace-pre-wrap text-[15px]">{bill.notes}</p></div> : null}
            {!isAuthor && <p className="rounded-xl bg-track p-3 text-[13px] text-muted">Added by {bill.group?.name ? `another member of ${bill.group.name}` : "the friend you split it with"}. Only they can change it.</p>}
            {isAuthor && !bill.entry_id && <p className="rounded-xl bg-track p-3 text-[13px] text-muted">This bill isn’t tied to a transaction, so change it from Splits in the Finnri app.</p>}
        </div>
        <div className="sticky bottom-0 flex flex-col-reverse gap-2 border-t border-border bg-card px-6 py-4 sm:flex-row sm:justify-end">
            <button type="button" onClick={onClose} className="h-11 rounded-full border border-border px-5 text-sm font-bold hover:bg-track">Close</button>
            {isAuthor && bill.entry_id ? <Link href={`/dashboard/transactions?entry_id=${bill.entry_id}`} className="inline-flex h-11 items-center justify-center gap-2 rounded-full bg-accent px-6 text-sm font-bold text-on-accent"><Pencil className="h-4 w-4" /> Edit in Transactions</Link> : null}
        </div>
    </DialogShell>;
}
