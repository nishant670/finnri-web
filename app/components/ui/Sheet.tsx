"use client";

import React, { FormEvent, ReactNode, useId } from "react";
import { X } from "lucide-react";
import Dialog from "@/app/components/ui/Dialog";
import { cn } from "@/app/lib/utils";

/**
 * The app's one pop-up. On a phone it rises from the bottom; on a desktop it
 * is a panel down the right-hand side. Either way it is the same three parts:
 * a tinted heading (title, an optional line and an optional big figure), a
 * body that scrolls, and buttons pinned at the foot.
 *
 * Pass `onSubmit` and the whole sheet becomes one form, so the buttons at the
 * foot can submit it.
 */
export default function Sheet({ open = true, onClose, title, description, hero, children, footer, onSubmit, bodyClassName }: {
    open?: boolean;
    onClose: () => void;
    title: string;
    description?: string;
    /** Sits under the title in the tinted heading, such as the amount. */
    hero?: ReactNode;
    children: ReactNode;
    footer?: ReactNode;
    onSubmit?: (event: FormEvent<HTMLFormElement>) => void;
    bodyClassName?: string;
}) {
    const titleId = useId();
    const parts = (
        <>
            <div className="shrink-0 rounded-b-[28px] bg-block px-5 pb-5 pt-2.5 lg:pt-5">
                <div className="mx-auto mb-3 h-1 w-9 rounded-full bg-art lg:hidden" aria-hidden />
                <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0 pt-1.5">
                        <h2 id={titleId} className="text-lg font-extrabold leading-6">{title}</h2>
                        {description && <p className="mt-1 text-[13px] leading-5 text-muted">{description}</p>}
                    </div>
                    <button type="button" onClick={onClose} aria-label="Close" className="-mr-1 grid h-11 w-11 shrink-0 place-items-center rounded-full">
                        <span className="grid h-10 w-10 place-items-center rounded-full border border-edge bg-card shadow-lift"><X className="h-[18px] w-[18px]" strokeWidth={2.2} /></span>
                    </button>
                </div>
                {hero}
            </div>
            <div className={cn("min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 py-4", bodyClassName)}>{children}</div>
            {footer && <div className="shrink-0 px-4 pb-[max(1rem,var(--safe-bottom,0px))] pt-2">{footer}</div>}
        </>
    );
    return (
        <Dialog open={open} onClose={onClose} labelledBy={titleId} placement="sheet">
            {onSubmit ? <form onSubmit={onSubmit} className="flex min-h-0 flex-1 flex-col">{parts}</form> : parts}
        </Dialog>
    );
}

/** The sheet's buttons: a coral one that does the thing, a quiet one beside it. */
export const sheetPrimary = "inline-flex min-h-12 flex-1 items-center justify-center gap-2 rounded-full bg-accent px-6 text-[15px] font-extrabold text-on-accent shadow-button transition active:scale-[0.99] disabled:opacity-60";
export const sheetQuiet = "inline-flex min-h-12 items-center justify-center gap-2 rounded-full bg-track px-6 text-[15px] font-extrabold transition active:scale-[0.99] disabled:opacity-60";
