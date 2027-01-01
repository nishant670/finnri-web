// Where things live in the signed-in app.
//
// A phone has five places along its bottom bar: Insights, Money, Home, Splits,
// Profile. A desktop keeps a sidebar and gives Transactions its own row, since
// there is room for it. The pages that have not been rebuilt yet sit inside
// these places unchanged; a place with more than one page shows them as tabs
// across its top, so nothing that was in the old menu is lost.
//
// Kept free of `next/*` and React imports so `npm test` can exercise it.

export type PlaceID = "insights" | "money" | "home" | "splits" | "profile";

export interface ShellPage { name: string; href: string }
export interface ShellPlace { id: PlaceID; name: string; href: string; pages: ShellPage[] }

/** The five places, in the order the phone's bottom bar shows them. */
export const PLACES: ShellPlace[] = [
    { id: "insights", name: "Insights", href: "/dashboard/reports", pages: [{ name: "Insights", href: "/dashboard/reports" }] },
    { id: "money", name: "Money", href: "/dashboard/accounts", pages: [{ name: "Accounts", href: "/dashboard/accounts" }, { name: "Budgets & bills", href: "/dashboard/tools" }] },
    { id: "home", name: "Home", href: "/dashboard", pages: [{ name: "Overview", href: "/dashboard" }, { name: "Transactions", href: "/dashboard/transactions" }] },
    { id: "splits", name: "Splits", href: "/dashboard/splits", pages: [{ name: "Splits", href: "/dashboard/splits" }] },
    { id: "profile", name: "Profile", href: "/dashboard/settings", pages: [{ name: "Settings", href: "/dashboard/settings" }, { name: "Plan & billing", href: "/dashboard/billing" }] },
];

/** The desktop sidebar's rows. The person's row at its foot opens Profile. */
export const SIDEBAR: Array<ShellPage & { id: PlaceID | "transactions" }> = [
    { id: "home", name: "Home", href: "/dashboard" },
    { id: "transactions", name: "Transactions", href: "/dashboard/transactions" },
    { id: "insights", name: "Insights", href: "/dashboard/reports" },
    { id: "money", name: "Money", href: "/dashboard/accounts" },
    { id: "splits", name: "Splits", href: "/dashboard/splits" },
];

/** Whether `pathname` is this page or something under it. Home matches itself only. */
export function isPage(href: string, pathname: string) {
    const path = pathname.replace(/\/+$/, "") || "/";
    if (href === "/dashboard") return path === href;
    return path === href || path.startsWith(`${href}/`);
}

/** The place a page belongs to. An address nobody has filed lands on Home. */
export function placeFor(pathname: string): ShellPlace {
    return PLACES.find((place) => place.pages.some((page) => isPage(page.href, pathname))) ?? PLACES.find((place) => place.id === "home")!;
}

/** The sidebar row to light up. Profile's pages light none: the person's row is theirs. */
export function sidebarRowFor(pathname: string): PlaceID | "transactions" | null {
    if (isPage("/dashboard/transactions", pathname)) return "transactions";
    const place = placeFor(pathname).id;
    return place === "profile" ? null : place;
}

/**
 * The tabs across the top of a place, or none when it has one page.
 * On a desktop Home shows none: Transactions is a sidebar row there.
 */
export function sectionTabs(pathname: string, wide: boolean): ShellPage[] {
    const place = placeFor(pathname);
    if (place.pages.length < 2) return [];
    if (wide && place.id === "home") return [];
    return place.pages;
}
