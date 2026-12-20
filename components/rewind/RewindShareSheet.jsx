import { Text } from "@/components/ui/Typography";
import { shareRewind } from "@/lib/rewind";
import * as Clipboard from "expo-clipboard";
import { LinearGradient } from "expo-linear-gradient";
import { Check, Instagram, Link2, MessageCircle, Share2, X } from "lucide-react-native";
import { useState } from "react";
import { Image, Modal, Pressable, StyleSheet, TouchableOpacity, View, useWindowDimensions } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";

const TARGETS = [
    { id: "whatsapp", label: "WhatsApp Status", hint: "Choose My status. The link goes in the caption.", Icon: MessageCircle, colors: ["#25D366", "#128C7E"] },
    { id: "instagram", label: "Instagram Story", hint: "Add the Link sticker and paste. The link is copied.", Icon: Instagram, colors: ["#F58529", "#DD2A7B", "#8134AF"] },
    { id: "more", label: "More apps", hint: "Send it to a chat or save it.", Icon: Share2, colors: ["#4338CA", "#7C3AED"] },
];

/** The story picture with where to send it. Sits over the paused Rewind. */
export default function RewindShareSheet({ picture, onClose }) {
    const insets = useSafeAreaInsets();
    const { height } = useWindowDimensions();
    const [busy, setBusy] = useState(null);
    const [copied, setCopied] = useState(false);
    const [problem, setProblem] = useState("");

    const send = async (to) => {
        if (busy) return;
        setBusy(to);
        setProblem("");
        try {
            await shareRewind(picture, to);
        } catch {
            setProblem("Sharing didn't open. Please try More apps.");
        } finally {
            setBusy(null);
        }
    };
    const copy = async () => {
        await Clipboard.setStringAsync(picture.link);
        setCopied(true);
    };

    const pictureHeight = Math.min(height * 0.4, 400);
    return (
        <Modal transparent animationType="slide" onRequestClose={onClose} statusBarTranslucent navigationBarTranslucent>
            <View style={styles.screen}>
                <Pressable style={StyleSheet.absoluteFill} onPress={onClose} accessibilityLabel="Close" />
                <View style={[styles.sheet, { paddingBottom: insets.bottom + 18 }]}>
                    <View style={styles.head}>
                        <Text style={styles.title}>Share your {picture.year}</Text>
                        <TouchableOpacity onPress={onClose} accessibilityRole="button" accessibilityLabel="Close" style={styles.close}><X size={20} color="#FFFFFF" /></TouchableOpacity>
                    </View>
                    <Image source={{ uri: picture.png }} accessibilityLabel={`Your ${picture.year} Rewind card: ${picture.title}`} style={[styles.picture, { height: pictureHeight, width: (pictureHeight * 9) / 16 }]} />
                    {TARGETS.map(({ id, label, hint, Icon, colors }) => (
                        <TouchableOpacity key={id} activeOpacity={0.8} disabled={!!busy} onPress={() => send(id)} accessibilityRole="button" accessibilityLabel={label} accessibilityHint={hint} style={[styles.row, busy && busy !== id && styles.dim]}>
                            <LinearGradient colors={colors} start={{ x: 0, y: 1 }} end={{ x: 1, y: 0 }} style={styles.icon}><Icon size={22} color="#FFFFFF" /></LinearGradient>
                            <View style={styles.rowText}>
                                <Text style={styles.label}>{label}</Text>
                                <Text style={styles.hint}>{hint}</Text>
                            </View>
                        </TouchableOpacity>
                    ))}
                    <TouchableOpacity onPress={copy} accessibilityRole="button" style={styles.copy}>
                        {copied ? <Check size={17} color="#FFFFFF" /> : <Link2 size={17} color="#FFFFFF" />}
                        <Text style={styles.copyText}>{copied ? "App link copied" : "Copy app link"}</Text>
                    </TouchableOpacity>
                    {problem ? <Text accessibilityRole="alert" style={styles.problem}>{problem}</Text> : null}
                </View>
            </View>
        </Modal>
    );
}

const styles = StyleSheet.create({
    screen: { flex: 1, justifyContent: "flex-end", backgroundColor: "rgba(0,0,0,0.6)" },
    sheet: { backgroundColor: "#17161F", borderTopLeftRadius: 28, borderTopRightRadius: 28, paddingHorizontal: 18, paddingTop: 14, gap: 10 },
    head: { flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
    title: { color: "#FFFFFF", fontSize: 20, fontWeight: "800" },
    close: { width: 44, height: 44, borderRadius: 22, alignItems: "center", justifyContent: "center", backgroundColor: "rgba(255,255,255,0.1)" },
    picture: { alignSelf: "center", borderRadius: 16, marginBottom: 6 },
    row: { flexDirection: "row", alignItems: "center", gap: 14, minHeight: 60, borderRadius: 18, paddingHorizontal: 12, paddingVertical: 8, backgroundColor: "rgba(255,255,255,0.07)" },
    dim: { opacity: 0.5 },
    icon: { width: 42, height: 42, borderRadius: 13, alignItems: "center", justifyContent: "center" },
    rowText: { flex: 1 },
    label: { color: "#FFFFFF", fontSize: 15.5, fontWeight: "700" },
    hint: { color: "#BDB8CC", fontSize: 12.5, marginTop: 1 },
    copy: { flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 8, minHeight: 46 },
    copyText: { color: "#FFFFFF", fontSize: 14, fontWeight: "700" },
    problem: { color: "#FDA4AF", fontSize: 13, textAlign: "center" },
});
