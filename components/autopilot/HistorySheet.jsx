/**
 * Earlier Autopilot requests (the server keeps 30 days): plans still waiting for
 * you first, then the rest. Tapping one puts it back on screen.
 */
import BottomSheet from "@/components/ui/BottomSheet";
import { useDesign } from "@/components/ui/Design";
import { Text } from "@/components/ui/Typography";
import { R } from "@/constants/design";
import { ago, OPEN_STATES, STATUS_LABEL } from "@/lib/autopilot";
import { ScrollView, StyleSheet, TouchableOpacity, View } from "react-native";

export default function HistorySheet({ visible, runs, state, groups, onPick, onClose }) {
    const { colors, t } = useDesign();
    const s = getStyles(colors, t);
    const waiting = runs.filter((r) => OPEN_STATES.includes(r.status));
    const recent = runs.filter((r) => !OPEN_STATES.includes(r.status)).slice(0, 15);
    const groupName = (id) => groups.find((g) => g._id === String(id))?.name;
    const dot = (status) => (OPEN_STATES.includes(status) ? colors.warning : status === "completed" ? colors.success : ["failed", "partial_success"].includes(status) ? colors.error : colors.textSecondary);
    const row = (run) => (
        <TouchableOpacity key={run._id} onPress={() => { onClose(); onPick(run._id); }} style={s.row} activeOpacity={0.7} accessibilityRole="button" accessibilityLabel={run.message}>
            <View style={[s.dot, { backgroundColor: dot(run.status) }]} />
            <View style={{ flex: 1 }}>
                <Text style={s.message} numberOfLines={1}>{run.message}</Text>
                <Text style={s.meta} numberOfLines={1}>{[STATUS_LABEL[run.status] || run.status, groupName(run.groupId), ago(run.createdAt)].filter(Boolean).join(" · ")}</Text>
            </View>
        </TouchableOpacity>
    );
    return (
        <BottomSheet visible={visible} onClose={onClose} backgroundColor={colors.background}>
            <ScrollView contentContainerStyle={s.body}>
                <Text style={s.heading}>Your requests</Text>
                {waiting.length > 0 && <Text style={[s.label, { color: colors.warning }]}>Waiting for you</Text>}
                {waiting.map(row)}
                {recent.length > 0 && <Text style={s.label}>Recent</Text>}
                {recent.map(row)}
                {!runs.length && <Text style={s.empty}>{state === "error" ? "Couldn't load your earlier requests." : state === "loading" ? "Loading…" : "Nothing yet. Requests from the last 30 days show up here, so you can reopen any of them."}</Text>}
            </ScrollView>
        </BottomSheet>
    );
}

const getStyles = (colors, t) => StyleSheet.create({
    body: { paddingHorizontal: 12, paddingBottom: 24 },
    heading: { fontSize: 18, fontWeight: "700", color: colors.text, marginHorizontal: 8, marginBottom: 4 },
    label: { fontSize: 11.5, fontWeight: "700", letterSpacing: 0.6, textTransform: "uppercase", color: colors.textSecondary, marginHorizontal: 8, marginTop: 14, marginBottom: 4 },
    row: { flexDirection: "row", alignItems: "flex-start", gap: 10, paddingHorizontal: 10, paddingVertical: 10, borderRadius: R.tile },
    dot: { width: 8, height: 8, borderRadius: 4, marginTop: 6 },
    message: { fontSize: 14.5, fontWeight: "500", color: colors.text },
    meta: { fontSize: 12, color: colors.textSecondary, marginTop: 2 },
    empty: { fontSize: 13, lineHeight: 19, color: colors.textSecondary, marginHorizontal: 8, marginTop: 10 },
});
