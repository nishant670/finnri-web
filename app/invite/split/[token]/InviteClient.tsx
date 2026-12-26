"use client";

import BrandMark from "@/app/components/ui/BrandMark";
import Link from "next/link";
import { useCallback, useEffect, useRef, useState, useSyncExternalStore, useTransition, type FormEvent } from "react";
import { useRouter } from "next/navigation";
import { ArrowRight, ExternalLink, Loader2, RefreshCw, Users } from "lucide-react";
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

    return (
        <main className="font-body grid min-h-screen place-items-center bg-background px-5 py-12 text-foreground">
            <section className="w-full max-w-xl overflow-hidden rounded-3xl border border-border bg-card shadow-2xl">
                <header className="flex items-center justify-center border-b border-border p-6">
                    <Link href="/" aria-label="Finnri home"><BrandMark compact tagline={false} /></Link>
                </header>

                <div className="p-7 text-center sm:p-10">
                    <span className="mx-auto grid h-16 w-16 place-items-center rounded-full bg-accent/10 text-accent"><Users className="h-8 w-8" /></span>

                    {phase.name === "loading" && (
                        <div className="mt-8" role="status">
                            <Loader2 className="mx-auto h-7 w-7 animate-spin text-accent" />
                            <span className="sr-only">Loading invitation</span>
                        </div>
                    )}

                    {phase.name === "ready" && (
                        <>
                            <p className="mt-7 text-sm font-bold uppercase tracking-[0.14em] text-eyebrow">Split group invitation</p>
                            <h1 className="mt-3 text-4xl font-bold font-display">Join {phase.invite.group_name}</h1>
                            <p className="mx-auto mt-4 max-w-md leading-7 text-muted">{phase.invite.owner_name} invited you to track shared expenses with {phase.invite.member_count} {phase.invite.member_count === 1 ? "person" : "people"} on Finnri.</p>
                        </>
                    )}

                    {phase.name === "unreachable" && (
                        <>
                            <h1 className="mt-7 text-3xl font-bold font-display">We couldn&apos;t load this invitation.</h1>
                            {/* Deliberately not "expired": nothing here says the invite is
                                bad, only that we could not ask. */}
                            <p className="mx-auto mt-4 max-w-md leading-7 text-muted">This is a connection problem, not an expired invite. The link will still work.</p>
                            <p role="status" className="mt-4 text-sm text-muted">{phase.message}</p>
                        </>
                    )}

                    {phase.name === "expired" && (
                        <>
                            <h1 className="mt-7 text-3xl font-bold font-display">This invite link has expired.</h1>
                            <p className="mx-auto mt-4 max-w-md leading-7 text-muted">A link to join a group works for 3 days. Ask your friend to share a new one.</p>
                        </>
                    )}

                    {phase.name === "unavailable" && (
                        <>
                            <h1 className="mt-7 text-3xl font-bold font-display">This invite is no longer available.</h1>
                            <p className="mx-auto mt-4 max-w-md leading-7 text-muted">It may have been removed. Ask the sender for a new Finnri split-group link.</p>
                        </>
                    )}

                    {acceptError && <p role="alert" className="mt-5 rounded-2xl bg-negative/10 p-4 text-sm font-semibold text-negative">{acceptError}</p>}

                    {phase.name === "ready" && (namingNow ? (
                        <form onSubmit={joinAsGuest} className="mt-8 grid gap-3 text-left">
                            <label className="block">
                                <span className="text-sm font-semibold text-muted">Your name</span>
                                <input autoFocus value={name} onChange={(event) => { setName(event.target.value); setAcceptError(""); }} maxLength={40} autoComplete="name" autoCapitalize="words" enterKeyHint="go" placeholder="What the group calls you" className="mt-1 h-14 w-full rounded-2xl border border-border bg-background px-4 text-base outline-none transition focus:border-accent/60 focus:ring-4 focus:ring-accent/10" />
                            </label>
                            <button disabled={busy} className="inline-flex min-h-14 items-center justify-center gap-2 rounded-full bg-accent px-6 font-bold text-on-accent disabled:opacity-60">{accepting ? <Loader2 className="h-5 w-5 animate-spin" aria-label="Joining" /> : <>Join as a guest<ArrowRight className="h-4 w-4" /></>}</button>
                            <p className="text-center text-sm leading-6 text-muted">As a guest, the group opens only in this browser. Sign in with Google any time to keep it on all your devices.</p>
                            {!canJoin && <button type="button" disabled={busy} onClick={openSignIn} className="inline-flex min-h-12 items-center justify-center gap-2 text-sm font-bold text-eyebrow hover:underline disabled:opacity-60">{opening ? <Loader2 className="h-5 w-5 animate-spin" aria-label="Opening sign-in" /> : "Sign in instead"}</button>}
                        </form>
                    ) : appFirst ? (
                        <div className="mt-8 grid gap-3">
                            <a href={androidIntent} className="inline-flex min-h-14 items-center justify-center gap-2 rounded-full bg-accent px-6 font-bold text-on-accent">Join in the Finnri app <ExternalLink className="h-4 w-4" /></a>
                            <p className="text-sm leading-6 text-muted">No app yet? This takes you to Google Play. Install and sign in, and Finnri asks you to join this group.</p>
                            <button disabled={busy || authLoading} onClick={continueOnWeb} className="inline-flex min-h-12 items-center justify-center gap-2 rounded-full px-6 text-sm font-bold text-eyebrow hover:underline disabled:opacity-60">{busy ? <Loader2 className="h-5 w-5 animate-spin" /> : canJoin ? "Join on the web instead" : "Sign in and continue on the web instead"}</button>
                        </div>
                    ) : (
                        <div className="mt-8 grid gap-3">
                            <button disabled={busy || authLoading} onClick={continueOnWeb} className="inline-flex min-h-14 items-center justify-center gap-2 rounded-full bg-accent px-6 font-bold text-on-accent disabled:opacity-60">{busy ? <Loader2 className="h-5 w-5 animate-spin" aria-label={opening ? "Opening sign-in" : "Joining"} /> : <>{canJoin ? "Join on the web" : "Sign in and join on the web"}<ArrowRight className="h-4 w-4" /></>}</button>
                            {!canJoin && <button type="button" disabled={busy || authLoading} onClick={() => setAskedForName(true)} className="inline-flex min-h-14 items-center justify-center rounded-full border border-border px-6 font-bold disabled:opacity-60">Join as a guest</button>}
                            <p className="text-sm leading-6 text-muted">No app needed. See the group&apos;s expenses, add your own and settle up from any browser.</p>
                        </div>
                    ))}

                    {phase.name === "unreachable" && (
                        <div className="mt-8 grid gap-3">
                            <button onClick={() => setAttempt((count) => count + 1)} className="inline-flex min-h-14 items-center justify-center gap-2 rounded-full bg-accent px-6 font-bold text-on-accent">Try again <RefreshCw className="h-4 w-4" /></button>
                            {/* Worth offering even without a preview: the app holds the
                                token and can resolve the invite on its own network. */}
                            {appFirst && <a href={androidIntent} className="inline-flex min-h-14 items-center justify-center gap-2 rounded-full border border-border px-6 font-bold">Open in the Finnri app <ExternalLink className="h-4 w-4" /></a>}
                        </div>
                    )}

                    {/* Somebody who joined already may be holding only this link.
                        Signed in, they never get here. */}
                    {phase.name === "expired" && !canJoin && (
                        <div className="mt-8 grid gap-3">
                            <p className="text-sm leading-6 text-muted">Already in the group? Your place is safe.</p>
                            {appFirst ? (
                                <a href={androidIntent} className="inline-flex min-h-14 items-center justify-center gap-2 rounded-full border border-border px-6 font-bold">Open it in the Finnri app <ExternalLink className="h-4 w-4" /></a>
                            ) : (
                                <button type="button" disabled={busy} onClick={openSignIn} className="inline-flex min-h-14 items-center justify-center gap-2 rounded-full border border-border px-6 font-bold disabled:opacity-60">{opening ? <Loader2 className="h-5 w-5 animate-spin" aria-label="Opening sign-in" /> : <>Sign in to open it<ArrowRight className="h-4 w-4" /></>}</button>
                            )}
                        </div>
                    )}

                    {(phase.name === "unavailable" || (phase.name === "expired" && canJoin)) && (
                        <div className="mt-8 grid gap-3">
                            <Link href="/" className="inline-flex min-h-14 items-center justify-center gap-2 rounded-full border border-border px-6 font-bold">See what Finnri does <ArrowRight className="h-4 w-4" /></Link>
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
                        <a href={phase.name === "unavailable" || phase.name === "expired" ? PLAY_STORE_URL : playStoreInviteURL(PLAY_STORE_URL, token)} target="_blank" rel="noreferrer" className="mt-5 inline-flex min-h-12 items-center justify-center text-sm font-bold text-eyebrow hover:underline">Get Finnri on Google Play</a>
                    ) : (
                        <Link href="/login" className="mt-5 inline-flex min-h-12 items-center justify-center text-sm font-bold text-eyebrow hover:underline">Use Finnri on the web</Link>
                    ))}
                </div>
            </section>
        </main>
    );
}
