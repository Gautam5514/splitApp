import { useEffect } from "react";
import { StyleSheet, View } from "react-native";
import Animated, { Easing, useAnimatedStyle, useSharedValue, withDelay, withTiming } from "react-native-reanimated";
import Svg, { Circle, ClipPath, Defs, G, LinearGradient, Path, Stop } from "react-native-svg";

const S = "M63 2C84 34 58 40 50 50S16 66 37 98"; // the S that splits the logo

/** The logo as a dark metal coin. `lit` runs the light once around its rim. */
export default function RewindCoin({ size, lit = false }) {
    const turn = useSharedValue(lit ? -250 : 0);
    useEffect(() => {
        if (lit) turn.value = withDelay(350, withTiming(0, { duration: 1500, easing: Easing.out(Easing.cubic) }));
    }, [lit, turn]);
    const rim = useAnimatedStyle(() => ({ transform: [{ rotate: `${turn.value}deg` }] }));

    return (
        <View style={{ width: size, height: size }}>
            <Animated.View style={[StyleSheet.absoluteFill, rim]}>
                <Svg width={size} height={size} viewBox="0 0 100 100">
                    <Defs>
                        <LinearGradient id="rim" x1="0.8" y1="0" x2="0.3" y2="1">
                            <Stop offset="0" stopColor="#E8FCFF" />
                            <Stop offset="0.25" stopColor="#79929A" />
                            <Stop offset="0.55" stopColor="#151C1F" />
                            <Stop offset="0.8" stopColor="#4A5C63" />
                            <Stop offset="1" stopColor="#12181B" />
                        </LinearGradient>
                    </Defs>
                    <Circle cx="50" cy="50" r="50" fill="url(#rim)" />
                </Svg>
            </Animated.View>
            <Svg width={size} height={size} viewBox="-2.5 -2.5 105 105" style={StyleSheet.absoluteFill}>
                <Defs>
                    <ClipPath id="face"><Circle cx="50" cy="50" r="43" /></ClipPath>
                    <LinearGradient id="cyan" x1="0" y1="0" x2="0.5" y2="1"><Stop offset="0" stopColor="#35D5EC" /><Stop offset="1" stopColor="#07616F" /></LinearGradient>
                    <LinearGradient id="ink" x1="0.6" y1="0" x2="0.5" y2="1"><Stop offset="0" stopColor="#35353C" /><Stop offset="1" stopColor="#070708" /></LinearGradient>
                    <LinearGradient id="gloss" x1="1" y1="0" x2="0.2" y2="0.9"><Stop offset="0" stopColor="#FFFFFF" stopOpacity="0.42" /><Stop offset="0.42" stopColor="#FFFFFF" stopOpacity="0" /></LinearGradient>
                </Defs>
                <Circle cx="50" cy="50" r="50" fill="#0C0E10" />
                <Circle cx="50" cy="50" r="46.5" fill="none" stroke="#8EA6AD" strokeWidth="2.4" strokeDasharray="0.7 1.734" />
                <G clipPath="url(#face)">
                    <Path d="M0 0H100V100H0Z" fill="url(#ink)" />
                    <Path d={`${S}L-9 98V-9H63Z`} fill="url(#cyan)" />
                    <Path d={S} fill="none" stroke="#04161A" strokeOpacity="0.55" strokeWidth="11" />
                    <Path d={S} fill="none" stroke="#F3FBFC" strokeWidth="8" />
                    <Path d="M0 0H100V100H0Z" fill="url(#gloss)" />
                </G>
                <Circle cx="50" cy="50" r="43" fill="none" stroke="#DFF8FC" strokeOpacity="0.5" strokeWidth="0.7" />
            </Svg>
        </View>
    );
}
