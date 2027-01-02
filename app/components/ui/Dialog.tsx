"use client";

import React, { useEffect, useRef } from "react";
import { createPortal } from "react-dom";
import { cn } from "@/app/lib/utils";

const FOCUSABLE = "a[href],button:not([disabled]),input:not([disabled]),select:not([disabled]),textarea:not([disabled]),[tabindex]:not([tabindex='-1'])";

// Nested dialogs share one body-scroll lock. Saving and restoring the overflow
// per instance leaves it stuck when a dialog and the confirmation it opened
// unmount in the same commit: the outer restores "", then the inner restores
// the "hidden" it captured. Only the outermost lock touches the body.
let lockDepth = 0;
let overflowBeforeLock = "";

function lockBodyScroll() {
    if (lockDepth === 0) {
        overflowBeforeLock = document.body.style.overflow;
        document.body.style.overflow = "hidden";
    }
    lockDepth += 1;
}

function unlockBodyScroll() {
    lockDepth = Math.max(0, lockDepth - 1);
    if (lockDepth === 0) document.body.style.overflow = overflowBeforeLock;
}

/**
 * `placement="sheet"` is the app's one shared pop-up: it rises from the bottom
 * of a phone and sits as a panel down the right-hand side of a desktop. Use it
 * through `Sheet.tsx`, which lays out its heading, body and buttons.
 */
export default function Dialog({ open, onClose, labelledBy, children, className, panelClassName, animated = true, placement = "dialog" }: {
    open: boolean;
    onClose: () => void;
    labelledBy: string;
    children: React.ReactNode;
    className?: string;
    panelClassName?: string;
    /** False for panels that bring their own entrance, like the side drawer. */
    animated?: boolean;
    placement?: "dialog" | "sheet";
}) {
    const panelRef = useRef<HTMLDivElement>(null);
    const triggerRef = useRef<HTMLElement | null>(null);

    useEffect(() => {
        if (!open) return;
        triggerRef.current = document.activeElement as HTMLElement | null;
        lockBodyScroll();
        const panel = panelRef.current;
        const focusables = () => Array.from(panel?.querySelectorAll<HTMLElement>(FOCUSABLE) || []).filter((element) => !element.hasAttribute("hidden"));
        window.requestAnimationFrame(() => (focusables()[0] || panel)?.focus());

        const onKeyDown = (event: KeyboardEvent) => {
            const dialogs = Array.from(document.querySelectorAll<HTMLElement>("[role='dialog']"));
            if (dialogs[dialogs.length - 1] !== panel) return;
            if (event.key === "Escape") { event.preventDefault(); onClose(); return; }
            if (event.key !== "Tab") return;
            const items = focusables();
            if (!items.length) { event.preventDefault(); panel?.focus(); return; }
            const first = items[0];
            const last = items[items.length - 1];
            if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus(); }
            else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); }
        };
        document.addEventListener("keydown", onKeyDown);
        return () => {
            document.removeEventListener("keydown", onKeyDown);
            unlockBodyScroll();
            triggerRef.current?.focus?.();
        };
    }, [onClose, open]);

    if (!open || typeof document === "undefined") return null;
    const sheet = placement === "sheet";
    return createPortal(
        <div data-sheet={sheet ? "" : undefined} className={cn("font-body fixed inset-0 z-[120] flex items-end justify-center", sheet ? "lg:items-stretch lg:justify-end" : "sm:items-center sm:p-6", className)}>
            <button type="button" aria-label="Close dialog" tabIndex={-1} onClick={onClose} className="absolute inset-0 cursor-default bg-black/50 backdrop-blur-[2px]" />
            <div
                ref={panelRef}
                role="dialog"
                aria-modal="true"
                aria-labelledby={labelledBy}
                tabIndex={-1}
                className={cn(
                    "relative w-full text-foreground outline-none",
                    sheet
                        ? cn(animated && "sheet-enter", "flex max-h-[94dvh] flex-col overflow-hidden rounded-t-[28px] bg-background shadow-lift-lg lg:h-full lg:max-h-none lg:w-(--sheet-panel) lg:rounded-none lg:rounded-l-[28px]")
                        : cn(animated && "dialog-enter", "max-h-[92dvh] overflow-y-auto rounded-t-3xl border border-border bg-card shadow-2xl sm:max-h-[calc(100dvh-3rem)] sm:rounded-3xl app:border-edge app:shadow-lift-lg"),
                    panelClassName,
                )}
            >
                {children}
            </div>
        </div>,
        // Inside the app's look when there is one, so the pop-up wears its colours and typeface.
        document.getElementById("app-portal") ?? document.body,
    );
}
