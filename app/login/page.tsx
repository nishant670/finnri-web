"use client";

import React, { FormEvent, useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { AlertCircle, ArrowLeft, ArrowRight, ChevronRight, Fuel, KeyRound, Loader2, Lock, Mail, Phone, ShoppingCart, Utensils } from "lucide-react";
import BrandMark from "@/app/components/ui/BrandMark";
import GoogleSignInButton from "@/app/components/ui/GoogleSignInButton";
import { apiErrorMessage, AuthAPI } from "@/app/lib/api";
import { useAuth } from "@/app/context/AuthContext";
import { EMAIL_LOGIN_ENABLED } from "@/app/lib/auth-policy";
import { consumeAuthReturnTo } from "@/app/lib/auth-return";
import { ANALYTICS_EVENTS, trackAnalyticsEvent } from "@/app/lib/analytics";

type LoginStep = "choice" | "identifier" | "otp" | "pin";
type AuthMode = "login" | "register" | "reset";
const RESEND_COOLDOWN_MS = 30_000;

/** What typing it the way you would say it turns into. Three made-up lines, drawn on the sign-in page. */
const EXAMPLES = [
    { said: "Spent ₹250 on lunch via UPI", title: "Lunch", detail: "Food · UPI", icon: Utensils, tone: "bg-warning-surface text-warning" },
    { said: "Petrol 1500 on my HDFC card", title: "Petrol", detail: "Transport · Card", icon: Fuel, tone: "bg-selected text-eyebrow" },
    { said: "Photo of a grocery bill", title: "DMart", detail: "Groceries · Cash", icon: ShoppingCart, tone: "bg-positive-surface text-positive" },
] as const;

function formatCountdown(totalSeconds: number) {
    const minutes = Math.floor(totalSeconds / 60);
    const seconds = totalSeconds % 60;
    return `${minutes}:${String(seconds).padStart(2, "0")}`;
}

function webDeviceID() {
    const existing = localStorage.getItem("finnri_web_device_id");
    if (existing) return existing;
    const created = `web_${crypto.randomUUID()}`;
    localStorage.setItem("finnri_web_device_id", created);
    return created;
}

export default function LoginPage() {
    const router = useRouter();
    const { login, loginAsGuest, user, isSignedIn, isLoading: authIsLoading } = useAuth();
    const [step, setStep] = useState<LoginStep>("choice");
    const [authMode, setAuthMode] = useState<AuthMode>("login");
    const [loginType, setLoginType] = useState<"email" | "phone">("email");
    const [identifier, setIdentifier] = useState("");
    const [otp, setOtp] = useState("");
    const [pin, setPin] = useState("");
    const [devOTP, setDevOTP] = useState("");
    const [isLoading, setIsLoading] = useState(false);
    const [isGoogleLoading, setIsGoogleLoading] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const [notice, setNotice] = useState<string | null>(null);
    const [otpNotice, setOtpNotice] = useState("");
    const [otpExpiresAt, setOtpExpiresAt] = useState("");
    const [resendAvailableAt, setResendAvailableAt] = useState(0);
    const [otpClock, setOtpClock] = useState(() => Date.now());
    const [otherWaysOpen, setOtherWaysOpen] = useState(false);
    const completingAuth = useRef(false);

    const completeLogin = useCallback((newUser: Parameters<typeof login>[0]) => {
        completingAuth.current = true;
        login(newUser);
        router.replace(consumeAuthReturnTo());
    }, [login, router]);

    useEffect(() => {
        if (!authIsLoading && isSignedIn && !completingAuth.current) router.replace(consumeAuthReturnTo());
    }, [authIsLoading, router, isSignedIn]);

    useEffect(() => {
        const authNotice = sessionStorage.getItem("finnri_auth_notice");
        if (authNotice) {
            setNotice(authNotice);
            sessionStorage.removeItem("finnri_auth_notice");
        }
    }, []);

    useEffect(() => {
        if (step !== "otp") return;
        const timer = window.setInterval(() => setOtpClock(Date.now()), 1000);
        return () => window.clearInterval(timer);
    }, [step]);

    const handleGoogleCredential = async (credential: string, nonce: string) => {
        setIsGoogleLoading(true);
        setError(null);
        try {
            const result = await AuthAPI.loginGoogle({
                id_token: credential,
                nonce,
                guest_uuid: user?.is_guest ? user.uuid : undefined,
                device_id: webDeviceID(),
                biometrics_enabled: false,
            });
            trackAnalyticsEvent(ANALYTICS_EVENTS.funnelAuthenticated, { method: "google" });
            completeLogin(result.data.user);
        } catch (requestError) {
            setError(apiErrorMessage(requestError, "Google sign-in failed."));
        } finally {
            setIsGoogleLoading(false);
        }
    };

    const normalizedIdentifier = () => loginType === "email"
        ? identifier.trim().toLowerCase()
        : identifier.replace(/[\s()-]/g, "").trim();

    const validateIdentifier = (value: string) => {
        if (loginType === "email" && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value)) return "Enter a valid email address.";
        if (loginType === "phone" && value.replace(/\D/g, "").length < 8) return "Enter a valid phone number with country code.";
        return "";
    };

    const sendCode = async (value: string) => {
        const response = await AuthAPI.sendOTP(value);
        const now = Date.now();
        setDevOTP(response.data.dev_otp || "");
        setOtp("");
        setOtpExpiresAt(response.data.expires_at);
        setResendAvailableAt(now + RESEND_COOLDOWN_MS);
        setOtpClock(now);
    };

    const handleIdentify = async (event: FormEvent) => {
        event.preventDefault();
        const value = normalizedIdentifier();
        const validationError = validateIdentifier(value);
        if (validationError) { setError(validationError); return; }
        setIsLoading(true); setError(null);
        try {
            setIdentifier(value);
            const response = await AuthAPI.identify(value);
            if (response.data.exists) {
                setAuthMode("login");
                setPin("");
                setStep("pin");
            } else {
                await sendCode(value);
                setOtpNotice("Verification code sent.");
                setAuthMode("register");
                setStep("otp");
            }
        } catch (requestError) {
            setError(apiErrorMessage(requestError, "We couldn’t check this account."));
        } finally { setIsLoading(false); }
    };

    const handleVerifyOTP = async (event: FormEvent) => {
        event.preventDefault();
        if (!/^\d{6}$/.test(otp)) { setError("Enter the 6-digit verification code."); return; }
        setIsLoading(true); setError(null);
        try {
            const response = await AuthAPI.verifyOTP(identifier, otp);
            sessionStorage.setItem("finnri_claim_token", response.data.claim_token);
            setPin("");
            setStep("pin");
        } catch (requestError) {
            setError(apiErrorMessage(requestError, "That verification code was not accepted."));
        } finally { setIsLoading(false); }
    };

    const handleFinalAuth = async (event: FormEvent) => {
        event.preventDefault();
        if (!/^\d{4}$/.test(pin)) { setError("Enter a 4-digit PIN."); return; }
        if (authMode !== "login" && /^(\d)\1{3}$/.test(pin)) { setError("Choose a PIN with more than one distinct digit."); return; }
        setIsLoading(true); setError(null);
        try {
            const deviceID = webDeviceID();
            let response;
            if (authMode === "register") {
                const claimToken = sessionStorage.getItem("finnri_claim_token");
                if (!claimToken) throw new Error("missing_claim");
                response = await AuthAPI.register({
                    claim_token: claimToken,
                    pin,
                    guest_uuid: user?.is_guest ? user.uuid : undefined,
                    device_id: deviceID,
                    biometrics_enabled: false,
                });
            } else if (authMode === "reset") {
                const claimToken = sessionStorage.getItem("finnri_claim_token");
                if (!claimToken) throw new Error("missing_claim");
                response = await AuthAPI.resetPIN({ claim_token: claimToken, pin, device_id: deviceID });
            } else {
                response = await AuthAPI.login({ identifier, pin, device_id: deviceID });
            }
            sessionStorage.removeItem("finnri_claim_token");
            completeLogin(response.data.user);
        } catch (requestError) {
            setError(apiErrorMessage(requestError, authMode === "login" ? "That PIN didn’t work. Try again." : "Your verification session expired. Request a new code."));
        } finally { setIsLoading(false); }
    };

    const beginReset = async () => {
        setIsLoading(true); setError(null);
        try {
            await sendCode(identifier);
            setOtpNotice("Verification code sent.");
            setAuthMode("reset");
            setStep("otp");
        } catch (requestError) {
            setError(apiErrorMessage(requestError, "We couldn’t send a reset code."));
        } finally { setIsLoading(false); }
    };

    const handleGuestLogin = async () => {
        setIsLoading(true); setError(null);
        try {
            completingAuth.current = true;
            await loginAsGuest();
            trackAnalyticsEvent(ANALYTICS_EVENTS.funnelAuthenticated, { method: "guest" });
            router.replace(consumeAuthReturnTo());
        }
        catch (requestError) { setError(apiErrorMessage(requestError, "We couldn’t open a guest workspace.")); }
        finally { setIsLoading(false); }
    };

    const resendCode = async () => {
        setIsLoading(true); setError(null);
        try { await sendCode(identifier); setOtpNotice("A new verification code was sent."); }
        catch (requestError) { setError(apiErrorMessage(requestError, "We couldn’t resend the code.")); }
        finally { setIsLoading(false); }
    };

    const chooseType = (type: "email" | "phone") => {
        setLoginType(type); setIdentifier(""); setError(null); setOtpNotice(""); setStep("identifier");
    };

    const resendSeconds = Math.max(0, Math.ceil((resendAvailableAt - otpClock) / 1000));
    const expiresAtTime = new Date(otpExpiresAt).getTime();
    const expirySeconds = Number.isFinite(expiresAtTime) ? Math.max(0, Math.ceil((expiresAtTime - otpClock) / 1000)) : 0;

    if (authIsLoading || isSignedIn) {
        return <main className="font-body grid min-h-dvh place-items-center bg-background text-sm font-semibold text-muted">Opening Finnri…</main>;
    }

    const field = "h-12 w-full rounded-2xl border border-border bg-card px-4 text-base outline-none transition focus:border-accent/60 focus:ring-4 focus:ring-accent/10";
    const primary = "flex min-h-12 w-full items-center justify-center gap-2 rounded-full bg-accent text-[15px] font-extrabold text-on-accent shadow-button transition active:scale-[0.99] disabled:opacity-60";
    const quiet = "flex min-h-12 w-full items-center justify-center gap-2 rounded-full bg-track px-5 text-[15px] font-extrabold transition active:scale-[0.99] disabled:opacity-60";
    const backButton = "-ml-2 inline-flex min-h-11 items-center gap-1.5 rounded-full px-2 text-sm font-bold text-muted hover:text-foreground";
    const option = "group flex w-full items-center gap-4 rounded-[22px] border border-edge bg-card p-4 text-left shadow-lift transition disabled:opacity-60";
    const Headline = step === "choice" ? "h1" : "p";

    return (
        <main className="font-body flex min-h-dvh flex-col bg-background text-foreground lg:flex-row">
            {/* The tinted block: what Finnri does, and three lines of it doing so. */}
            <section className="relative overflow-hidden rounded-b-[36px] bg-block pb-7 pl-[max(1.25rem,var(--safe-left))] pr-[max(1.25rem,var(--safe-right))] pt-[calc(var(--safe-top)+1.25rem)] lg:flex lg:min-h-dvh lg:w-[58%] lg:flex-col lg:rounded-none lg:rounded-br-[56px] lg:px-16 lg:py-14">
                <svg aria-hidden="true" viewBox="0 0 800 300" preserveAspectRatio="none" className="pointer-events-none absolute inset-x-0 bottom-0 hidden h-[38%] w-full text-art lg:block">
                    <path d="M0 240 C 120 180, 200 130, 300 200 S 470 40, 560 70" fill="none" stroke="currentColor" strokeWidth="2.5" />
                    <path d="M560 70 C 620 90, 680 80, 800 20" fill="none" stroke="currentColor" strokeWidth="2.5" strokeDasharray="3 9" strokeLinecap="round" />
                    <path d="M0 280 C 160 200, 260 190, 380 230 S 620 80, 800 100" fill="none" stroke="currentColor" strokeWidth="1.5" opacity="0.6" />
                    <circle cx="560" cy="70" r="6" className="fill-accent" />
                </svg>
                <Link href="/" aria-label="Finnri home" className="relative inline-flex min-h-11 items-center"><BrandMark compact tagline={false} /></Link>
                <div className="relative mt-5 lg:my-auto lg:max-w-xl">
                    <Headline className="text-balance text-[28px] font-extrabold leading-[1.15] tracking-[-0.02em] lg:text-[46px] lg:leading-[1.08]">Track money the way you talk</Headline>
                    <p className="mt-2 text-[15px] text-muted lg:mt-4 lg:text-lg">Type what you spent. Finnri does the sorting.</p>
                    <ul aria-label="Examples" className={`mt-5 max-w-md space-y-3 rounded-[24px] border border-edge bg-card p-4 shadow-lift lg:mt-9 ${step === "choice" ? "" : "max-lg:hidden"}`}>
                        {EXAMPLES.map((example) => (
                            <li key={example.title} className="flex items-center gap-2.5">
                                <span className="min-w-0 flex-1 text-[13px] font-semibold leading-[1.35] text-muted">“{example.said}”</span>
                                <ChevronRight className="h-4 w-4 shrink-0 text-muted" aria-hidden />
                                <span className={`grid h-8 w-8 shrink-0 place-items-center rounded-full ${example.tone}`}><example.icon className="h-4 w-4" aria-hidden /></span>
                                <span className="w-[104px] shrink-0"><span className="block text-[13px] font-extrabold leading-4">{example.title}</span><span className="block text-[11px] leading-4 text-muted">{example.detail}</span></span>
                            </li>
                        ))}
                    </ul>
                </div>
            </section>

            <section className="flex flex-1 flex-col justify-end pb-[max(1.5rem,var(--safe-bottom))] pl-[max(1rem,var(--safe-left))] pr-[max(1rem,var(--safe-right))] pt-6 lg:items-center lg:justify-center lg:px-10">
                <div className="mx-auto w-full max-w-[400px]">
                    {notice && <div role="status" className="mb-4 flex items-start gap-2 rounded-2xl bg-warning-surface p-3 text-sm font-semibold text-warning"><AlertCircle className="mt-0.5 h-4 w-4 shrink-0" /><span>{notice}</span></div>}
                    {error && <div role="alert" className="mb-4 flex items-start gap-2 rounded-2xl bg-negative/10 p-3 text-sm font-semibold text-negative"><AlertCircle className="mt-0.5 h-4 w-4 shrink-0" /><span>{error}</span></div>}

                    {step === "choice" && <div className="space-y-3">
                        <GoogleSignInButton busy={isGoogleLoading} onCredential={(credential, nonce) => void handleGoogleCredential(credential, nonce)} onError={setError} />
                        {isGoogleLoading && <p className="flex items-center justify-center gap-2 text-sm text-muted"><Loader2 className="h-4 w-4 animate-spin" /> Signing you in…</p>}
                        {/*
                          Email and phone sign-in are switched off for
                          launch — the backend refuses OTP outright, so
                          offering these would walk someone into a 503 on
                          the one screen they cannot get past. When they
                          are switched on, they sit behind one button.
                        */}
                        {EMAIL_LOGIN_ENABLED && (otherWaysOpen ? <div className="disclosure-enter space-y-2">
                            <button type="button" onClick={() => chooseType("email")} className={option}><span className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-track"><Mail className="h-5 w-5" /></span><span className="min-w-0 flex-1"><span className="block font-extrabold">Continue with email</span><span className="block text-[13px] text-muted">PIN for returning users, a code to register</span></span><ChevronRight className="h-5 w-5 text-muted" /></button>
                            <button type="button" onClick={() => chooseType("phone")} className={option}><span className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-track"><Phone className="h-5 w-5" /></span><span className="min-w-0 flex-1"><span className="block font-extrabold">Continue with phone</span><span className="block text-[13px] text-muted">Your number with country code</span></span><ChevronRight className="h-5 w-5 text-muted" /></button>
                        </div> : <button type="button" onClick={() => setOtherWaysOpen(true)} className={quiet}>Use email or phone instead</button>)}
                        <button type="button" onClick={() => void handleGuestLogin()} disabled={isLoading} className="flex min-h-12 w-full items-center justify-center gap-2 rounded-full text-[15px] font-extrabold transition hover:bg-track disabled:opacity-60">
                            Start for free
                            {isLoading && <Loader2 className="h-4 w-4 animate-spin text-muted" aria-hidden />}
                        </button>
                        <p className="px-4 text-center text-[13px] leading-5 text-muted">No sign-up needed. Your entries stay in this browser until you sign in.</p>
                        <p className="mx-6 border-t border-border px-2 pt-4 text-center text-[13px] leading-5 text-muted">Coming from the Android app? Use the same account and everything you’ve logged is here.</p>
                    </div>}

                    {step === "identifier" && <form onSubmit={handleIdentify} className="space-y-4">
                        <button type="button" onClick={() => { setStep("choice"); setError(null); }} className={backButton}><ArrowLeft className="h-4 w-4" /> Sign-in options</button>
                        <div><h1 className="text-[26px] font-extrabold leading-tight">Enter your {loginType}</h1><p className="mt-1 text-[15px] text-muted">We’ll check whether you already have a Finnri account.</p></div>
                        <label className="block"><span className="text-sm font-bold text-muted">{loginType === "email" ? "Email address" : "Phone number"}</span><input autoFocus required type={loginType === "email" ? "email" : "tel"} autoComplete={loginType === "email" ? "email" : "tel"} value={identifier} onChange={(event) => setIdentifier(event.target.value)} placeholder={loginType === "email" ? "name@example.com" : "+91 98765 43210"} className={`${field} mt-1`} /></label>
                        <button disabled={isLoading} className={primary}>{isLoading ? <Loader2 className="h-5 w-5 animate-spin" /> : <>Continue <ArrowRight className="h-4 w-4" /></>}</button>
                    </form>}

                    {step === "otp" && <form onSubmit={handleVerifyOTP} className="space-y-4">
                        <button type="button" onClick={() => { setStep("identifier"); setError(null); }} className={backButton}><ArrowLeft className="h-4 w-4" /> Change {loginType}</button>
                        <div><h1 className="text-[26px] font-extrabold leading-tight">Enter the code</h1><p className="mt-1 text-[15px] text-muted">Sent to <strong className="text-foreground">{identifier}</strong>.</p></div>
                        {otpNotice && <p role="status" className="rounded-2xl bg-positive-surface p-3 text-sm text-positive"><span className="font-bold">{otpNotice}</span> {expirySeconds > 0 ? `Code expires in ${formatCountdown(expirySeconds)}.` : "This code has expired. Request a new one."}</p>}
                        {/*
                          This panel printed a working sign-in code on the
                          page with a one-click Use code button. It was
                          meant for local development, but the server
                          decides whether dev_otp is returned — and a
                          deployed environment with the debug flag left on
                          turned this screen into an account-takeover tool
                          for anyone who knew an email address. It renders
                          only outside production now.
                        */}
                        {devOTP && process.env.NODE_ENV !== "production" && <div className="flex items-center justify-between rounded-2xl bg-warning-surface p-3 text-warning"><span className="text-sm font-semibold">Local code <code className="ml-1 text-base font-bold tracking-[0.2em]">{devOTP}</code></span><button type="button" onClick={() => setOtp(devOTP)} className="min-h-11 rounded-full bg-card px-4 text-sm font-bold">Use it</button></div>}
                        <input data-big required type="text" inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]{6}" maxLength={6} value={otp} onChange={(event) => setOtp(event.target.value.replace(/\D/g, ""))} placeholder="000000" aria-label="Verification code" className={`${field} h-14 text-center text-2xl font-bold tracking-[0.4em]`} />
                        <button disabled={isLoading} className={primary}>{isLoading ? <Loader2 className="h-5 w-5 animate-spin" /> : "Verify"}</button>
                        <button type="button" onClick={() => void resendCode()} disabled={isLoading || resendSeconds > 0} className="min-h-11 w-full text-center text-sm font-bold text-muted hover:text-foreground disabled:opacity-50">{resendSeconds > 0 ? `Send a new code in ${resendSeconds}s` : "Send a new code"}</button>
                    </form>}

                    {step === "pin" && <form onSubmit={handleFinalAuth} className="space-y-4">
                        <button type="button" onClick={() => { setStep(authMode === "login" ? "identifier" : "otp"); setError(null); }} className={backButton}><ArrowLeft className="h-4 w-4" /> Back</button>
                        <div><h1 className="text-[26px] font-extrabold leading-tight">{authMode === "login" ? "Enter your PIN" : authMode === "reset" ? "Choose a new PIN" : "Create your PIN"}</h1><p className="mt-1 text-[15px] text-muted">{authMode === "login" ? `Signing in as ${identifier}` : "Four digits, not all the same."}</p></div>
                        <span className="relative block"><Lock className="absolute left-4 top-1/2 h-5 w-5 -translate-y-1/2 text-muted" /><input data-big required autoFocus type="password" inputMode="numeric" autoComplete={authMode === "login" ? "current-password" : "new-password"} pattern="[0-9]{4}" maxLength={4} value={pin} onChange={(event) => setPin(event.target.value.replace(/\D/g, ""))} placeholder="••••" aria-label="Four digit PIN" className={`${field} h-14 pl-12 text-center text-2xl font-bold tracking-[0.4em]`} /></span>
                        <button disabled={isLoading} className={primary}>{isLoading ? <Loader2 className="h-5 w-5 animate-spin" /> : <>{authMode === "login" ? "Sign in" : authMode === "reset" ? "Save new PIN" : "Create account"} <ArrowRight className="h-4 w-4" /></>}</button>
                        {authMode === "login" && <button type="button" onClick={() => void beginReset()} disabled={isLoading} className="flex min-h-11 w-full items-center justify-center gap-2 text-sm font-bold text-muted hover:text-foreground disabled:opacity-50"><KeyRound className="h-4 w-4" /> Forgot your PIN? Reset it</button>}
                    </form>}
                </div>
            </section>
        </main>
    );
}
