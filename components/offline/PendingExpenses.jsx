import { IconCircle, ListRow, SectionLabel, useDesign } from "@/components/ui/Design";
import { Text } from "@/components/ui/Typography";
import { useIsOffline, usePendingExpenses } from "@/hooks/useOffline";
import { Alert } from "@/lib/alert";
import { formatMoney } from "@/lib/groupPresets";
import { outbox } from "@/lib/offline";
import { CircleAlert, CloudUpload, EllipsisVertical, RefreshCw } from "lucide-react-native";
import { StyleSheet, TouchableOpacity, View } from "react-native";

const day = (iso) => {
    const date = new Date(iso);
    return Number.isNaN(date.getTime()) ? "" : date.toLocaleDateString(undefined, { day: "numeric", month: "short" });
};

export const pendingStatus = (item, { sending, offline }) => {
    if (item.status === "held") return item.error?.message || "Needs attention";
    if (sending) return "Syncing…";
    if (offline) return "Waiting for internet";
    return "Will sync shortly";
};

/**
 * Expenses saved on this phone that the server hasn't confirmed yet, shown as
 * plain rows like the expense list. Tapping one offers what can be done with it.
 *  - groupId:   only that group's (otherwise all, with the group name)
 *  - knownIds:  clientIds already in the server's list, so none shows twice
 *  - canEdit:   whether the group is available to edit this one
 */
export default function PendingExpenses({ groupId, knownIds, canEdit, onEdit }) {
    const { colors, t } = useDesign();
    const offline = useIsOffline();
    const { items, sendingId } = usePendingExpenses(groupId);
    const shown = items.filter((i) => !knownIds?.has(i.clientId));
    if (!shown.length) return null;

    const remove = (item) => {
        Alert.alert(
            "Delete this expense?",
            item.maybeSent
                ? "It may already have reached the server. Check the group once you're online."
                : "It hasn't synced yet, so it will be gone for good.",
            [
                { text: "Cancel", style: "cancel" },
                {
                    text: "Delete",
                    style: "destructive",
                    onPress: async () => {
                        const removed = await outbox.remove(item.clientId);
                        if (!removed) Alert.alert("Syncing now", "Please try again in a moment.");
                    },
                },
            ]
        );
    };

    const options = (item) => {
        const held = item.status === "held";
        // One the server may already have must not be changed.
        const editable = !item.maybeSent && (!canEdit || canEdit(item));
        Alert.alert(item.payload.description, held ? pendingStatus(item, {}) : undefined, [
            ...(held ? [{ text: "Try again", onPress: () => outbox.retry(item.clientId) }] : []),
            ...(editable ? [{ text: "Edit", onPress: () => onEdit(item) }] : []),
            { text: "Delete", style: "destructive", onPress: () => remove(item) },
            { text: "Cancel", style: "cancel" },
        ]);
    };

    const waiting = shown.some((i) => i.status === "waiting");

    return (
        <View style={styles.wrap}>
            <SectionLabel
                line
                right={waiting && !offline ? (
                    <TouchableOpacity onPress={() => outbox.sync()} accessibilityRole="button" accessibilityLabel="Sync now" style={styles.syncNow} hitSlop={8}>
                        <RefreshCw size={13} color={colors.primary} />
                        <Text style={[styles.syncText, { color: colors.primary }]}>Sync now</Text>
                    </TouchableOpacity>
                ) : null}
            >
                Not synced yet
            </SectionLabel>
            {shown.map((item) => {
                const held = item.status === "held";
                const sending = sendingId === item.clientId;
                const Icon = held ? CircleAlert : CloudUpload;
                const where = groupId ? day(item.payload.spentAt) : item.groupName;
                const status = pendingStatus(item, { sending, offline });
                const amount = formatMoney(item.payload.amount, item.currency);
                return (
                    <ListRow
                        key={item.clientId}
                        onPress={sending ? undefined : () => options(item)}
                        accessibilityLabel={`${item.payload.description}, ${amount}, ${status}`}
                        leading={
                            <IconCircle size={44} tint={t.fillStrong}>
                                <Icon size={18} color={held ? colors.error : colors.primary} />
                            </IconCircle>
                        }
                        title={item.payload.description}
                        subtitle={
                            <>
                                {where ? `${where} · ` : ""}
                                <Text style={held ? { color: colors.error } : null}>{status}</Text>
                            </>
                        }
                        trailing={
                            <View style={styles.right}>
                                <Text style={[styles.amount, { color: colors.text }]}>{amount}</Text>
                                {sending ? null : <EllipsisVertical size={16} color={colors.textSecondary} />}
                            </View>
                        }
                    />
                );
            })}
        </View>
    );
}

const styles = StyleSheet.create({
    wrap: { marginBottom: 20 },
    right: { flexDirection: "row", alignItems: "center", gap: 6 },
    amount: { fontSize: 16, fontWeight: "700", letterSpacing: -0.2 },
    syncNow: { flexDirection: "row", alignItems: "center", gap: 5 },
    syncText: { fontSize: 12.5, fontWeight: "700" },
});
