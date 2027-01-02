"use client";

import React, { useMemo } from "react";
import { ArrowDownUp, ChevronLeft, ChevronRight, Plus, Users } from "lucide-react";
import { Monogram } from "@/app/components/dashboard/kit";
import type { SettleGroup } from "@/app/components/dashboard/SplitDialogs";
import type { SplitBill, SplitFriend, SplitGroup } from "@/app/lib/api";
import { formatMoney } from "@/app/lib/format";
import { groupPeople, groupRoster } from "@/app/lib/split-group-roster";
import { byMonth, groupEntries, groupStanding, type GroupEntry, type LedgerSettlement } from "@/app/lib/split-ledger";
import { cn } from "@/app/lib/utils";

const MODE_LABELS: Record<string, string> = { upi: "UPI", cash: "Cash", bank_transfer: "Bank transfer", card: "Card", wallet: "Wallet", other: "Other" };
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

const cents = (amount: number) => Math.round(amount * 100);

/** The date as the app's tile shows it: the month over the day. */
function DateTile({ date }: { date: string }) {
    const [, month, day] = date.slice(0, 10).split("-").map(Number);
    return (
        <span className="grid h-11 w-11 shrink-0 content-center justify-items-center rounded-[13px] bg-track" aria-hidden>
            <span className="text-[9px] font-extrabold uppercase leading-3 tracking-[0.06em] text-muted">{MONTHS[(month || 1) - 1]}</span>
            <span className="text-[15px] font-extrabold leading-[18px] tabular-nums">{day || ""}</span>
        </span>
    );
}

/**
 * Beside a month's name: what that month's expenses left you owing or owed,
 * "you owe ₹1,050" or "you’re owed ₹750". Payments are left out of the sum (a
 * month holding only "You paid Nishant ₹1,050" used to read "you’re owed
 * ₹1,050"), and a month with no expenses says nothing.
 */
function MonthStanding({ entries }: { entries: GroupEntry[] }) {
    const bills = entries.filter((entry) => entry.kind === "bill");
    if (!bills.length) return null;
    const amount = bills.reduce((total, entry) => total + cents(entry.effect), 0) / 100;
    return <p>{cents(amount) === 0 ? "even" : amount < 0 ? `you owe ${formatMoney(-amount)}` : `you’re owed ${formatMoney(amount)}`}</p>;
}

/** Who is in the group. Adding and removing people is done in the app. */
function GroupPeople({ group }: { group: SplitGroup }) {
    const people = groupPeople(group);
    return (
        <section aria-label="People in this group" className="mt-6">
            <h3 className="px-1 text-[17px] font-extrabold">People</h3>
            {people ? (
                <ul className="mt-2.5 flex flex-wrap gap-2">
                    {people.map((person) => (
                        <li key={person.key} className="flex max-w-full items-center gap-2 rounded-full border border-edge bg-card py-1.5 pl-1.5 pr-3.5 shadow-lift">
                            <Monogram name={person.name} className="h-8 w-8 text-xs" />
                            <span className="min-w-0 truncate text-sm font-bold">{person.name}</span>
                            {person.isOwner && <span className="shrink-0 text-xs text-muted">Created it</span>}
                        </li>
                    ))}
                </ul>
            ) : <p className="mt-2 px-1 text-sm text-muted">The people in this group can’t be shown right now. Refresh to try again.</p>}
        </section>
    );
}

/**
 * One split group, the way the app shows it: what you owe on top, "Add
 * expense" and "Settle up" under it, then the group's expenses and its people.
 *
 * On a phone it takes the whole screen (the page asks the frame for that) and
 * brings its own way back; on a desktop it is the right-hand column.
 */
export default function GroupScreen({ group, bills, settlements, friends, onBack, onAddExpense, onSettle, onOpenBill }: {
    group: SplitGroup;
    bills: SplitBill[];
    settlements: LedgerSettlement[];
    friends: SplitFriend[];
    onBack: () => void;
    onAddExpense: () => void;
    onSettle: (group: SettleGroup, suggested: SettleGroup["people"][number] | null) => void;
    onOpenBill: (billID: number) => void;
}) {
    const roster = useMemo(() => groupRoster(group), [group]);
    const names = useMemo(() => new Map(roster.others.filter((person) => person.friendID > 0).map((person) => [person.friendID, person.name])), [roster]);
    const standing = useMemo(() => groupStanding(group.id, bills, settlements, names), [bills, group.id, names, settlements]);
    const entries = useMemo(() => groupEntries(group.id, bills, settlements), [bills, group.id, settlements]);
    const nameOf = (friendID?: number) => (friendID ? names.get(friendID) || friends.find((friend) => friend.id === friendID)?.name : undefined) || "a friend";

    // The people a payment can be recorded with: everyone the reader has a row
    // for, the ones they owe first.
    const settleGroup: SettleGroup = useMemo(() => {
        const amounts = new Map(standing.people.map((person) => [person.friendID, person.amount]));
        const people = roster.others
            .filter((person) => person.friendID > 0)
            .map((person) => ({
                friend: friends.find((friend) => friend.id === person.friendID) ?? ({ id: person.friendID, user_id: 0, name: person.name, email: "", phone: "", archived: false, created_at: "", updated_at: "" } satisfies SplitFriend),
                amount: amounts.get(person.friendID) ?? 0,
            }))
            .sort((a, b) => (a.amount < 0 ? 0 : a.amount > 0 ? 1 : 2) - (b.amount < 0 ? 0 : b.amount > 0 ? 1 : 2) || Math.abs(b.amount) - Math.abs(a.amount));
        return { id: group.id, name: group.name, people };
    }, [friends, group.id, group.name, roster, standing]);
    const canSettle = settleGroup.people.length > 0 || friends.length > 0;
    const suggested = settleGroup.people.find((person) => cents(person.amount) !== 0) ?? null;

    const owed = standing.net > 0;
    const heroLabel = cents(standing.net) !== 0 ? (owed ? "You’re owed" : "You owe") : standing.people.length ? "Even overall" : entries.length ? "All settled" : "Nothing shared yet";

    return (
        <section id="split-ledger" aria-label={group.name} className="min-w-0 pb-[calc(var(--safe-bottom)+2rem)] lg:sticky lg:top-24 lg:max-h-[calc(100vh-8rem)] lg:overflow-y-auto lg:rounded-[28px] lg:pb-2">
            <header className="rounded-b-[36px] bg-block pb-[76px] pl-[max(0.5rem,var(--safe-left))] pr-[max(1rem,var(--safe-right))] pt-[calc(var(--safe-top)+0.75rem)] lg:rounded-t-[28px] lg:pl-5 lg:pt-5">
                <div className="flex items-center gap-2">
                    <button type="button" onClick={onBack} aria-label="Back to the list" className="grid h-11 w-11 shrink-0 place-items-center rounded-full lg:hidden"><ChevronLeft className="h-6 w-6" aria-hidden /></button>
                    <span className="grid h-11 w-11 shrink-0 place-items-center rounded-[14px] bg-card/45 text-eyebrow"><Users className="h-5 w-5" aria-hidden /></span>
                    <div className="min-w-0 flex-1">
                        <h2 className="truncate text-lg font-extrabold leading-6">{group.name}</h2>
                        <p className="truncate text-[13px] text-muted">{roster.size} {roster.size === 1 ? "person" : "people"}</p>
                    </div>
                </div>
            </header>

            <div className="-mt-[60px] pl-[max(1rem,var(--safe-left))] pr-[max(1rem,var(--safe-right))] lg:px-4">
                <div className="rounded-[28px] border border-edge bg-card p-4 shadow-lift">
                    <p className="text-[13px] font-semibold text-muted">{heroLabel}</p>
                    <p className="text-[34px] font-extrabold leading-[1.15] tracking-[-0.02em] tabular-nums">{formatMoney(Math.abs(standing.net))}</p>
                    {standing.people.length > 0 && (
                        <ul className="mt-1 space-y-0.5 text-sm text-muted">
                            {standing.people.map((person) => (
                                <li key={person.friendID}>{person.amount < 0 ? `You owe ${person.name} ${formatMoney(-person.amount)}` : `${person.name} owes you ${formatMoney(person.amount)}`}</li>
                            ))}
                        </ul>
                    )}
                    <div className="mt-4 grid grid-cols-2 gap-2">
                        <button type="button" onClick={onAddExpense} className="inline-flex min-h-12 items-center justify-center gap-2 rounded-full bg-accent px-4 text-[15px] font-extrabold text-on-accent shadow-button transition active:scale-[0.99]"><Plus className="h-[18px] w-[18px]" strokeWidth={2.4} aria-hidden />Add expense</button>
                        <button type="button" onClick={() => onSettle(settleGroup, suggested)} disabled={!canSettle} className="inline-flex min-h-12 items-center justify-center rounded-full bg-track px-4 text-[15px] font-extrabold transition active:scale-[0.99] disabled:opacity-50">Settle up</button>
                    </div>
                </div>

                <div className="mt-6 flex items-baseline justify-between px-1">
                    <h3 className="text-[17px] font-extrabold">Expenses</h3>
                    {entries.length > 1 && <p className="inline-flex items-center gap-1 text-[13px] font-bold text-muted"><ArrowDownUp className="h-3.5 w-3.5" aria-hidden />Newest first</p>}
                </div>

                {entries.length === 0 ? (
                    <p className="mt-3 rounded-[24px] border border-edge bg-card px-5 py-8 text-center text-sm text-muted shadow-lift">Nothing shared yet. Add the first expense and it is split with the group.</p>
                ) : byMonth(entries).map((month) => (
                    <section key={month.month} aria-label={month.label} className="mt-3">
                        <div className="flex items-baseline justify-between px-1 pb-1.5 text-[13px] font-bold text-muted">
                            <h4>{month.label}</h4>
                            <MonthStanding entries={month.entries} />
                        </div>
                        <ul className="divide-y divide-border overflow-hidden rounded-[24px] border border-edge bg-card shadow-lift">
                            {month.entries.map((entry) => <li key={entry.key}><EntryRow entry={entry} friendName={nameOf(entry.friendID)} onOpenBill={onOpenBill} /></li>)}
                        </ul>
                    </section>
                ))}

                <GroupPeople group={group} />
            </div>
        </section>
    );
}

function EntryRow({ entry, friendName, onOpenBill }: { entry: GroupEntry; friendName: string; onOpenBill: (billID: number) => void }) {
    if (entry.kind === "settlement") {
        const title = entry.direction === "user_paid_friend" ? `You paid ${friendName}` : `${friendName.charAt(0).toUpperCase()}${friendName.slice(1)} paid you`;
        const mode = entry.paymentMode ? MODE_LABELS[entry.paymentMode] : "";
        return (
            <div className="flex min-h-[68px] items-center gap-3 px-3.5 py-3">
                <DateTile date={entry.date} />
                <span className="min-w-0 flex-1">
                    <span className="block truncate text-[15px] font-bold">{title}</span>
                    <span className="block truncate text-[13px] text-muted">Settlement{mode ? ` · ${mode}` : ""}</span>
                </span>
                <span className="shrink-0 text-right">
                    <span className="block text-[15px] font-extrabold tabular-nums">{formatMoney(entry.amount)}</span>
                    <span className={cn("block text-xs font-bold", entry.status === "pending" ? "text-warning" : entry.status === "denied" ? "text-negative" : "text-muted")}>{entry.status === "pending" ? "Awaiting confirmation" : entry.status === "denied" ? "Denied" : "Confirmed"}</span>
                </span>
            </div>
        );
    }
    const side = cents(entry.effect);
    return (
        <button type="button" onClick={() => onOpenBill(entry.id)} aria-label={`${entry.title}, bill details`} className="flex min-h-[68px] w-full items-center gap-3 px-3.5 py-3 text-left transition-colors hover:bg-track/60">
            <DateTile date={entry.date} />
            <span className="min-w-0 flex-1">
                <span className="block truncate text-[15px] font-bold">{entry.title || "Split bill"}</span>
                <span className="block truncate text-[13px] text-muted">{entry.paidBy ? `${entry.paidBy} paid ${formatMoney(entry.amount)}` : `Bill ${formatMoney(entry.amount)}`}</span>
            </span>
            <span className="shrink-0 text-right">
                <span className="block text-[15px] font-extrabold tabular-nums">{formatMoney(side === 0 ? entry.amount : Math.abs(entry.effect))}</span>
                <span className={cn("block text-xs font-bold", side < 0 ? "text-negative" : side > 0 ? "text-positive" : "text-muted")}>{side < 0 ? "you owe" : side > 0 ? "you lent" : "no share"}</span>
            </span>
            <ChevronRight className="h-4 w-4 shrink-0 text-muted" aria-hidden />
        </button>
    );
}
