"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import { X } from "lucide-react";
import Sheet, { sheetPrimary, sheetQuiet } from "@/app/components/ui/Sheet";
import { useAuth } from "@/app/context/AuthContext";
import { BRAND_CHARCOAL, BRAND_CORAL, MARK_PATH, TILE_MARK_TRANSFORM } from "@/app/lib/brand";
import { readHomeScreenState, rememberHomeScreenDone, rememberHomeScreenLater, SETTLE_SAVED_EVENT, shouldOfferHomeScreen } from "@/app/lib/home-screen";
import { cn } from "@/app/lib/utils";

// Safari moves its own buttons between iOS versions (Share sat in the bar, then
// behind •••, then in the menu beside the address), so each step says where
// else to look. Checked against Safari on iOS 27.2 in the Simulator.
const STEPS = [
    { title: "Tap Share", body: "In Safari’s bar, below. If it isn’t there, open the menu beside the address first." },
    { title: "Choose “Add to Home Screen”", body: "Tap View More or scroll if you don’t see it." },
    { title: "Tap Add", body: "Leave “Open as Web App” switched on." },
];

function isStandalone() {
    return (navigator as Navigator & { standalone?: boolean }).standalone === true || window.matchMedia("(display-mode: standalone)").matches;
}

/**
 * "Put Finnri on your Home Screen", offered in Safari on an iPhone once a
 * settle-up has been saved, to someone who is signed in. The rules, and why a
 * guest is left out, are in `app/lib/home-screen.ts`.
 * `aboveTabBar` lifts the card clear of the phone's bottom bar when it shows.
 */
export default function HomeScreenCard({ aboveTabBar }: { aboveTabBar: boolean }) {
    const { user } = useAuth();
    const guest = user?.is_guest !== false;
    const [offered, setOffered] = useState(false);
    const [stepsOpen, setStepsOpen] = useState(false);

    const check = useCallback(() => {
        setOffered(shouldOfferHomeScreen(readHomeScreenState({ userAgent: navigator.userAgent, standalone: isStandalone(), guest, local: localStorage, session: sessionStorage })));
    }, [guest]);

    useEffect(() => {
        queueMicrotask(check);
        window.addEventListener(SETTLE_SAVED_EVENT, check);
        return () => window.removeEventListener(SETTLE_SAVED_EVENT, check);
    }, [check]);

    // The card and a message ("₹450 payment recorded…") both sit at the foot of
    // the screen, and the message used to land on top of the card's button.
    // The card says how far up its top edge is; `globals.css` lifts messages past it.
    const cardRef = useRef<HTMLElement>(null);
    useEffect(() => {
        const card = cardRef.current;
        const root = card?.closest<HTMLElement>(".app-look");
        if (!card || !root) return;
        const measure = () => root.style.setProperty("--home-card-top", `${Math.max(0, window.innerHeight - card.getBoundingClientRect().top)}px`);
        measure();
        const observer = new ResizeObserver(measure);
        observer.observe(card);
        window.addEventListener("resize", measure);
        return () => { observer.disconnect(); window.removeEventListener("resize", measure); root.style.removeProperty("--home-card-top"); };
    }, [offered, aboveTabBar]);

    const done = () => { rememberHomeScreenDone(localStorage); setStepsOpen(false); setOffered(false); };
    const later = () => { rememberHomeScreenLater(sessionStorage); setStepsOpen(false); setOffered(false); };

    if (!offered) return null;
    return (
        <>
            <aside ref={cardRef} data-home-card aria-label="Put Finnri on your Home Screen" className={cn("fixed inset-x-4 z-[35] mx-auto max-w-md lg:hidden", aboveTabBar ? "bottom-[calc(var(--tabbar-space)+8px)]" : "bottom-[calc(12px+var(--safe-bottom))]")}>
                <div className="flex items-center gap-2.5 rounded-[24px] border border-edge bg-card py-2.5 pl-3 pr-1 shadow-lift-lg">
                    <svg aria-hidden="true" viewBox="0 0 100 100" className="h-10 w-10 shrink-0">
                        <rect width="100" height="100" rx="24" fill={BRAND_CHARCOAL} />
                        <path d={MARK_PATH} fill={BRAND_CORAL} transform={TILE_MARK_TRANSFORM} />
                    </svg>
                    <div className="min-w-0 flex-1">
                        <p className="text-sm font-extrabold leading-[1.3]">Put Finnri on your Home Screen</p>
                        <p className="mt-0.5 text-xs text-muted">Full screen, like an app</p>
                    </div>
                    <button type="button" onClick={() => setStepsOpen(true)} className="min-h-11 shrink-0 rounded-full bg-accent px-3.5 text-sm font-extrabold text-on-accent shadow-button">Show me</button>
                    <button type="button" onClick={done} aria-label="Close" className="-ml-3 grid h-11 w-11 shrink-0 place-items-center rounded-full"><X className="h-[18px] w-[18px]" strokeWidth={2.2} /></button>
                </div>
            </aside>
            {stepsOpen && (
                <Sheet
                    onClose={() => setStepsOpen(false)}
                    title="Put Finnri on your Home Screen"
                    description="Three taps, about ten seconds."
                    footer={<div className="flex gap-2"><button type="button" onClick={later} className={sheetQuiet}>Not now</button><button type="button" onClick={done} className={sheetPrimary}>Got it</button></div>}
                >
                    <ol className="space-y-2.5">
                        {STEPS.map((step, index) => (
                            <li key={step.title} className="flex items-start gap-3 rounded-[22px] border border-edge bg-card p-4 shadow-lift">
                                <span className="grid h-8 w-8 shrink-0 place-items-center rounded-full bg-selected text-sm font-extrabold text-eyebrow" aria-hidden>{index + 1}</span>
                                <span className="min-w-0">
                                    <span className="block text-[15px] font-extrabold leading-6">{step.title}</span>
                                    <span className="mt-0.5 block text-[13px] leading-5 text-muted">{step.body}</span>
                                </span>
                            </li>
                        ))}
                    </ol>
                    <p className="px-1 pt-4 text-[13px] leading-5 text-muted">Then open Finnri from its icon. It fills the screen, and asks you to sign in once more the first time.</p>
                </Sheet>
            )}
        </>
    );
}
