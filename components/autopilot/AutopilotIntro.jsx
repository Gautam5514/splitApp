/**
 * The Autopilot opening: the screen is blurred with the orb glowing in the
 * middle, then it clears and Autopilot comes into focus. No words. It plays the
 * first time a user opens Autopilot in a day (see lib/autopilotIntro) and is
 * skipped entirely on every other open, and when Reduce Motion is on.
 * Tapping it skips it.
 */
import Autopilot3DIcon from "@/components/icons/Autopilot3DIcon";
import { claimIntro } from "@/lib/autopilotIntro";
import { auth } from "@/lib/firebaseClient";
import { BlurView } from "expo-blur";
import { useCallback, useEffect, useRef, useState } from "react";
import { AccessibilityInfo, Animated, Easing, Platform, Pressable, StyleSheet, View } from "react-native";

const IN_MS = 280;
const HOLD_MS = 1500; // long enough to register, short enough not to wait on
const OUT_MS = 480;

export default function AutopilotIntro() {
    const [show, setShow] = useState(false);
    const fade = useRef(new Animated.Value(0)).current; // the whole overlay
    const zoom = useRef(new Animated.Value(0)).current; // 0 = resting, 1 = rushed forward and gone
    const pulse = useRef(new Animated.Value(0)).current; // orb breathing + ripple
    const leaving = useRef(false);

    // Decide once, on open: only the first open in 24 hours gets it.
    useEffect(() => {
        let live = true;
        (async () => {
            const still = await AccessibilityInfo.isReduceMotionEnabled().catch(() => false);
            if (still || !live) return;
            if ((await claimIntro(auth.currentUser?.uid)) && live) setShow(true);
        })();
        return () => { live = false; };
    }, []);

    const leave = useCallback(() => {
        if (leaving.current) return;
        leaving.current = true;
        Animated.parallel([
            Animated.timing(fade, { toValue: 0, duration: OUT_MS, easing: Easing.in(Easing.cubic), useNativeDriver: true }),
            Animated.timing(zoom, { toValue: 1, duration: OUT_MS, easing: Easing.in(Easing.cubic), useNativeDriver: true }),
        ]).start(() => setShow(false));
    }, [fade, zoom]);

    useEffect(() => {
        if (!show) return;
        Animated.timing(fade, { toValue: 1, duration: IN_MS, easing: Easing.out(Easing.cubic), useNativeDriver: true }).start();
        const loop = Animated.loop(Animated.timing(pulse, { toValue: 1, duration: 1500, easing: Easing.out(Easing.quad), useNativeDriver: true }));
        loop.start();
        const timer = setTimeout(leave, IN_MS + HOLD_MS);
        return () => { clearTimeout(timer); loop.stop(); fade.stopAnimation(); zoom.stopAnimation(); };
    }, [show, fade, pulse, zoom, leave]);

    if (!show) return null;
    const orbScale = Animated.multiply(
        pulse.interpolate({ inputRange: [0, 0.5, 1], outputRange: [1, 1.07, 1] }),
        zoom.interpolate({ inputRange: [0, 1], outputRange: [1, 1.7] }),
    );
    const ring = (from, to) => ({
        opacity: pulse.interpolate({ inputRange: [0, 0.15, 1], outputRange: [0, 0.55, 0] }),
        transform: [{ scale: pulse.interpolate({ inputRange: [0, 1], outputRange: [from, to] }) }],
    });
    return (
        <Animated.View style={[StyleSheet.absoluteFill, styles.layer, { opacity: fade }]}>
            <Pressable style={StyleSheet.absoluteFill} onPress={leave} accessibilityRole="button" accessibilityLabel="Opening Autopilot. Tap to skip.">
                <BlurView
                    intensity={Platform.OS === "ios" ? 70 : 95}
                    tint="dark"
                    experimentalBlurMethod={Platform.OS === "android" ? "dimezisBlurView" : undefined}
                    style={StyleSheet.absoluteFill}
                />
                <View style={[StyleSheet.absoluteFill, styles.tint]} />
                <View style={styles.center} pointerEvents="none">
                    <Animated.View style={[styles.ring, ring(0.7, 2.6)]} />
                    <Animated.View style={[styles.ring, styles.ringSoft, ring(0.5, 1.9)]} />
                    <Animated.View style={[styles.orb, { transform: [{ scale: orbScale }] }]}>
                        <Autopilot3DIcon size={92} />
                    </Animated.View>
                </View>
            </Pressable>
        </Animated.View>
    );
}

const styles = StyleSheet.create({
    layer: { zIndex: 50, elevation: 50 },
    tint: { backgroundColor: "rgba(7, 10, 38, 0.55)" },
    center: { flex: 1, alignItems: "center", justifyContent: "center" },
    ring: { position: "absolute", width: 110, height: 110, borderRadius: 55, borderWidth: 1.5, borderColor: "rgba(140, 156, 255, 0.75)" },
    ringSoft: { borderColor: "rgba(103, 232, 249, 0.55)" },
    orb: {
        shadowColor: "#7C8CFF", shadowOpacity: 0.9, shadowRadius: 34, shadowOffset: { width: 0, height: 0 },
    },
});
