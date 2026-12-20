import RewindShareSheet from "@/components/rewind/RewindShareSheet";
import { Loader } from "@/components/Loader";
import { Text } from "@/components/ui/Typography";
import { useAuth } from "@/context/AuthContext";
import { PLAYER_URL, fetchYearReview, isPlayerMessage, isPlayerUrl } from "@/lib/rewind";
import { router } from "expo-router";
import { StatusBar } from "expo-status-bar";
import { useCallback, useEffect, useRef, useState } from "react";
import { StyleSheet, TouchableOpacity, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { WebView } from "react-native-webview";

const close = () => (router.canGoBack?.() === false ? router.replace("/(tabs)/home") : router.back());

/** Full-screen year-end story. See lib/rewind.js for how the pieces fit together. */
export default function RewindScreen() {
    const insets = useSafeAreaInsets();
    const { token, loading } = useAuth();
    const web = useRef(null);
    const [review, setReview] = useState(null);
    const [pageReady, setPageReady] = useState(false);
    const [failed, setFailed] = useState(false);
    const [attempt, setAttempt] = useState(0);
    const [picture, setPicture] = useState(null);

    useEffect(() => {
        if (loading) return undefined;
        if (!token) { router.replace("/auth/login"); return undefined; }
        let live = true;
        fetchYearReview().then((r) => {
            if (!live) return;
            // Out of season (2 January to 9 December) an old link just goes Home.
            if (r.open) setReview(r); else router.replace("/(tabs)/home");
        }).catch(() => live && setFailed(true));
        return () => { live = false; };
    }, [loading, token, attempt]);

    const playing = pageReady && !!review?.eligible;
    const { top, bottom } = insets;
    useEffect(() => {
        if (!playing) return;
        web.current?.injectJavaScript(`rewindLoad(${JSON.stringify(review)},${JSON.stringify({ top, bottom })});true;`);
    }, [playing, review, top, bottom]);

    const onMessage = useCallback((event) => {
        if (!isPlayerMessage(event.nativeEvent.url)) return;
        let message;
        try { message = JSON.parse(event.nativeEvent.data); } catch { return; }
        if (message.type === "rewind:ready") setPageReady(true);
        else if (message.type === "rewind:close") close();
        else if (message.type === "rewind:share") setPicture(message);
    }, []);

    const retry = () => {
        setFailed(false);
        setPageReady(false);
        setAttempt((n) => n + 1);
    };

    const short = review && !review.eligible;
    return (
        <View style={styles.screen}>
            <StatusBar style="light" />
            {!short && !failed && (
                <WebView
                    key={attempt}
                    ref={web}
                    source={{ uri: PLAYER_URL }}
                    onMessage={onMessage}
                    onError={() => setFailed(true)}
                    onHttpError={(e) => isPlayerUrl(e.nativeEvent.url) && setFailed(true)}
                    onShouldStartLoadWithRequest={(request) => isPlayerUrl(request.url)}
                    onContentProcessDidTerminate={() => setFailed(true)}
                    onRenderProcessGone={() => setFailed(true)}
                    mediaPlaybackRequiresUserAction={false}
                    allowsInlineMediaPlayback
                    setSupportMultipleWindows={false}
                    bounces={false}
                    overScrollMode="never"
                    scrollEnabled={false}
                    textZoom={100}
                    style={[styles.web, !playing && styles.hidden]}
                />
            )}
            {!playing && (
                <View style={styles.state}>
                    {failed ? (
                        <State title="Your Rewind didn't load" body="Check your connection and try again." action="Try again" onAction={retry} />
                    ) : short ? (
                        <State title="Not enough bills yet" body={`Split at least ${review.minBills || 5} bills in a year and your Rewind will be here in December.`} />
                    ) : (
                        <>
                            <Loader size={40} />
                            <Text style={styles.body}>Rewinding your year...</Text>
                        </>
                    )}
                    <TouchableOpacity onPress={close} accessibilityRole="button" style={styles.back}><Text style={styles.backText}>Back</Text></TouchableOpacity>
                </View>
            )}
            {picture && <RewindShareSheet picture={picture} onClose={() => setPicture(null)} />}
        </View>
    );
}

function State({ title, body, action, onAction }) {
    return (
        <>
            <Text style={styles.title}>{title}</Text>
            <Text style={styles.body}>{body}</Text>
            {action && <TouchableOpacity onPress={onAction} accessibilityRole="button" style={styles.button}><Text style={styles.buttonText}>{action}</Text></TouchableOpacity>}
        </>
    );
}

const styles = StyleSheet.create({
    screen: { flex: 1, backgroundColor: "#17161F" },
    web: { flex: 1, backgroundColor: "#17161F" },
    hidden: { opacity: 0 },
    state: { ...StyleSheet.absoluteFillObject, alignItems: "center", justifyContent: "center", gap: 14, padding: 32 },
    title: { color: "#FFFFFF", fontSize: 24, fontWeight: "800", textAlign: "center" },
    body: { color: "#BDB8CC", fontSize: 15, lineHeight: 22, textAlign: "center" },
    button: { height: 50, paddingHorizontal: 28, borderRadius: 25, backgroundColor: "#FFFFFF", alignItems: "center", justifyContent: "center", marginTop: 6 },
    buttonText: { color: "#17161F", fontSize: 15, fontWeight: "800" },
    back: { minHeight: 44, paddingHorizontal: 20, justifyContent: "center" },
    backText: { color: "#FFFFFF", fontSize: 14, fontWeight: "700" },
});
