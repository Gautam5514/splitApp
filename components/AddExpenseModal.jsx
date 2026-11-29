import useKeyboard from "@/hooks/useKeyboard";
import { Alert } from "@/lib/alert";
import { useModalBackdropPadding } from "@/hooks/useSafeSpacing";
import { PillButton, PillInput, RoundButton, useDesign } from "@/components/ui/Design";
import { useIsOffline } from "@/hooks/useOffline";
import { api } from "@/lib/api";
import { outbox } from "@/lib/offline";
import { buildExpenseDraft } from "@/lib/offline/draft";
import { categoriesForGroup, categoryMeta } from "@/lib/groupPresets";
import * as ImagePicker from "expo-image-picker";
import { ImagePlus, Plus, Split, Trash2, Users, Wallet, X } from "lucide-react-native";
import { useEffect, useState } from "react";
import { Animated, Image as RNImage, Modal, ScrollView, StyleSheet, TouchableOpacity, View } from "react-native";
import { Text } from "@/components/ui/Typography";

const CURRENCY_SYMBOL = { INR: "₹", USD: "$", EUR: "€", GBP: "£", JPY: "¥" };

/**
 * Add expense - kept deliberately simple (same as web): what it was for, how
 * much, a category and an optional bill photo. You are always the payer, and
 * the split is the one chosen when the group was created.
 *
 * Every expense is saved on the phone first and then sent, so it works without
 * internet. `editing` is a not-yet-synced expense being corrected.
 */
export default function AddExpenseModal({ group: groupProp, onClose, onSuccess, initialDescription = "", initialCategory, editing }) {
    const { colors, t } = useDesign();
    const keyboard = useKeyboard();
    const backdropPadding = useModalBackdropPadding(20);
    const styles = getStyles(colors, t);
    const offline = useIsOffline();
    // Refreshed if the server says the members changed while the form was open.
    const [freshGroup, setFreshGroup] = useState(null);
    const group = freshGroup || groupProp;
    const original = editing?.payload;

    const categories = categoriesForGroup(group);
    const currency = group?.settings?.currency || "INR";
    const symbol = CURRENCY_SYMBOL[currency] || currency;
    const receiptRequired = !!group?.settings?.receiptRequired;
    const memberCount = group?.members?.length || 1;
    const splitType = group?.settings?.defaultSplit?.type || "equal";
    const splitText = splitType === "shares" ? "by shares" : splitType === "percent" ? "by percentage" : "equally";

    const startCategory = original?.category || initialCategory;
    const [description, setDescription] = useState(original?.description ?? initialDescription);
    const [amount, setAmount] = useState(original ? String(original.amount) : "");
    const [category, setCategory] = useState(
        startCategory && categories.includes(startCategory) ? startCategory : categories[0] || "general"
    );
    const [imageUri, setImageUri] = useState(null);
    const [imageBase64, setImageBase64] = useState(null);
    const [notes, setNotes] = useState(original?.notes || "");
    const [showNotes, setShowNotes] = useState(!!original?.notes);
    const [loading, setLoading] = useState(false);
    const [errors, setErrors] = useState({});
    // Saving before the stored bill photo is back would silently drop it.
    const [restoring, setRestoring] = useState(!!editing?.hasReceipt);

    useEffect(() => {
        if (!editing?.hasReceipt) return undefined;
        let alive = true;
        outbox.receipt(editing.clientId)
            .then((saved) => {
                if (!alive || !saved) return;
                setImageBase64(saved);
                setImageUri(saved);
            })
            .catch(() => {})
            .finally(() => { if (alive) setRestoring(false); });
        return () => { alive = false; };
    }, [editing?.clientId]); // eslint-disable-line react-hooks/exhaustive-deps

    const pickImage = async () => {
        const result = await ImagePicker.launchImageLibraryAsync({
            mediaTypes: ImagePicker.MediaTypeOptions.Images,
            allowsEditing: true,
            quality: 0.5,
            base64: true,
        });
        if (!result.canceled && result.assets[0]) {
            const asset = result.assets[0];
            setImageUri(asset.uri);
            setImageBase64(`data:${asset.mimeType || "image/jpeg"};base64,${asset.base64}`);
            setErrors((e) => ({ ...e, fileUrl: "" }));
        }
    };

    const validate = () => {
        const e = {};
        const amt = parseFloat(amount);
        if (!description.trim()) e.description = "What was it for?";
        if (!amount) e.amount = "Enter the amount.";
        else if (!(amt > 0)) e.amount = "Amount must be more than 0.";
        else if (amt > 9999999) e.amount = "That amount is too large.";
        if (receiptRequired && !imageBase64) e.fileUrl = "This group needs a bill photo.";
        setErrors(e);
        return Object.keys(e).length === 0;
    };

    const showProblem = (problem) => {
        // Errors with a field on this form appear under it; the rest in a popup.
        if (["description", "amount", "fileUrl"].includes(problem?.field)) setErrors((p) => ({ ...p, [problem.field]: problem.message }));
        else if (problem?.code === "RECEIPT_REQUIRED") setErrors((p) => ({ ...p, fileUrl: problem.message }));
        else Alert.alert("Couldn't add expense", problem?.message || "Something went wrong. Please try again.");
    };

    // Shown after the form has closed.
    const tell = (title, message) => setTimeout(() => Alert.alert(title, message), 350);

    const handleSubmit = async () => {
        if (!validate()) return;
        try {
            setLoading(true);
            // No payer in the request: the server records me as the payer. The
            // members and split are frozen here, as shown on this form.
            const draft = buildExpenseDraft({
                group, description, amount: parseFloat(amount), category, notes,
                receipt: imageBase64, spentAt: original?.spentAt,
            });
            const result = editing ? await outbox.replace(editing.clientId, draft) : await outbox.add(draft);

            if (result.status === "held" && !editing) {
                // Refused while the user is still here: stay on the form.
                await outbox.remove(draft.clientId);
                const problem = result.item?.error;
                if (problem?.code === "MEMBER_LEFT") {
                    api.get(`/groups/${group._id}`).then((res) => setFreshGroup(res.data)).catch(() => {});
                    Alert.alert("Members changed", "Someone left this group. Check the number of people and add it again.");
                } else {
                    showProblem(problem);
                }
                return;
            }
            onSuccess();
            onClose();
            if (result.status === "waiting") {
                tell("Saved on this phone", result.reason === "offline"
                    ? "It will sync automatically when you're back online."
                    : "The server didn't answer. The app will keep trying.");
            } else if (result.status === "held") {
                tell("Needs attention", result.item?.error?.message || "The server didn't accept this expense.");
            }
        } catch (err) {
            // Nothing was saved (or an edit came too late).
            Alert.alert("Couldn't save expense", err?.code ? err.message : "Couldn't save it on this phone. Please try again.");
        } finally {
            setLoading(false);
        }
    };

    return (
        <Modal visible transparent animationType="fade" onRequestClose={onClose}>
            <Animated.View style={[styles.overlay, backdropPadding, { paddingBottom: Animated.add(keyboard.anim, backdropPadding.paddingBottom) }]}>
                <View style={styles.card}>
                    <View style={styles.header}>
                        <View style={{ flex: 1 }}>
                            <Text style={styles.title}>{editing ? "Edit expense" : "Add expense"}</Text>
                            <Text style={styles.subtitle} numberOfLines={1}>{group?.name}</Text>
                        </View>
                        <RoundButton flat onPress={onClose} label="Close" size={38}><X size={17} color={colors.text} /></RoundButton>
                    </View>

                    {/* How this bill will be recorded, as three quick facts */}
                    <View style={styles.facts}>
                        {[
                            { Icon: Wallet, text: "Paid by you" },
                            { Icon: Split, text: `Split ${splitText}` },
                            { Icon: Users, text: `${memberCount} ${memberCount === 1 ? "person" : "people"}` },
                        ].map(({ Icon, text }) => (
                            <View key={text} style={styles.fact}>
                                <Icon size={12} color={colors.textSecondary} />
                                <Text style={styles.factText}>{text}</Text>
                            </View>
                        ))}
                    </View>

                    {offline ? (
                        <Text style={styles.offlineNote}>Offline · will sync later</Text>
                    ) : null}

                    <ScrollView style={styles.form} contentContainerStyle={{ gap: 16, paddingBottom: 6 }} keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
                        <View>
                            <Text style={styles.label}>Description</Text>
                            <PillInput placeholder="e.g. Dinner, Cab ride" value={description} maxLength={200} autoFocus
                                onChangeText={(v) => { setDescription(v); setErrors((e) => ({ ...e, description: "" })); }} />
                            {errors.description ? <Text style={styles.error}>{errors.description}</Text> : null}
                        </View>

                        <View>
                            <Text style={styles.label}>Amount</Text>
                            <PillInput placeholder="0" keyboardType="decimal-pad" value={amount}
                                icon={<Text style={styles.symbol}>{symbol}</Text>}
                                inputStyle={{ fontWeight: "700" }}
                                onChangeText={(v) => { setAmount(v.replace(/[^0-9.]/g, "")); setErrors((e) => ({ ...e, amount: "" })); }} />
                            {errors.amount ? <Text style={styles.error}>{errors.amount}</Text> : null}
                        </View>

                        <View>
                            <Text style={styles.label}>Category</Text>
                            <View style={styles.chips}>
                                {categories.map((c) => {
                                    const { label, Icon } = categoryMeta(c);
                                    const on = category === c;
                                    return (
                                        <TouchableOpacity key={c} onPress={() => setCategory(c)} activeOpacity={0.8}
                                            style={[styles.chip, on && { backgroundColor: t.ink, borderColor: t.ink }]} accessibilityState={{ selected: on }}>
                                            <Icon size={13} color={on ? t.onInk : colors.textSecondary} />
                                            <Text style={[styles.chipText, on && { color: t.onInk }]}>{label}</Text>
                                        </TouchableOpacity>
                                    );
                                })}
                            </View>
                        </View>

                        <View>
                            <Text style={styles.label}>Bill / receipt {receiptRequired ? "(required)" : "(optional)"}</Text>
                            {imageUri ? (
                                <View style={styles.fileRow}>
                                    <RNImage source={{ uri: imageUri }} style={styles.thumb} />
                                    <Text style={styles.fileText} numberOfLines={1}>Bill photo added</Text>
                                    <TouchableOpacity onPress={() => { setImageUri(null); setImageBase64(null); }} hitSlop={8} accessibilityLabel="Remove bill photo">
                                        <Trash2 size={16} color={colors.textSecondary} />
                                    </TouchableOpacity>
                                </View>
                            ) : (
                                <TouchableOpacity onPress={pickImage} activeOpacity={0.8}
                                    style={[styles.dropzone, errors.fileUrl && { borderColor: colors.error }]}>
                                    <ImagePlus size={17} color={errors.fileUrl ? colors.error : colors.textSecondary} />
                                    <Text style={[styles.dropText, errors.fileUrl && { color: colors.error }]}>Add bill photo</Text>
                                </TouchableOpacity>
                            )}
                            {errors.fileUrl ? <Text style={styles.error}>{errors.fileUrl}</Text> : null}
                        </View>

                        {showNotes ? (
                            <View>
                                <Text style={styles.label}>Note</Text>
                                <PillInput multiline placeholder="Anything to remember - e.g. invoice no." value={notes} onChangeText={setNotes} maxLength={500} autoFocus />
                            </View>
                        ) : (
                            <TouchableOpacity onPress={() => setShowNotes(true)} style={styles.noteBtn} activeOpacity={0.8}>
                                <Plus size={14} color={colors.textSecondary} />
                                <Text style={styles.noteText}>Add note</Text>
                            </TouchableOpacity>
                        )}
                    </ScrollView>

                    <View style={styles.footer}>
                        <PillButton variant="secondary" label="Cancel" onPress={onClose} style={{ flex: 1 }} />
                        <PillButton variant="primary" label={loading ? (imageBase64 ? "Uploading…" : "Saving…") : editing ? "Save" : "Add expense"}
                            onPress={handleSubmit} loading={loading} disabled={loading || restoring} style={{ flex: 1.4 }} />
                    </View>
                </View>
            </Animated.View>
        </Modal>
    );
}

const getStyles = (colors, t) => StyleSheet.create({
    overlay: { flex: 1, backgroundColor: "rgba(0,0,0,0.45)", justifyContent: "center", alignItems: "center", padding: 16 },
    card: {
        backgroundColor: colors.background, borderRadius: 28, width: "100%", maxWidth: 500, maxHeight: "92%",
        borderWidth: StyleSheet.hairlineWidth, borderColor: t.outline,
    },
    header: { flexDirection: "row", alignItems: "flex-start", gap: 12, paddingHorizontal: 20, paddingTop: 18, paddingBottom: 4 },
    title: { fontSize: 20, fontWeight: "700", letterSpacing: -0.3, color: colors.text },
    subtitle: { fontSize: 13.5, color: colors.textSecondary, marginTop: 2 },
    facts: { flexDirection: "row", flexWrap: "wrap", gap: 6, paddingHorizontal: 20, paddingTop: 10 },
    fact: {
        flexDirection: "row", alignItems: "center", gap: 5,
        paddingHorizontal: 10, paddingVertical: 6, borderRadius: 999, backgroundColor: t.fill,
    },
    factText: { fontSize: 12, fontWeight: "600", color: colors.textSecondary },
    form: { paddingHorizontal: 20, paddingTop: 14 },
    offlineNote: { fontSize: 12.5, color: colors.textSecondary, paddingHorizontal: 20, paddingTop: 10 },
    label: { fontSize: 12.5, fontWeight: "600", color: colors.textSecondary, marginBottom: 7 },
    error: { fontSize: 12, color: colors.error, marginTop: 5, marginLeft: 4 },
    symbol: { fontSize: 16, fontWeight: "700", color: colors.textSecondary },
    chips: { flexDirection: "row", flexWrap: "wrap", gap: 7 },
    chip: {
        flexDirection: "row", alignItems: "center", gap: 6, paddingHorizontal: 12, paddingVertical: 8, borderRadius: 999,
        backgroundColor: t.fill, borderWidth: StyleSheet.hairlineWidth, borderColor: "transparent",
    },
    chipText: { fontSize: 12.5, fontWeight: "600", color: colors.text },
    dropzone: {
        height: 52, borderRadius: 26, borderWidth: 1, borderStyle: "dashed", borderColor: t.outline,
        flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 8,
    },
    dropText: { fontSize: 14, fontWeight: "600", color: colors.textSecondary },
    fileRow: {
        height: 52, borderRadius: 26, paddingLeft: 6, paddingRight: 16, flexDirection: "row", alignItems: "center", gap: 10,
        backgroundColor: t.surface, borderWidth: StyleSheet.hairlineWidth, borderColor: t.outline,
    },
    thumb: { width: 40, height: 40, borderRadius: 20 },
    fileText: { flex: 1, fontSize: 13.5, color: colors.text },
    noteBtn: {
        alignSelf: "flex-start", flexDirection: "row", alignItems: "center", gap: 5, paddingHorizontal: 12, paddingVertical: 7,
        borderRadius: 999, backgroundColor: t.fill,
    },
    noteText: { fontSize: 12.5, fontWeight: "600", color: colors.textSecondary },
    footer: { flexDirection: "row", gap: 10, padding: 16, paddingTop: 12 },
});
