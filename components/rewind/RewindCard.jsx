import { Text } from "@/components/ui/Typography";
import { SCREEN_GUTTER } from "@/constants/layout";
import { useAuth } from "@/context/AuthContext";
import { fetchYearReview } from "@/lib/rewind";
import { router } from "expo-router";
import { Play } from "lucide-react-native";
import { useEffect, useState } from "react";
import { Image, StyleSheet, TouchableOpacity, View } from "react-native";
import Svg, { Path } from "react-native-svg";

const RIBBONS = ["#16d3ee", "#2b6bff", "#8a3dff", "#ff3d8b", "#ffb31f"];

/** "Your 2026 Rewind" on Home. The server decides when it shows and for whom. */
export default function RewindCard() {
    const { token, loading } = useAuth();
    const [year, setYear] = useState(null);

    useEffect(() => {
        if (loading || !token) return undefined;
        let live = true;
        fetchYearReview()
            .then((r) => live && setYear(r?.open && r.eligible ? r.year : null))
            .catch(() => {}); // an extra: Home works the same without it
        return () => { live = false; };
    }, [loading, token]);

    if (!year) return null;
    return (
        <TouchableOpacity activeOpacity={0.9} onPress={() => router.push("/rewind")} accessibilityRole="button" accessibilityLabel={`Play your ${year} Rewind`} style={styles.wrap}>
            <View style={styles.card}>
                <Svg viewBox="0 0 400 160" preserveAspectRatio="xMaxYMid slice" style={StyleSheet.absoluteFill}>
                    {RIBBONS.map((fill, k) => (
                        <Path key={fill} fill={fill} d={`M${214 + k * 18} 0C${250 + k * 18} 50 ${176 + k * 18} 108 ${206 + k * 18} 160H400V0Z`} />
                    ))}
                </Svg>
                <View style={styles.words}>
                    <Text style={styles.title}>Your {year}{"\n"}Rewind</Text>
                    <View style={styles.play}>
                        <Play size={13} color="#0E0D14" fill="#0E0D14" />
                        <Text style={styles.playText}>Play it</Text>
                    </View>
                </View>
                <Image source={require("@/assets/images/rewind-coin.webp")} style={styles.coin} />
            </View>
        </TouchableOpacity>
    );
}

const styles = StyleSheet.create({
    wrap: { marginHorizontal: SCREEN_GUTTER, marginBottom: 20 },
    card: { borderRadius: 24, minHeight: 142, backgroundColor: "#0E0D14", padding: 20, flexDirection: "row", alignItems: "center", justifyContent: "space-between", overflow: "hidden" },
    words: { flexShrink: 1, alignItems: "flex-start", gap: 14 },
    title: { color: "#FFFFFF", fontSize: 26, lineHeight: 29, fontWeight: "800", textTransform: "uppercase" },
    play: { flexDirection: "row", alignItems: "center", gap: 7, height: 38, paddingHorizontal: 16, borderRadius: 19, backgroundColor: "#FFFFFF" },
    playText: { color: "#0E0D14", fontSize: 14, fontWeight: "800" },
    coin: { width: 92, height: 92, transform: [{ rotate: "-10deg" }] },
});
