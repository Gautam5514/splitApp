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
import { ArrowLeftRight, CalendarDays, ChevronDown, CircleAlert, ImagePlus, Plus, Split, Trash2, Users, Wallet, X } from "lucide-react-native";
import { useEffect, useState } from "react";
import { Animated, Image as RNImage, Modal, Platform, ScrollView, StyleSheet, Switch, TouchableOpacity, View } from "react-native";
import DateTimePicker from "@react-native-community/datetimepicker";
import useFxQuote from "@/hooks/useFxQuote";
import { auth } from "@/lib/firebaseClient";
import {
    EXPENSE_CURRENCIES, NO_RATE_CODES, REQUOTE_CODES, addDays, amountProblem, cleanAmountInput, fmtYmd, formatFx,
    quoteNote, readLastCurrency, saveLastCurrency, startingCurrency, todayIn, tripTimeZoneOf,
} from "@/lib/fx";
import { Text } from "@/components/ui/Typography";

const CURRENCY_SYMBOL = { INR: "₹", USD: "$", EUR: "€", GBP: "£", JPY: "¥" };

const localYmd = (d) => new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10);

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
    // Settlement currency: every balance is in this.
    const currency = group?.settings?.currency || "INR";
    const tz = tripTimeZoneOf(group);
    const today = todayIn(tz);
    const userId = auth?.currentUser?.uid || null;
    const receiptRequired = !!group?.settings?.receiptRequired;
    const memberCount = group?.members?.length || 1;
    const splitType = group?.settings?.defaultSplit?.type || "equal";
    const splitText = splitType === "shares" ? "by shares" : splitType === "percent" ? "by percentage" : "equally";

    const startCategory = original?.category || initialCategory;
    const [description, setDescription] = useState(original?.description ?? initialDescription);
    const originalFx = original?.fx || null;
    const [amount, setAmount] = useState(originalFx ? String(originalFx.amount) : original ? String(original.amount) : "");
    // ── Paid in another currency ─────────────────────────────────────────
    const [expCurrency, setExpCurrency] = useState(originalFx?.currency || startingCurrency(group, null));
    const [currencyTouched, setCurrencyTouched] = useState(!!originalFx);
    const [showCurrencies, setShowCurrencies] = useState(false);
    const [date, setDate] = useState(originalFx?.date || today);
    const [showDatePicker, setShowDatePicker] = useState(false);
    // reference = published rate; manual_rate / actual_debit = typed by the user
    const [mode, setMode] = useState(originalFx?.override?.type || "reference");
    const [manualRate, setManualRate] = useState(originalFx?.override?.rate || "");
    const [charged, setCharged] = useState(originalFx?.override?.groupAmount || "");
    const [confirmStale, setConfirmStale] = useState(!!originalFx?.confirmStaleRate);
    const [requote, setRequote] = useState(0);
    const foreign = expCurrency !== currency;
    const symbol = CURRENCY_SYMBOL[expCurrency] || expCurrency;
    // Offline there is nothing to look up: the user gives a rate or the amount charged.
    const effectiveMode = foreign && offline && mode === "reference" ? "actual_debit" : mode;
    const fxQuote = useFxQuote({
        groupId: group?._id, enabled: foreign && !offline, amount, currency: expCurrency, date,
        mode: effectiveMode, manualRate, charged, refresh: requote,
    });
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

    // Start from the currency this person last used in this group (never GPS).
    useEffect(() => {
        if (originalFx || currencyTouched) return undefined;
        let alive = true;
        readLastCurrency(userId, group?._id).then((saved) => {
            if (alive && saved) setExpCurrency(startingCurrency(group, saved));
        });
        return () => { alive = false; };
    }, [group?._id]); // eslint-disable-line react-hooks/exhaustive-deps

    const pickCurrency = (c) => {
        setCurrencyTouched(true);
        setExpCurrency(c);
        setShowCurrencies(false);
        setAmount((a) => cleanAmountInput(a, c));
        setErrors((e) => ({ ...e, amount: "", fx: "" }));
    };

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
        if (foreign) {
            const problem = amountProblem(amount, expCurrency);
            if (problem) e.amount = problem;
            if (date > today) e.date = "The date can't be in the future.";
            if (effectiveMode === "manual_rate" && !(Number(manualRate) > 0)) e.fx = `Enter the rate: 1 ${expCurrency} = ? ${currency}.`;
            if (effectiveMode === "actual_debit") {
                const p = amountProblem(charged, currency);
                if (p) e.fx = `Enter the ${currency} amount that was charged.`;
            }
            if (!offline && !e.amount && !e.fx) {
                if (fxQuote.loading) e.fx = "Getting the rate…";
                else if (fxQuote.error) e.fx = fxQuote.error.message;
                else if (!fxQuote.quote) e.fx = "Couldn't preview the amount. Try again.";
                else if (fxQuote.quote.needsConfirmation && !confirmStale) e.fx = "Confirm the older rate, or enter one.";
            }
        } else if (!amount) e.amount = "Enter the amount.";
        else if (!(amt > 0)) e.amount = "Amount must be more than 0.";
        else if (amt > 9999999) e.amount = "That amount is too large.";
        if (receiptRequired && !imageBase64) e.fileUrl = "This group needs a bill photo.";
        setErrors(e);
        return Object.keys(e).length === 0;
    };

    // What the expense will be in the settlement currency, as shown on screen.
    const groupEstimate = () => {
        if (!foreign) return parseFloat(amount);
        if (fxQuote.quote) return Number(fxQuote.quote.groupAmount);
        if (effectiveMode === "actual_debit") return Number(charged);
        return Math.round(Number(amount) * Number(manualRate) * 100) / 100;
    };

    // The fx block sent with the expense: the previewed quote online, the
    // user's own rate / amount charged offline (nothing stale is ever posted).
    const fxBlock = () => {
        if (!foreign) return null;
        const base = { amount: String(amount).trim(), currency: expCurrency, date };
        if (!offline && fxQuote.quote) {
            return { ...base, quoteId: fxQuote.quote.quoteId, ...(fxQuote.quote.needsConfirmation && { confirmStaleRate: true }) };
        }
        return {
            ...base,
            override: effectiveMode === "manual_rate"
                ? { type: "manual_rate", rate: String(manualRate).trim() }
                : { type: "actual_debit", groupAmount: String(charged).trim() },
        };
    };

    const showProblem = (problem) => {
        // The rate preview went stale: fetch the new numbers and ask again.
        if (REQUOTE_CODES.includes(problem?.code)) {
            setRequote((n) => n + 1);
            setConfirmStale(false);
            setErrors((p) => ({ ...p, fx: problem.message || "The rate changed. Check the new amount and save again." }));
            return;
        }
        if (["rate", "groupAmount"].includes(problem?.field)) { setErrors((p) => ({ ...p, fx: problem.message })); return; }
        if (problem?.field === "date") { setErrors((p) => ({ ...p, date: problem.message })); return; }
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
                group, description, amount: groupEstimate(), category, notes,
                receipt: imageBase64, spentAt: original?.spentAt, fx: fxBlock(),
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
            void saveLastCurrency(userId, group?._id, expCurrency);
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
                            <View style={styles.labelRow}>
                                <Text style={[styles.label, { marginBottom: 0 }]}>Amount</Text>
                                <TouchableOpacity onPress={() => setShowCurrencies((v) => !v)} style={styles.currencyBtn}
                                    accessibilityRole="button" accessibilityLabel={`Paid in ${expCurrency}. Change currency`}>
                                    <Text style={styles.currencyBtnText}>Paid in {expCurrency}</Text>
                                    <ChevronDown size={13} color={colors.textSecondary} />
                                </TouchableOpacity>
                            </View>
                            {showCurrencies ? (
                                <View style={[styles.chips, { marginBottom: 10 }]}>
                                    {[currency, ...EXPENSE_CURRENCIES.filter((c) => c !== currency)].map((c) => {
                                        const on = expCurrency === c;
                                        return (
                                            <TouchableOpacity key={c} onPress={() => pickCurrency(c)} activeOpacity={0.8}
                                                style={[styles.chip, on && { backgroundColor: t.ink, borderColor: t.ink }]} accessibilityState={{ selected: on }}>
                                                <Text style={[styles.chipText, on && { color: t.onInk }]}>{c === currency ? `${c} (group)` : c}</Text>
                                            </TouchableOpacity>
                                        );
                                    })}
                                </View>
                            ) : null}
                            <PillInput placeholder="0" keyboardType={foreign && expCurrency && ["JPY", "KRW", "VND"].includes(expCurrency) ? "number-pad" : "decimal-pad"} value={amount}
                                icon={<Text style={styles.symbol}>{symbol}</Text>}
                                inputStyle={{ fontWeight: "700" }}
                                onChangeText={(v) => { setAmount(foreign ? cleanAmountInput(v, expCurrency) : v.replace(/[^0-9.]/g, "")); setErrors((e) => ({ ...e, amount: "", fx: "" })); }} />
                            {errors.amount ? <Text style={styles.error}>{errors.amount}</Text> : null}
                        </View>

                        {foreign ? (
                            <View style={styles.fxCard} testID="fx-card">
                                {/* When it was paid, in the trip's calendar */}
                                <View style={styles.fxRow}>
                                    <CalendarDays size={14} color={colors.textSecondary} />
                                    <Text style={styles.fxRowLabel}>Date</Text>
                                    <View style={styles.dateChips}>
                                        {[[today, "Today"], [addDays(today, -1), "Yesterday"]].map(([d, l]) => (
                                            <TouchableOpacity key={l} onPress={() => { setDate(d); setErrors((e) => ({ ...e, date: "" })); }}
                                                style={[styles.miniChip, date === d && { backgroundColor: t.ink }]}>
                                                <Text style={[styles.miniChipText, date === d && { color: t.onInk }]}>{l}</Text>
                                            </TouchableOpacity>
                                        ))}
                                        <TouchableOpacity onPress={() => setShowDatePicker(true)}
                                            style={[styles.miniChip, date !== today && date !== addDays(today, -1) && { backgroundColor: t.ink }]}>
                                            <Text style={[styles.miniChipText, date !== today && date !== addDays(today, -1) && { color: t.onInk }]}>
                                                {date !== today && date !== addDays(today, -1) ? fmtYmd(date) : "Pick"}
                                            </Text>
                                        </TouchableOpacity>
                                    </View>
                                </View>
                                {showDatePicker ? (
                                    <DateTimePicker value={new Date(`${date}T12:00:00`)} maximumDate={new Date()} mode="date" display="default"
                                        onChange={(e, d) => {
                                            if (Platform.OS === "android") setShowDatePicker(false);
                                            if (e?.type === "dismissed" || !d) return;
                                            const picked = localYmd(d);
                                            setDate(picked > today ? today : picked);
                                            setErrors((x) => ({ ...x, date: "" }));
                                        }} />
                                ) : null}
                                {Platform.OS === "ios" && showDatePicker ? (
                                    <TouchableOpacity onPress={() => setShowDatePicker(false)}><Text style={styles.link}>Done</Text></TouchableOpacity>
                                ) : null}
                                {errors.date ? <Text style={styles.error}>{errors.date}</Text> : null}

                                {/* How it becomes the group currency */}
                                <View style={styles.segment}>
                                    {[
                                        ...(offline ? [] : [["reference", "Today's rate"]]),
                                        ["actual_debit", "Amount charged"],
                                        ["manual_rate", "Enter rate"],
                                    ].map(([k, l]) => {
                                        const on = effectiveMode === k;
                                        return (
                                            <TouchableOpacity key={k} onPress={() => { setMode(k); setErrors((e) => ({ ...e, fx: "" })); }}
                                                style={[styles.segmentItem, on && { backgroundColor: t.surface }]} accessibilityState={{ selected: on }}>
                                                <Text style={[styles.segmentText, on && { color: colors.text }]}>{k === "reference" && date !== today ? "Rate on date" : l}</Text>
                                            </TouchableOpacity>
                                        );
                                    })}
                                </View>
                                {effectiveMode === "actual_debit" ? (
                                    <View>
                                        <PillInput placeholder={`${currency} charged on your card`} keyboardType="decimal-pad" value={charged}
                                            icon={<Text style={styles.symbol}>{CURRENCY_SYMBOL[currency] || currency}</Text>}
                                            onChangeText={(v) => { setCharged(cleanAmountInput(v, currency)); setErrors((e) => ({ ...e, fx: "" })); }} />
                                        <Text style={styles.fxHint}>From your bank or card statement, fees included if the group agreed to split them.</Text>
                                    </View>
                                ) : null}
                                {effectiveMode === "manual_rate" ? (
                                    <PillInput placeholder={`1 ${expCurrency} = ? ${currency}`} keyboardType="decimal-pad" value={manualRate}
                                        icon={<ArrowLeftRight size={15} color={colors.textSecondary} />}
                                        onChangeText={(v) => { setManualRate(v.replace(/[^0-9.]/g, "")); setErrors((e) => ({ ...e, fx: "" })); }} />
                                ) : null}

                                {/* The preview: both amounts, the rate source and its date */}
                                {offline ? (
                                    Number(groupEstimate()) > 0 && !amountProblem(amount, expCurrency) ? (
                                        <View>
                                            <Text style={styles.preview}>{`${formatFx(amount, expCurrency)} ≈ ${formatFx(groupEstimate(), currency)}`}</Text>
                                            <Text style={styles.fxHint}>Offline: the server checks this amount when it syncs.</Text>
                                        </View>
                                    ) : <Text style={styles.fxHint}>Offline: enter the amount charged or a rate.</Text>
                                ) : fxQuote.quote ? (
                                    <View>
                                        <Text style={styles.preview}>{`${formatFx(fxQuote.quote.originalAmount, expCurrency)} ≈ ${formatFx(fxQuote.quote.groupAmount, currency)}`}</Text>
                                        <Text style={styles.fxHint}>{quoteNote(fxQuote.quote)}</Text>
                                        {fxQuote.quote.needsConfirmation ? (
                                            <View style={styles.staleRow}>
                                                <CircleAlert size={14} color={colors.error} />
                                                <Text style={[styles.fxHint, { flex: 1, marginTop: 0 }]}>
                                                    {`This rate is from ${fmtYmd(fxQuote.quote.effectiveDate)}, ${fxQuote.quote.rateAgeDays} days before the expense. Use it anyway?`}
                                                </Text>
                                                <Switch value={confirmStale} onValueChange={setConfirmStale} accessibilityLabel="Use the older rate" />
                                            </View>
                                        ) : null}
                                    </View>
                                ) : fxQuote.error ? (
                                    <View style={styles.staleRow}>
                                        <CircleAlert size={14} color={colors.error} />
                                        <Text style={[styles.fxHint, { flex: 1, marginTop: 0 }]}>
                                            {NO_RATE_CODES.includes(fxQuote.error.code) || fxQuote.error.code === "FX_OFFLINE"
                                                ? `${fxQuote.error.message.replace(/\.$/, "")}. Use "Amount charged" or "Enter rate".`
                                                : fxQuote.error.message}
                                        </Text>
                                    </View>
                                ) : !amountProblem(amount, expCurrency) ? (
                                    <Text style={styles.fxHint}>Getting the rate…</Text>
                                ) : null}
                                {errors.fx ? <Text style={styles.error}>{errors.fx}</Text> : null}
                            </View>
                        ) : null}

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
    labelRow: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginBottom: 7 },
    currencyBtn: { flexDirection: "row", alignItems: "center", gap: 4, paddingHorizontal: 10, paddingVertical: 5, borderRadius: 999, backgroundColor: t.fill },
    currencyBtnText: { fontSize: 12, fontWeight: "700", color: colors.text },
    fxCard: { gap: 10, padding: 12, borderRadius: 20, backgroundColor: t.fill },
    fxRow: { flexDirection: "row", alignItems: "center", gap: 6 },
    fxRowLabel: { fontSize: 12.5, fontWeight: "600", color: colors.textSecondary },
    dateChips: { flex: 1, flexDirection: "row", justifyContent: "flex-end", gap: 6 },
    miniChip: { paddingHorizontal: 10, paddingVertical: 5, borderRadius: 999, backgroundColor: t.surface },
    miniChipText: { fontSize: 12, fontWeight: "600", color: colors.text },
    segment: { flexDirection: "row", gap: 4, padding: 3, borderRadius: 999, backgroundColor: t.fillStrong || t.fill },
    segmentItem: { flex: 1, alignItems: "center", paddingVertical: 7, borderRadius: 999 },
    segmentText: { fontSize: 12, fontWeight: "600", color: colors.textSecondary },
    preview: { fontSize: 15, fontWeight: "700", color: colors.text },
    fxHint: { fontSize: 12, color: colors.textSecondary, marginTop: 3 },
    staleRow: { flexDirection: "row", alignItems: "center", gap: 8 },
    link: { fontSize: 13, fontWeight: "700", color: colors.primary },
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
