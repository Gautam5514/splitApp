import { Text } from "@/components/ui/Typography";
import { groupLine, groupMoney } from "@/widgets/GroupWidgets";
import { groupIconSvg, plusSvg } from "@/widgets/groupIconSvg";
import { LinearGradient } from "expo-linear-gradient";
import { StyleSheet, View } from "react-native";
import { SvgXml } from "react-native-svg";

const PURPLE = ["#7C3AED", "#EC4899"];
const DIAGONAL = { start: { x: 0, y: 0 }, end: { x: 1, y: 1 } };
const toneColor = { in: "#10B981", out: "#F43F5E" };

export const GroupTile = ({ icon, size = 34, light }) => {
    const style = { width: size, height: size, borderRadius: size * 0.32, alignItems: "center", justifyContent: "center" };
    const mark = <SvgXml xml={groupIconSvg(icon)} width={size * 0.52} height={size * 0.52} />;
    return light
        ? <View style={[style, { backgroundColor: "rgba(255,255,255,0.2)" }]}>{mark}</View>
        : <LinearGradient colors={PURPLE} {...DIAGONAL} style={style}>{mark}</LinearGradient>;
};

const Plus = ({ size = 44, light }) => {
    const style = { width: size, height: size, borderRadius: size / 2, alignItems: "center", justifyContent: "center" };
    const mark = <SvgXml xml={plusSvg(light ? "#6D28D9" : "#FFFFFF")} width={size * 0.46} height={size * 0.46} />;
    return light
        ? <View style={[style, { backgroundColor: "#FFFFFF" }]}>{mark}</View>
        : <LinearGradient colors={PURPLE} {...DIAGONAL} style={style}>{mark}</LinearGradient>;
};

/* What each group widget looks like on the home screen (see widgets/GroupWidgets.jsx). */
export default function GroupWidgetPreview({ style, groups, isDark }) {
    const c = isDark ? { bg: "#0B0F1A", text: "#F8FAFC", muted: "#94A3B8", line: "#263044" } : { bg: "#FFFFFF", text: "#0F172A", muted: "#64748B", line: "#E2E8F0" };
    const plain = [s.card, { backgroundColor: c.bg, borderColor: c.line, borderWidth: 1 }];

    if (style === "groups") {
        return (
            <View style={[plain, { gap: 10 }]}>
                {groups.slice(0, 2).map((g) => {
                    const line = groupLine(g);
                    return (
                        <View key={g.id} style={s.row}>
                            <GroupTile icon={g.icon} size={32} />
                            <View style={s.grow}>
                                <Text numberOfLines={1} style={[s.rowName, { color: c.text }]}>{g.name}</Text>
                                <Text numberOfLines={1} style={[s.rowLine, { color: toneColor[line.tone] || c.muted }]}>{line.tone === "even" ? line.label : `${line.label} ${line.value}`}</Text>
                            </View>
                            <Plus size={36} />
                        </View>
                    );
                })}
            </View>
        );
    }
    const bright = style === "trip";
    const g = groups[0], line = groupLine(g);
    const body = (
        <>
            <View style={s.row}>
                <GroupTile icon={g.icon} light={bright} />
                <Text numberOfLines={1} style={[s.name, { color: bright ? "#FFFFFF" : c.text }]}>{g.name}</Text>
            </View>
            <View style={s.foot}>
                <View>
                    <Text style={[s.label, { color: bright ? "#F5E9FF" : c.muted }]}>{line.label}</Text>
                    <Text style={[s.amount, { color: bright ? "#FFFFFF" : toneColor[line.tone] || c.muted }]}>{groupMoney(g.balance, g.currency)}</Text>
                </View>
                <Plus light={bright} />
            </View>
        </>
    );
    return bright ? <LinearGradient colors={["#6D28D9", "#EC4899"]} {...DIAGONAL} style={s.card}>{body}</LinearGradient> : <View style={plain}>{body}</View>;
}

const s = StyleSheet.create({
    card: { borderRadius: 20, padding: 14, minHeight: 112, justifyContent: "space-between" },
    row: { flexDirection: "row", alignItems: "center", gap: 10 },
    grow: { flex: 1 },
    rowName: { fontSize: 14, fontWeight: "700" },
    rowLine: { fontSize: 12 },
    name: { flex: 1, fontSize: 16, fontWeight: "800" },
    foot: { flexDirection: "row", alignItems: "flex-end", justifyContent: "space-between", marginTop: 10 },
    label: { fontSize: 12, fontWeight: "700" },
    amount: { fontSize: 25, lineHeight: 30, fontWeight: "800" },
});
