"use client";

import React, { FormEvent, useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import {
    Bell,
    CheckCheck,
    ChevronRight,
    CircleUserRound,
    House,
    Inbox,
    Search,
    ShieldAlert,
    TableProperties,
    TrendingUp,
    Users,
    Wallet,
    X,
    type LucideIcon,
} from "lucide-react";
import { cn } from "@/app/lib/utils";
import { useAuth } from "@/app/context/AuthContext";
import { AppNotification, NotificationsAPI } from "@/app/lib/api";
import { formatDate } from "@/app/lib/format";
import { notificationDestination } from "@/app/lib/notifications";
import { isPage, PLACES, placeFor, sectionTabs, SIDEBAR, sidebarRowFor, type ShellPage } from "@/app/lib/shell-nav";
import GuestClaimModal from "@/app/components/dashboard/GuestClaimModal";
import HomeScreenCard from "@/app/components/dashboard/HomeScreenCard";
import { ShellProvider } from "@/app/components/dashboard/shell-context";
import BrandMark from "@/app/components/ui/BrandMark";

/**
 * The signed-in app's frame (web refresh, step 1).
 *
 * A phone gets the app's five places along a bottom bar: Insights, Money,
 * Home, Splits, Profile. A desktop gets a sidebar: Home, Transactions,
 * Insights, Money, Splits, and the person at its foot. Where each page lives
 * is in `app/lib/shell-nav.ts`; a place with more than one page shows them as
 * tabs across its top, so every page the old menu had is still one tap away.
 */
const ICONS: Record<string, LucideIcon> = {
    insights: TrendingUp,
    money: Wallet,
    home: House,
    splits: Users,
    profile: CircleUserRound,
    transactions: TableProperties,
};

/** The pages of a place, as a row of tabs. */
function SectionTabs({ pages, pathname, label, className }: { pages: ShellPage[]; pathname: string; label: string; className?: string }) {
    if (!pages.length) return null;
    return (
        <nav aria-label={label} className={cn("max-w-full overflow-x-auto", className)}>
            <ul className="inline-flex gap-1 rounded-full bg-track p-1">
                {pages.map((page) => {
                    const active = isPage(page.href, pathname);
                    return (
                        <li key={page.href}>
                            <Link href={page.href} aria-current={active ? "page" : undefined} className={cn("flex min-h-11 items-center whitespace-nowrap rounded-full px-4 text-sm lg:min-h-10", active ? "border border-edge bg-card font-extrabold shadow-lift" : "font-semibold text-muted hover:text-foreground")}>{page.name}</Link>
                        </li>
                    );
                })}
            </ul>
        </nav>
    );
}

function notificationTime(value: string) {
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return "";
    const minutes = Math.max(0, Math.floor((Date.now() - date.getTime()) / 60000));
    if (minutes < 1) return "Just now";
    if (minutes < 60) return `${minutes}m ago`;
    if (minutes < 1440) return `${Math.floor(minutes / 60)}h ago`;
    return formatDate(date);
}

const subscribeToNothing = () => () => undefined;

// False while React hydrates this component, true on every later render.
// AuthProvider sits above the route's Suspense boundary, so it can restore the
// saved session before this boundary hydrates; without this guard the
// hydration render sees the session and mismatches the server's loading shell.
function useHydrated() {
    return useSyncExternalStore(subscribeToNothing, () => true, () => false);
}

export default function DashboardLayout({ children }: { children: React.ReactNode }) {
    // A page can ask for the phone's whole screen (an open group does): see shell-context.tsx.
    const [focused, setFocused] = useState(false);
    const [isNotificationsOpen, setIsNotificationsOpen] = useState(false);
    const [notifications, setNotifications] = useState<AppNotification[]>([]);
    const [unreadCount, setUnreadCount] = useState(0);
    const [isNotificationsLoading, setIsNotificationsLoading] = useState(false);
    const [globalSearch, setGlobalSearch] = useState("");
    const [isMobileSearchOpen, setIsMobileSearchOpen] = useState(false);
    const [guestPromptDismissed, setGuestPromptDismissed] = useState(false);
    const notificationPanelRef = useRef<HTMLDivElement | null>(null);
    const pathname = usePathname();
    const router = useRouter();
    const searchParams = useSearchParams();
    const transactionQuery = pathname.startsWith("/dashboard/transactions") ? searchParams.get("q") || "" : "";
    const { user, isSignedIn, isLoading, beginGuestClaim } = useAuth();
    const isHydrated = useHydrated();

    useEffect(() => {
        setGuestPromptDismissed(sessionStorage.getItem("finnri_guest_prompt_dismissed") === "1");
    }, []);

    const loadNotifications = useCallback(async () => {
        setIsNotificationsLoading(true);
        try {
            const response = await NotificationsAPI.list("all");
            setNotifications(response.data.notifications.slice(0, 6));
            setUnreadCount(response.data.unread_count);
        } catch {
            setNotifications([]);
        } finally {
            setIsNotificationsLoading(false);
        }
    }, []);

    useEffect(() => {
        if (!isLoading && !isSignedIn) router.replace("/login");
    }, [isLoading, router, isSignedIn]);

    useEffect(() => {
        if (isSignedIn) void loadNotifications();
    }, [loadNotifications, isSignedIn]);

    useEffect(() => {
        setGlobalSearch(transactionQuery);
    }, [transactionQuery]);

    useEffect(() => {
        const handleClick = (event: MouseEvent) => {
            if (notificationPanelRef.current && !notificationPanelRef.current.contains(event.target as Node)) {
                setIsNotificationsOpen(false);
            }
        };
        document.addEventListener("mousedown", handleClick);
        return () => document.removeEventListener("mousedown", handleClick);
    }, []);

    const handleSearch = (event: FormEvent<HTMLFormElement>) => {
        event.preventDefault();
        const query = String(new FormData(event.currentTarget).get("q") || "").trim();
        const next = pathname.startsWith("/dashboard/transactions")
            ? new URLSearchParams(searchParams.toString())
            : new URLSearchParams();
        if (query) next.set("q", query);
        else next.delete("q");
        next.delete("page");
        setIsMobileSearchOpen(false);
        router.push(next.size ? `/dashboard/transactions?${next.toString()}` : "/dashboard/transactions");
    };

    const openNotification = async (notification: AppNotification) => {
        if (!notification.read_at) await NotificationsAPI.markRead(notification.id);
        setIsNotificationsOpen(false);
        await loadNotifications();
        const destination = notificationDestination(notification.action_url);
        if (destination) router.push(destination);
    };

    const place = placeFor(pathname);
    const sidebarRow = sidebarRowFor(pathname);
    const shell = useMemo(() => ({ setFocused }), []);

    if (!isHydrated || isLoading || !isSignedIn) {
        return <div className="grid min-h-dvh place-items-center bg-background text-sm font-semibold text-muted">Opening your dashboard…</div>;
    }

    const searchForm = (className: string, autoFocus = false) => (
        <form onSubmit={handleSearch} className={cn("relative", className)} role="search">
            <Search className="pointer-events-none absolute left-4 top-1/2 h-4 w-4 -translate-y-1/2 text-muted" />
            <input
                name="q"
                value={globalSearch}
                autoFocus={autoFocus}
                onChange={(event) => setGlobalSearch(event.target.value)}
                placeholder="Search transactions"
                aria-label="Search transactions"
                className="h-11 w-full rounded-full border border-border bg-card pl-11 pr-4 text-sm outline-none transition placeholder:text-muted focus:border-accent/60 focus:ring-4 focus:ring-accent/10"
            />
            <button type="submit" className="sr-only">Run transaction search</button>
        </form>
    );

    const initial = (user?.username || "G").slice(0, 1).toUpperCase();

    return (
        <ShellProvider value={shell}>
            <div className="font-body min-h-dvh bg-background text-foreground lg:flex">
                <a href="#dashboard-content" className="fixed left-4 top-3 z-[180] -translate-y-20 rounded-xl bg-accent px-4 py-3 text-sm font-bold text-on-accent transition-transform focus:translate-y-0">Skip to content</a>

                {/* Desktop: the sidebar. */}
                <aside className="sticky top-0 hidden h-screen w-[256px] shrink-0 flex-col bg-block px-4 pb-4 pt-6 lg:flex">
                    <Link href="/dashboard" aria-label="Finnri home" className="flex h-11 items-center px-3">
                        <BrandMark compact tagline={false} />
                    </Link>
                    <nav className="mt-6 flex-1 space-y-1 overflow-y-auto" aria-label="Main">
                        {SIDEBAR.map((row) => {
                            const active = sidebarRow === row.id;
                            const Icon = ICONS[row.id];
                            return (
                                <Link key={row.id} href={row.href} aria-current={active ? "page" : undefined} className={cn("flex h-12 items-center gap-3 rounded-full border px-4 text-[15px] transition-colors", active ? "border-edge bg-card font-extrabold shadow-lift" : "border-transparent font-semibold hover:bg-card/50")}>
                                    <Icon className={cn("h-5 w-5 shrink-0", active ? "text-eyebrow" : "text-muted")} strokeWidth={active ? 2.2 : 1.9} />
                                    {row.name}
                                </Link>
                            );
                        })}
                    </nav>

                    {user?.is_guest && !guestPromptDismissed && <div className="mb-3 rounded-[22px] border border-edge bg-card p-3 shadow-lift">
                        <div className="flex items-start gap-2"><ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-warning" /><div className="min-w-0 flex-1"><p className="text-xs font-extrabold">Save this workspace</p><p className="mt-1 text-[11px] leading-4 text-muted">Clearing browser data or switching devices can permanently lose this guest data.</p></div><button type="button" onClick={() => { sessionStorage.setItem("finnri_guest_prompt_dismissed", "1"); setGuestPromptDismissed(true); }} className="rounded p-1 text-muted hover:text-foreground" aria-label="Dismiss save workspace prompt"><X className="h-3.5 w-3.5" /></button></div>
                        <button type="button" onClick={beginGuestClaim} className="mt-3 min-h-9 w-full rounded-full bg-track px-3 text-xs font-extrabold">Save workspace</button>
                    </div>}
                    <Link href="/dashboard/settings" aria-current={place.id === "profile" ? "page" : undefined} className={cn("flex items-center gap-3 rounded-[22px] border p-2.5 transition-colors", place.id === "profile" ? "border-edge bg-card shadow-lift" : "border-transparent bg-card/50 hover:bg-card")}>
                        <span className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-selected text-sm font-extrabold text-eyebrow">{initial}</span>
                        <span className="min-w-0 flex-1">
                            <span className="block truncate text-sm font-extrabold">{user?.username || "Guest"}</span>
                            <span className="block truncate text-xs text-muted">Profile and settings</span>
                        </span>
                        <ChevronRight className="h-4 w-4 shrink-0 text-muted" aria-hidden />
                    </Link>
                </aside>

                <div className="min-w-0 flex-1">
                    <header className={cn("sticky top-0 z-30 bg-background/95 pt-[var(--safe-top)] backdrop-blur-xl", focused && "max-lg:hidden")}>
                        <div className="flex h-16 items-center gap-1 pl-[max(1rem,var(--safe-left))] pr-[max(0.5rem,var(--safe-right))] sm:px-6 lg:h-[68px] lg:gap-4 lg:px-8">
                            <p className="min-w-0 flex-1 truncate text-[22px] font-extrabold lg:hidden">{place.name}</p>
                            {searchForm("hidden max-w-[460px] flex-1 lg:block")}
                            <div className="hidden flex-1 lg:block" />
                            <button
                                className="grid h-11 w-11 place-items-center rounded-full lg:hidden"
                                onClick={() => setIsMobileSearchOpen((open) => !open)}
                                aria-label={isMobileSearchOpen ? "Close search" : "Search transactions"}
                                aria-expanded={isMobileSearchOpen}
                            >
                                {isMobileSearchOpen ? <X className="h-[22px] w-[22px]" /> : <Search className="h-[22px] w-[22px]" />}
                            </button>

                            <div className="relative" ref={notificationPanelRef}>
                                <button
                                    onClick={() => setIsNotificationsOpen((open) => !open)}
                                    className="relative grid h-11 w-11 place-items-center rounded-full text-foreground lg:border lg:border-edge lg:bg-card lg:shadow-lift"
                                    aria-label="Notifications"
                                    aria-expanded={isNotificationsOpen}
                                >
                                    <Bell className="h-[22px] w-[22px] lg:h-5 lg:w-5" />
                                    {unreadCount > 0 && <span className="absolute right-0 top-0 grid min-h-5 min-w-5 place-items-center rounded-full bg-badge px-1 text-[10px] font-bold text-white">{unreadCount > 99 ? "99+" : unreadCount}</span>}
                                </button>
                                {isNotificationsOpen && (
                                    <div className="absolute right-0 mt-3 w-[min(360px,calc(100vw-2rem))] overflow-hidden rounded-[22px] border border-edge bg-card shadow-lift-lg">
                                        <div className="flex items-center justify-between border-b border-border px-4 py-3">
                                            <div><p className="text-sm font-extrabold">Notifications</p><p className="text-xs text-muted">{unreadCount} unread</p></div>
                                            <button
                                                onClick={async () => { await NotificationsAPI.markAllRead(); await loadNotifications(); }}
                                                disabled={!unreadCount}
                                                className="grid h-11 w-11 place-items-center rounded-full text-muted hover:bg-track disabled:opacity-40"
                                                aria-label="Mark all notifications as read"
                                            ><CheckCheck className="h-4 w-4" /></button>
                                        </div>
                                        <div className="max-h-96 overflow-y-auto">
                                            {isNotificationsLoading ? <p className="p-6 text-center text-sm text-muted">Loading…</p> : notifications.length === 0 ? (
                                                <div className="p-8 text-center text-muted"><Inbox className="mx-auto mb-2 h-7 w-7" /><p className="text-sm font-semibold">Nothing needs your attention</p></div>
                                            ) : notifications.map((notification) => (
                                                <button key={notification.id} onClick={() => void openNotification(notification)} className={cn("w-full border-b border-border px-4 py-3 text-left last:border-b-0 hover:bg-track", !notification.read_at && "bg-selected/60")}>
                                                    <div className="flex items-start gap-3"><span className={cn("mt-1.5 h-2 w-2 shrink-0 rounded-full", notification.read_at ? "bg-border" : "bg-accent")} /><span className="min-w-0"><span className="block text-sm font-bold">{notification.title}</span><span className="mt-0.5 block text-xs leading-5 text-muted">{notification.body}</span><span className="mt-1 block text-xs text-muted">{notificationTime(notification.created_at)}</span></span></div>
                                                </button>
                                            ))}
                                        </div>
                                    </div>
                                )}
                            </div>
                        </div>
                        {isMobileSearchOpen ? <div className="px-4 pb-3 lg:hidden">{searchForm("w-full", true)}</div> : null}
                        <SectionTabs pages={sectionTabs(pathname, false)} pathname={pathname} label={`${place.name} pages`} className="px-4 pb-3 lg:hidden" />
                    </header>
                    <main
                        id="dashboard-content"
                        tabIndex={-1}
                        className={cn(
                            "mx-auto max-w-[1600px] outline-none sm:px-6 lg:px-8 lg:py-7",
                            focused
                                ? "max-lg:p-0!"
                                : "pb-[calc(var(--tabbar-space)+1.5rem)] pl-[max(1rem,var(--safe-left))] pr-[max(1rem,var(--safe-right))] pt-2 lg:pb-7",
                        )}
                    >
                        <SectionTabs pages={sectionTabs(pathname, true)} pathname={pathname} label={`${place.name} pages`} className="mb-5 hidden lg:block" />
                        {children}
                    </main>
                </div>

                {/* Phone: the five places. Hidden while a page has the whole screen. */}
                {!focused && (
                    <nav aria-label="Main" data-shell-tabbar className="pointer-events-none fixed inset-x-0 bottom-0 z-40 pb-[calc(12px+var(--safe-bottom))] pl-[max(0.75rem,var(--safe-left))] pr-[max(0.75rem,var(--safe-right))] lg:hidden">
                        <ul className="pointer-events-auto mx-auto flex h-16 max-w-[440px] items-center gap-1 rounded-full border border-edge bg-card px-2 shadow-tab">
                            {PLACES.map((item) => {
                                const active = item.id === place.id;
                                const Icon = ICONS[item.id];
                                return (
                                    <li key={item.id} className={active ? "shrink-0" : "min-w-0 flex-1"}>
                                        <Link href={item.href} aria-current={active ? "page" : undefined} aria-label={item.name} className={cn("flex h-12 items-center justify-center gap-2 rounded-full transition-colors", active ? "bg-selected px-4 font-extrabold" : "text-muted")}>
                                            <Icon className={cn("h-[22px] w-[22px] shrink-0", active && "text-eyebrow")} strokeWidth={active ? 2.2 : 1.9} aria-hidden />
                                            {active && <span className="text-sm" aria-hidden>{item.name}</span>}
                                        </Link>
                                    </li>
                                );
                            })}
                        </ul>
                    </nav>
                )}
                <HomeScreenCard aboveTabBar={!focused} />
                <GuestClaimModal />
            </div>
        </ShellProvider>
    );
}
