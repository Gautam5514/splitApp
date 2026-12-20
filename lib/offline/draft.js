// Turns the Add expense form into a frozen record of what the user saw: who is
// in the split, how it is split, the currency and the time. The server records
// exactly this, even if the group changes before the phone gets back online.

const idOf = (member) => String(member?._id || member?.id || member || "");

const random = () => Math.random().toString(36).slice(2, 8).padEnd(6, "0");

/** Unique per expense; the server refuses to record the same one twice. */
export const newClientId = (now = Date.now()) => `m-${now.toString(36)}-${random()}${random()}`;

/**
 * The group's own split for its current members. Mirrors the server's
 * defaultSplitFor (backend utils/defaultSplit.js) - keep the two in step.
 */
export function snapshotSplit(group) {
    const ids = (group?.members || []).map(idOf).filter(Boolean);
    const saved = group?.settings?.defaultSplit;
    const weights = new Map((saved?.weights || []).map((w) => [idOf(w.userId), Number(w.value) || 0]));

    if (saved?.type === "shares") {
        const sharesSplits = ids
            .map((userId) => ({ userId, shares: weights.has(userId) ? weights.get(userId) : 1 }))
            .filter((s) => s.shares > 0);
        if (sharesSplits.length) {
            return { splitType: "shares", participants: sharesSplits.map((s) => s.userId), sharesSplits };
        }
    }
    if (saved?.type === "percent" && ids.length && ids.every((id) => weights.has(id))) {
        const percentSplits = ids.map((userId) => ({ userId, percent: weights.get(userId) }));
        const total = percentSplits.reduce((sum, p) => sum + p.percent, 0);
        if (Math.abs(total - 100) < 0.01 && percentSplits.every((p) => p.percent >= 0)) {
            return { splitType: "percent", participants: ids, percentSplits };
        }
    }
    return { splitType: "equal", participants: ids };
}

/**
 * `fx` (optional) is a bill paid in another currency, sent as is:
 *   { quoteId, amount, currency, date, confirmStaleRate }  - a previewed rate
 *   { amount, currency, date, override }                   - a rate or amount
 *     charged the user typed (the only option offline: nothing to look up)
 * `amount` is then the group-currency total the user saw, for the list only;
 * the server works out the real one from `fx`.
 */
export function buildExpenseDraft({ group, description, amount, category, notes, receipt, spentAt, fx = null, now = Date.now() }) {
    const split = snapshotSplit(group);
    if (!group?._id || !split.participants.length) {
        throw Object.assign(new Error("Open this group once while online, then try again."), { code: "GROUP_NOT_READY" });
    }
    const clientId = newClientId(now);
    const currency = group.settings?.currency || "INR";
    return {
        clientId,
        groupId: String(group._id),
        groupName: group.name || "Group",
        currency,
        // Kept so a message can name someone who has since left the group.
        memberNames: Object.fromEntries((group.members || []).map((m) => [idOf(m), m?.name || m?.email || "Someone"])),
        createdAt: now,
        receipt: receipt || null,
        payload: {
            groupId: String(group._id),
            description: description.trim(),
            amount: Number(amount),
            category,
            notes: (notes || "").trim(),
            clientId,
            spentAt: spentAt || new Date(now).toISOString(),
            groupCurrency: currency,
            ...split,
            ...(fx && { fx: { ...fx } }),
        },
    };
}
