import RewindCoin from "@/components/rewind/RewindCoin";
import { Text } from "@/components/ui/Typography";
import { SCREEN_GUTTER } from "@/constants/layout";
import { useAuth } from "@/context/AuthContext";
import { fetchYearReview } from "@/lib/rewind";
import { LinearGradient } from "expo-linear-gradient";
import { router } from "expo-router";
import { useEffect, useState } from "react";
import { Pressable, StyleSheet, View } from "react-native";
import Animated, { useAnimatedStyle, useSharedValue, withTiming } from "react-native-reanimated";
import Svg, { Circle, Defs, Path, RadialGradient, Stop } from "react-native-svg";

const COIN = 122;
const count = (n, word) => `${Number(n || 0).toLocaleString("en-IN")} ${word}${n === 1 ? "" : "s"}`;

/** "Rewind 2026" on Home. The server decides when it shows and for whom. */
export default function RewindCard() {
    const { token, loading } = useAuth();
    const [review, setReview] = useState(null);
    const press = useSharedValue(0);

    useEffect(() => {
        if (loading || !token) return undefined;
        let live = true;
        fetchYearReview()
            .then((r) => live && setReview(r?.open && r.eligible ? r : null))
            .catch(() => {}); // an extra: Home works the same without it
        return () => { live = false; };
    }, [loading, token]);

    const cardStyle = useAnimatedStyle(() => ({ transform: [{ scale: 1 - 0.02 * press.value }] }));
    const playStyle = useAnimatedStyle(() => ({ transform: [{ scale: 1 - 0.08 * press.value }] }));

    if (!review) return null;
    const { year } = review;

    const to = (v) => () => { press.value = withTiming(v, { duration: v ? 100 : 180 }); };

    return (
        <Animated.View style={[styles.wrap, cardStyle]}>
            <Pressable onPress={() => router.push("/rewind")} onPressIn={to(1)} onPressOut={to(0)} accessibilityRole="button" accessibilityLabel={`Play your ${year} Rewind`} style={styles.card}>
                <LinearGradient colors={["#1B1B1F", "#0B0B0D"]} style={StyleSheet.absoluteFill} />
                <Svg width={260} height={260} style={styles.glow}>
                    <Defs>
                        <RadialGradient id="glow" cx="50%" cy="50%" r="50%"><Stop offset="0" stopColor="#16B9D2" stopOpacity="0.26" /><Stop offset="0.7" stopColor="#16B9D2" stopOpacity="0" /></RadialGradient>
                    </Defs>
                    <Circle cx="130" cy="130" r="130" fill="url(#glow)" />
                </Svg>
                <View style={styles.coin}><RewindCoin size={COIN} lit /></View>
                <View style={styles.words}>
                    <Text style={styles.title} numberOfLines={1} maxFontSizeMultiplier={1.2}>Rewind {year}</Text>
                    <Text style={styles.stats} numberOfLines={1} maxFontSizeMultiplier={1.2}>{count(review.bills, "bill")}, {review.tripCount ? count(review.tripCount, "trip") : count(review.groups, "group")}</Text>
                </View>
                <Animated.View style={playStyle}>
                    <Svg width={52} height={52} viewBox="0 0 52 52">
                        <Defs>
                            <RadialGradient id="dome" cx="50%" cy="20%" r="75%"><Stop offset="0" stopColor="#34343B" /><Stop offset="1" stopColor="#0C0C0E" /></RadialGradient>
                        </Defs>
                        <Circle cx="26" cy="26" r="25.5" fill="#0E0E10" stroke="#FFFFFF" strokeOpacity="0.1" />
                        <Circle cx="26" cy="26" r="20.5" fill="url(#dome)" stroke="#FFFFFF" strokeOpacity="0.12" />
                        <Path d="M28 6.2A19.8 19.8 0 0 1 45.8 24" fill="none" stroke="#35D5EC" strokeWidth="1.6" strokeLinecap="round" />
                        <Path d="M22 19.500L33 26L22 32.500Z" fill="#FFFFFF" stroke="#FFFFFF" strokeWidth="1.5" strokeLinejoin="round" />
                    </Svg>
                </Animated.View>
                <View pointerEvents="none" style={styles.edge} />
            </Pressable>
        </Animated.View>
    );
}

const styles = StyleSheet.create({
    wrap: { marginHorizontal: SCREEN_GUTTER, marginBottom: 20 },
    card: { height: 96, borderRadius: 22, backgroundColor: "#0B0B0D", overflow: "hidden", flexDirection: "row", alignItems: "center", paddingLeft: 114, paddingRight: 11 },
    glow: { position: "absolute", left: -70, top: -80 },
    coin: { position: "absolute", left: -24, top: (96 - COIN) / 2 },
    words: { flex: 1, gap: 3, paddingRight: 8 },
    title: { color: "#FFFFFF", fontSize: 21, lineHeight: 26, fontWeight: "700", letterSpacing: -0.5 },
    stats: { color: "#A6A6B0", fontSize: 13, lineHeight: 17, fontWeight: "500" },
    edge: { ...StyleSheet.absoluteFillObject, borderRadius: 22, borderWidth: 1, borderColor: "rgba(255,255,255,0.1)" },
});
