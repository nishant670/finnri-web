/**
 * How a transaction is named on the web, matching the app (redesign P42):
 * the title the person gave it leads, and the merchant comes second only when
 * it says something the title doesn't. The app's `mapEntryToTransaction`
 * uses the same order: title, then merchant, then category.
 */
type Named = { title?: string | null; merchant?: string | null; category?: string | null };

export function transactionName(transaction: Named): string {
    return transaction.title?.trim() || transaction.merchant?.trim() || transaction.category?.trim() || "Untitled";
}

/** The merchant, when it adds to the title; otherwise null. */
export function transactionMerchantLine(transaction: Named): string | null {
    const title = transaction.title?.trim();
    const merchant = transaction.merchant?.trim();
    if (!title || !merchant) return null;
    return merchant.toLowerCase() === title.toLowerCase() ? null : merchant;
}

/**
 * Net cash flow only means something once some income is logged (redesign
 * P41): with no income it is just the spend with a minus sign, which reads
 * as a loss. Returns null when there is nothing to show.
 */
export function netCashflow(totalIncome: number, net: number): { negative: boolean; amount: number } | null {
    if (!(totalIncome > 0)) return null;
    return { negative: net < 0, amount: Math.abs(net) };
}
