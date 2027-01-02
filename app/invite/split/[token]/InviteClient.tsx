"use client";

import BrandMark from "@/app/components/ui/BrandMark";
import Link from "next/link";
import { useCallback, useEffect, useRef, useState, useSyncExternalStore, useTransition, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { ArrowRight, Clock, ExternalLink, Link2Off, Loader2, RefreshCw, Send, WifiOff } from "lucide-react";
import { useAuth } from "@/app/context/AuthContext";
import { apiErrorMessage, isApiUnreachable, isInviteExpired, SessionExpiredError, SplitAPI, type SplitInvitePreview } from "@/app/lib/api";
import { forgetPendingJoin, hasPendingJoin, rememberAuthReturnTo, rememberPendingJoin } from "@/app/lib/auth-return";
import { clearSignedInUser } from "@/app/lib/session-client";
import { androidInviteIntentURL, invitePlatform, isGeneratedName, joinedGroupPath, openGroupPath, playStoreInviteURL, type InvitePlatform } from "@/app/lib/split-invite";
import { ANDROID_APP_PACKAGE, PLAY_STORE_LISTED, PLAY_STORE_URL } from "@/app/lib/site";

/**
 * Three different failures reach this screen and they are not interchangeable.
 *
 * "expired" is a link past its 3 days: the group is still there, and a new link
 * from the same friend fixes it. "unavailable" is the server's other verdict:
 * the token is revoked or was never real. "unreachable" is no verdict at all —
 * the recipient is on a train, or the API is down. Reporting that as one of the
 * others tells someone holding a
 * perfectly good invite that it is dead, and they will not open it again. This
 * is the most-shared page in the product, opened by people who do not yet have
 * an account, so it is also the one place where being wrong costs a user.
 */
type Phase =
    | { name: "loading" }
    | { name: "ready"; invite: SplitInvitePreview }
    | { name: "expired" }
    | { name: "unavailable" }
    | { name: "unreachable"; message: string };

/** The device does not change while the page is open. */
const subscribeToNothing = () => () => {};

export default function InviteClient({ token }: { token: string }) {
    const router = useRouter();
    const { user, isSignedIn, isLoading: authLoading, loginAsGuest, updateUser } = useAuth();
    const [phase, setPhase] = useState<Phase>({ name: "loading" });
    const [accepting, setAccepting] = useState(false);
    const [acceptError, setAcceptError] = useState("");
    const [sessionEnded, setSessionEnded] = useState(false);
    const [attempt, setAttempt] = useState(0);
    const canJoin = isSignedIn && !sessionEnded;
    // Opening sign-in can take seconds on a phone network. Without a sign that
    // the tap was taken, people tap again.
    const [opening, startOpening] = useTransition();
    const [name, setName] = useState("");
    const [askedForName, setAskedForName] = useState(false);
    // True while a join is under way, so signing in as its first step does not
    // make the page start over.
    const joining = useRef(false);
    const unnamed = canJoin && isGeneratedName(user?.username);
    // "other" on the server and while hydrating, so the two renders agree.
    const platform = useSyncExternalStore<InvitePlatform>(subscribeToNothing, () => invitePlatform(navigator.userAgent, navigator.maxTouchPoints), () => "other");
    // Android is app-first: one intent link opens the app if it is installed,
    // and otherwise the Play Store with this invite riding along, so the app
    // opens straight into the group after installing and signing in. Anywhere
    // else there is no app to open — no iPhone build, and `finnri://` on a
    // laptop is an error page — so the web is the way in, and the only button.
    const androidIntent = PLAY_STORE_LISTED && platform === "android" ? androidInviteIntentURL(PLAY_STORE_URL, token, ANDROID_APP_PACKAGE) : null;
    const appFirst = androidIntent !== null;

    // On Android the app is offered first, so the name waits for a tap there.
    const namingNow = askedForName || (unnamed && !appFirst);

    const join = useCallback(async (groupID: number, guestName?: string) => {
        joining.current = true;
        setAccepting(true);
        setAcceptError("");
        // If the session ends on this very call, signing in again finishes it.
        rememberPendingJoin(token);
        try {
            if (guestName && !canJoin) await loginAsGuest();
            const { data } = await SplitAPI.acceptInvite(token, guestName);
            if (data.user) updateUser(data.user);
            forgetPendingJoin();
            // Still "accepting" on purpose: the page is leaving for the group.
            router.replace(joinedGroupPath(groupID));
        } catch (error) {
            joining.current = false;
            if (!(error instanceof SessionExpiredError)) forgetPendingJoin();
            setAccepting(false);
            if (isInviteExpired(error)) { setPhase({ name: "expired" }); return; }
            setAcceptError(apiErrorMessage(error, "Finnri could not join this group."));
        }
    }, [canJoin, loginAsGuest, router, token, updateUser]);
    // The loading effect starts a join but must not run again because one of
    // the join's own inputs changed.
    const latest = useRef({ join, unnamed });
    useEffect(() => { latest.current = { join, unnamed }; });

    useEffect(() => {
        if (authLoading || joining.current) return;
        let cancelled = false;
        const open = async () => {
            setPhase({ name: "loading" });
            // Not knowing who is in the group only costs a needless question,
            // so a failure here never hides the invite.
            const membership = isSignedIn ? SplitAPI.joinedGroupIDs().catch(() => null) : Promise.resolve(null);
            let invite: SplitInvitePreview | null = null;
            try {
                invite = (await SplitAPI.previewInvite(token).catch(async (error) => {
                    // An expired link still opens for the group's own people,
                    // and for somebody back from signing in.
                    if (!isInviteExpired(error) || !isSignedIn || (await membership) === "signed-out") throw error;
                    return { data: await SplitAPI.openInvite(token) };
                })).data;
            } catch (error) {
                if (cancelled) return;
                if (!isInviteExpired(error)) {
                    setPhase(isApiUnreachable(error)
                        ? { name: "unreachable", message: apiErrorMessage(error, "We could not load this invitation.") }
                        : { name: "unavailable" });
                    return;
                }
            }
            const groups = await membership;
            if (cancelled) return;
            // The group's own people, its owner included, have nothing to
            // accept: the link is simply the way in.
            if (invite && Array.isArray(groups) && groups.includes(invite.group_id)) {
                forgetPendingJoin();
                router.replace(openGroupPath(invite.group_id));
                return;
            }
            if (groups === "signed-out") {
                // The stored profile outlived its session. Drop it, or the
                // sign-in page would take it for a signed-in user and leave.
                clearSignedInUser(localStorage);
                setSessionEnded(true);
            }
            if (!invite) {
                forgetPendingJoin();
                setPhase({ name: "expired" });
                return;
            }
            setPhase({ name: "ready", invite });
            if (!isSignedIn || groups === "signed-out") { router.prefetch("/login"); return; }
            if (!hasPendingJoin(token)) return;
            if (latest.current.unnamed) setAskedForName(true);
            else void latest.current.join(invite.group_id);
        };
        void open();
        return () => { cancelled = true; };
    }, [attempt, authLoading, isSignedIn, router, token]);

    const openSignIn = () => {
        if (phase.name === "ready") rememberPendingJoin(token);
        rememberAuthReturnTo(`/invite/split/${encodeURIComponent(token)}`);
        startOpening(() => router.push("/login"));
    };

    const continueOnWeb = () => {
        if (phase.name !== "ready") return;
        if (!canJoin) openSignIn();
        else if (unnamed) setAskedForName(true);
        else void join(phase.invite.group_id);
    };

    const joinAsGuest = (event: FormEvent) => {
        event.preventDefault();
        if (phase.name !== "ready" || accepting) return;
        const trimmed = name.trim().replace(/\s+/g, " ");
        if (!trimmed) { setAcceptError("Enter your name so the group knows who you are."); return; }
        void join(phase.invite.group_id, trimmed);
    };

    const busy = accepting || opening;

    // The buttons, in the app's look: one coral, the rest quiet.
    const primary = "inline-flex min-h-14 w-full items-center justify-center gap-2 rounded-full bg-accent px-6 text-base font-extrabold text-on-accent shadow-button transition active:scale-[0.99] disabled:opacity-60";
    const quiet = "inline-flex min-h-14 w-full items-center justify-center gap-2 rounded-full bg-track px-6 text-base font-extrabold transition active:scale-[0.99] disabled:opacity-60";
    const textButton = "inline-flex min-h-12 w-full items-center justify-center gap-2 rounded-full px-6 text-[15px] font-extrabold disabled:opacity-60";
    const fine = "px-2 text-[13px] leading-5 text-muted";
    // An invite that can be joined leads with the tinted block; the three
    // ways it can fail are quieter, on the plain ground.
    const inviting = phase.name === "ready" || phase.name === "loading";
    const StateIcon = phase.name === "expired" ? Clock : phase.name === "unavailable" ? Link2Off : WifiOff;

    return (
        <main className="font-body flex min-h-dvh flex-col bg-background text-foreground lg:items-center lg:justify-center lg:py-10">
            <section className="flex w-full flex-1 flex-col lg:min-h-[680px] lg:max-w-[460px] lg:flex-none lg:overflow-hidden lg:rounded-[36px] lg:border lg:border-edge lg:shadow-lift-lg">
                <header className={`pl-[max(1.25rem,var(--safe-left))] pr-[max(1.25rem,var(--safe-right))] pt-[calc(var(--safe-top)+1.25rem)] ${inviting ? "rounded-b-[36px] bg-block pb-3" : "pb-2"}`}>
                    <Link href="/" aria-label="Finnri home" className="inline-flex min-h-11 items-center"><BrandMark compact tagline={false} /></Link>
                    {inviting
                        ? <span className="mx-auto mt-6 grid h-[88px] w-[88px] place-items-center rounded-[28px] bg-card/45 text-eyebrow"><Send className="h-10 w-10" strokeWidth={1.8} aria-hidden /></span>
                        : <span className="mx-auto mt-16 grid h-[104px] w-[104px] place-items-center rounded-full bg-selected"><span className="grid h-[84px] w-[84px] place-items-center rounded-full bg-card/60 text-eyebrow"><StateIcon className="h-8 w-8" strokeWidth={1.8} aria-hidden /></span></span>}
                </header>

                <div className="flex flex-1 flex-col pb-[max(1.25rem,var(--safe-bottom))] pl-[max(1rem,var(--safe-left))] pr-[max(1rem,var(--safe-right))] pt-4 text-center">
                    {phase.name === "loading" && (
                        <div className="mt-8" role="status">
                            <Loader2 className="mx-auto h-7 w-7 animate-spin text-accent" />
                            <span className="sr-only">Loading invitation</span>
                        </div>
                    )}

                    {phase.name === "ready" && (
                        <>
                            <p className="text-[13px] font-bold text-muted">Split group invite</p>
                            <h1 className="mt-1 text-balance text-[30px] font-extrabold leading-[1.15] tracking-[-0.02em]">Join {phase.invite.group_name}</h1>
                            <p className="mx-auto mt-3 max-w-[22rem] text-[15px] leading-6 text-muted">{phase.invite.owner_name} invited you. {phase.invite.member_count === 1 ? "1 person is" : `${phase.invite.member_count} people are`} already in it.</p>
                        </>
                    )}

                    {phase.name === "unreachable" && (
                        <>
                            <h1 className="mt-3 text-balance text-2xl font-extrabold leading-tight">We couldn&apos;t load this invitation.</h1>
                            {/* Deliberately not "expired": nothing here says the invite is
                                bad, only that we could not ask. */}
                            <p className="mx-auto mt-3 max-w-[22rem] text-[15px] leading-6 text-muted">This is a connection problem, not an expired invite. The link will still work.</p>
                            <p role="status" className="mt-3 text-sm text-muted">{phase.message}</p>
                        </>
                    )}

                    {phase.name === "expired" && (
                        <>
                            <h1 className="mt-3 text-balance text-2xl font-extrabold leading-tight">This invite link has expired.</h1>
                            <p className="mx-auto mt-3 max-w-[22rem] text-[15px] leading-6 text-muted">A link to join a group works for 3 days. Ask your friend to share a new one.</p>
                        </>
                    )}

                    {phase.name === "unavailable" && (
                        <>
                            <h1 className="mt-3 text-balance text-2xl font-extrabold leading-tight">This invite is no longer available.</h1>
                            <p className="mx-auto mt-3 max-w-[22rem] text-[15px] leading-6 text-muted">It may have been removed. Ask the sender for a new Finnri split-group link.</p>
                        </>
                    )}

                    {acceptError && <p role="alert" className="mt-5 rounded-2xl bg-negative/10 p-4 text-sm font-semibold text-negative">{acceptError}</p>}

                    {/* The buttons sit at the foot of the screen, under the thumb. */}
                    <div className="mt-auto pt-8">
                        {phase.name === "ready" && (namingNow ? (
                            <form onSubmit={joinAsGuest} className="grid gap-3 text-left">
                                <label className="block">
                                    <span className="px-1 text-sm font-bold text-muted">Your name</span>
                                    <input autoFocus value={name} onChange={(event) => { setName(event.target.value); setAcceptError(""); }} maxLength={40} autoComplete="name" autoCapitalize="words" enterKeyHint="go" placeholder="What the group calls you" className="mt-1 h-14 w-full rounded-[20px] border border-border bg-card px-4 text-base font-semibold outline-none transition placeholder:font-normal placeholder:text-muted focus:border-accent/60 focus:ring-4 focus:ring-accent/10" />
                                </label>
                                <button disabled={busy} className={primary}>{accepting ? <Loader2 className="h-5 w-5 animate-spin" aria-label="Joining" /> : "Join as a guest"}</button>
                                <p className={`${fine} text-center`}>As a guest, the group opens only in this browser. Sign in any time to keep it everywhere.</p>
                                {!canJoin && <button type="button" disabled={busy} onClick={openSignIn} className={textButton}>{opening ? <Loader2 className="h-5 w-5 animate-spin" aria-label="Opening sign-in" /> : "Sign in instead"}</button>}
                            </form>
                        ) : appFirst ? (
                            <div className="grid gap-3">
                                <a href={androidIntent} className={primary}>Join in the Finnri app <ExternalLink className="h-4 w-4" aria-hidden /></a>
                                <p className={fine}>No app yet? This takes you to Google Play. Install and sign in, and Finnri asks you to join this group.</p>
                                <button disabled={busy || authLoading} onClick={continueOnWeb} className={textButton}>{busy ? <Loader2 className="h-5 w-5 animate-spin" /> : canJoin ? "Join on the web instead" : "Continue on the web instead"}</button>
                            </div>
                        ) : (
                            <div className="grid gap-3">
                                <p className={fine}>The link works for 3 days from when it was shared.</p>
                                <button disabled={busy || authLoading} onClick={continueOnWeb} className={primary}>{busy ? <Loader2 className="h-5 w-5 animate-spin" aria-label={opening ? "Opening sign-in" : "Joining"} /> : canJoin ? "Join on the web" : "Sign in and join"}</button>
                                {!canJoin && <button type="button" disabled={busy || authLoading} onClick={() => setAskedForName(true)} className={quiet}>Join as a guest</button>}
                                <p className={fine}>{canJoin ? "No app needed. See the group’s expenses, add your own and settle up from any browser." : "As a guest, the group opens only in this browser. Sign in any time to keep it everywhere."}</p>
                            </div>
                        ))}

                        {phase.name === "unreachable" && (
                            <div className="grid gap-3">
                                <button onClick={() => setAttempt((count) => count + 1)} className={primary}>Try again <RefreshCw className="h-4 w-4" aria-hidden /></button>
                                {/* Worth offering even without a preview: the app holds the
                                    token and can resolve the invite on its own network. */}
                                {appFirst && <a href={androidIntent} className={quiet}>Open in the Finnri app <ExternalLink className="h-4 w-4" aria-hidden /></a>}
                            </div>
                        )}

                        {/* Somebody who joined already may be holding only this link.
                            Signed in, they never get here. */}
                        {phase.name === "expired" && !canJoin && (
                            <div className="grid gap-3">
                                <p className={fine}>Already in the group? Your place is safe.</p>
                                {appFirst ? (
                                    <a href={androidIntent} className={quiet}>Open it in the Finnri app <ExternalLink className="h-4 w-4" aria-hidden /></a>
                                ) : (
                                    <button type="button" disabled={busy} onClick={openSignIn} className={quiet}>{opening ? <Loader2 className="h-5 w-5 animate-spin" aria-label="Opening sign-in" /> : <>Sign in to open it<ArrowRight className="h-4 w-4" aria-hidden /></>}</button>
                                )}
                            </div>
                        )}

                        {(phase.name === "unavailable" || (phase.name === "expired" && canJoin)) && (
                            <div className="grid gap-3">
                                <Link href="/" className={quiet}>See what Finnri does <ArrowRight className="h-4 w-4" aria-hidden /></Link>
                            </div>
                        )}

                        {/* Outside every branch on purpose. Whatever happened to the
                            invite, this page is still the first thing a stranger has ever
                            seen of Finnri, and it used to hide the only route into the
                            product behind a successful preview fetch. */}
                        {/* Kept for every outcome but one: a ready invite already leads
                            with the app on Android and with the web on an iPhone, so
                            there it would only repeat the main button. An iPhone cannot
                            install the Android app, so it gets the web link instead. */}
                        {phase.name !== "loading" && !(phase.name === "ready" && (appFirst || platform === "ios")) && (PLAY_STORE_LISTED && platform !== "ios" ? (
                            <a href={phase.name === "unavailable" || phase.name === "expired" ? PLAY_STORE_URL : playStoreInviteURL(PLAY_STORE_URL, token)} target="_blank" rel="noreferrer" className={`${textButton} mt-2 text-eyebrow`}>Get Finnri on Google Play</a>
                        ) : (
                            <Link href="/login" className={`${textButton} mt-2 text-eyebrow`}>Use Finnri on the web</Link>
                        ))}
                    </div>
                </div>
            </section>
        </main>
    );
}
