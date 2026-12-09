import type { Metadata } from "next";
import SettleClient from "./SettleClient";

// Link previews (WhatsApp, Telegram) read these tags. They stay generic on
// purpose: no names and no amount, so a preview never shows who owes what.
const GENERIC = "A friend shared a balance with you on Finnri";

export const metadata: Metadata = {
    title: "Settle up · Finnri",
    description: GENERIC,
    robots: { index: false, follow: false },
    // The token is the only key to this page; keep it out of Referer headers.
    referrer: "no-referrer",
    openGraph: { title: "Settle up · Finnri", description: GENERIC, siteName: "Finnri" },
    twitter: { card: "summary", title: "Settle up · Finnri", description: GENERIC },
};

export default async function SettlePageRoute({ params }: { params: Promise<{ token: string }> }) {
    const { token } = await params;
    return <SettleClient token={token} />;
}
