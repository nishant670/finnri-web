"use client";

import React, { FormEvent, ReactNode, useId, useState } from "react";
import Link from "next/link";
import { Loader2, Pencil, Plus, X } from "lucide-react";
import {
    apiErrorMessage,
    SettlementDirection,
    SplitAPI,
    SplitBill,
    SplitFriend,
    SplitSettlementInput,
} from "@/app/lib/api";
import { formatDate, formatMoney, toLocalISO } from "@/app/lib/format";
import { billNet } from "@/app/lib/split-ledger";
import Dialog from "@/app/components/ui/Dialog";
import { useToast } from "@/app/components/ui/Toast";

const fieldClass = "h-12 w-full rounded-xl border border-border bg-background px-4 text-[15px] outline-none transition focus:border-accent/60 focus:ring-4 focus:ring-accent/10";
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

/**
 * A note is offered, not laid out: an empty box labelled "optional" still reads
 * as one more thing to fill in. A note that already has text shows as a field.
 */
function OptionalNote({ value, onChange }: { value: string; onChange: (value: string) => void }) {
    const [open, setOpen] = useState(false);
    if (!open && !value) {
        return <button type="button" onClick={() => setOpen(true)} className="inline-flex min-h-9 w-fit items-center gap-1.5 rounded-full border border-dashed border-border px-3.5 text-[13px] font-semibold hover:border-accent hover:bg-selected"><Plus className="h-3.5 w-3.5 text-accent" aria-hidden /> Add a note</button>;
    }
    return <label className="disclosure-enter block"><span className={labelClass}>Note</span><textarea autoFocus={open && !value} value={value} onChange={(event) => onChange(event.target.value)} rows={3} className={`${fieldClass} mt-1 h-auto py-3`} /></label>;
}

function DialogActions({ saving, label, onClose }: { saving: boolean; label: string; onClose: () => void }) {
    return <div className="sticky bottom-0 flex flex-col-reverse gap-2 border-t border-border bg-card px-6 py-4 sm:flex-row sm:justify-end">
        <button type="button" onClick={onClose} className="h-11 rounded-full border border-border px-5 text-sm font-bold hover:bg-track">Cancel</button>
        <button disabled={saving} className="inline-flex h-11 items-center justify-center gap-2 rounded-full bg-accent px-6 text-sm font-bold text-on-accent disabled:opacity-60">{saving && <Loader2 className="h-4 w-4 animate-spin" />}{label}</button>
    </div>;
}

const DIRECTIONS = [{ value: "friend_paid_user", label: "They paid me" }, { value: "user_paid_friend", label: "I paid them" }] as const;

/**
 * Recording money that changed hands. Opened from someone's ledger it starts
 * on the amount that would square things, which is the usual case.
 */
export function SettlementDialog({ friends, suggestedFriend, suggestedBalance, onClose, onSaved }: { friends: SplitFriend[]; suggestedFriend?: SplitFriend; /** Their net balance: positive when they owe you. */ suggestedBalance?: number; onClose: () => void; onSaved: () => void }) {
    const { toast } = useToast();
    const [form, setForm] = useState<SplitSettlementInput>({
        friend_id: suggestedFriend?.id || 0,
        amount: suggestedBalance ? Math.abs(suggestedBalance) : 0,
        direction: suggestedBalance !== undefined && suggestedBalance < 0 ? "user_paid_friend" : "friend_paid_user",
        date: toLocalISO(),
        notes: "",
    });
    const [saving, setSaving] = useState(false);
    const [error, setError] = useState("");
    const submit = async (event: FormEvent) => {
        event.preventDefault(); setSaving(true); setError("");
        try { await SplitAPI.createSettlement(form); const friend = friends.find((item) => item.id === form.friend_id); toast({ title: `${formatMoney(form.amount)} payment recorded${friend ? ` with ${friend.name}` : ""}` }); onSaved(); }
        catch (requestError) { setError(apiErrorMessage(requestError, "We couldn’t record this payment.")); }
        finally { setSaving(false); }
    };
    return <DialogShell title="Record a payment" description="Only when money has actually changed hands. Finnri doesn’t move money." onClose={onClose}>
        <form onSubmit={submit}>
            <div className="space-y-4 px-6 py-5">
                <div role="radiogroup" aria-label="Who paid" className="grid grid-cols-2 gap-1 rounded-full bg-track p-1">
                    {DIRECTIONS.map((option) => (
                        <button key={option.value} type="button" role="radio" aria-checked={form.direction === option.value} onClick={() => setForm({ ...form, direction: option.value as SettlementDirection })} className={`h-10 rounded-full text-sm transition ${form.direction === option.value ? "bg-card font-bold shadow-sm dark:bg-border" : "font-medium text-muted hover:text-foreground"}`}>{option.label}</button>
                    ))}
                </div>
                <label className="block"><span className={labelClass}>{form.direction === "friend_paid_user" ? "Who paid you" : "Who you paid"}</span><select required value={form.friend_id || ""} onChange={(event) => setForm({ ...form, friend_id: Number(event.target.value) })} className={`${fieldClass} mt-1`}><option value="">Choose a friend</option>{friends.map((friend) => <option key={friend.id} value={friend.id}>{friend.name}</option>)}</select></label>
                <div className="grid gap-4 sm:grid-cols-[1.4fr_1fr]">
                    <label className="block"><span className={labelClass}>Amount</span><span className="relative mt-1 block"><span className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-lg font-bold text-muted">₹</span><input required min="0.01" step="0.01" type="number" inputMode="decimal" value={form.amount || ""} onChange={(event) => setForm({ ...form, amount: Number(event.target.value) })} className={`${fieldClass} h-14 pl-9 text-2xl font-bold tabular-nums`} /></span></label>
                    <label className="block"><span className={labelClass}>Date</span><input required type="date" max={toLocalISO()} value={form.date} onChange={(event) => setForm({ ...form, date: event.target.value })} className={`${fieldClass} mt-1 h-14`} /></label>
                </div>
                <OptionalNote value={form.notes || ""} onChange={(notes) => setForm({ ...form, notes })} />
                {error && <p role="alert" className="rounded-xl bg-negative/10 p-3 text-sm font-semibold text-negative">{error}</p>}
            </div>
            <DialogActions saving={saving} label="Record payment" onClose={onClose} />
        </form>
    </DialogShell>;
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
