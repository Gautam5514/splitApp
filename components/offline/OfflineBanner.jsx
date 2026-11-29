import { useDesign } from "@/components/ui/Design";
import { Text } from "@/components/ui/Typography";
import { SCREEN_GUTTER } from "@/constants/layout";
import { useIsOffline } from "@/hooks/useOffline";
import { CloudOff } from "lucide-react-native";
import { StyleSheet, View } from "react-native";

/** One quiet line of text while there is no internet. */
export default function OfflineBanner({ message = "Offline · showing saved data", style }) {
    const offline = useIsOffline();
    const { colors } = useDesign();
    if (!offline) return null;
    return (
        <View style={[styles.line, style]} accessibilityRole="alert">
            <CloudOff size={14} color={colors.textSecondary} />
            <Text style={[styles.text, { color: colors.textSecondary }]}>{message}</Text>
        </View>
    );
}

const styles = StyleSheet.create({
    line: { flexDirection: "row", alignItems: "center", gap: 7, paddingHorizontal: SCREEN_GUTTER, marginBottom: 12 },
    text: { flex: 1, fontSize: 12.5, fontWeight: "500" },
});
