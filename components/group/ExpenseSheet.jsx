import BottomSheet from "@/components/ui/BottomSheet";
import { PillButton, PillInput, useDesign } from "@/components/ui/Design";
import { Text } from "@/components/ui/Typography";
import { api } from "@/lib/api";
import { Alert } from "@/lib/alert";
import { amountLock, amountWasSaved, canChangeExpense, editableAmount, expenseChanges, isSettlement } from "@/lib/expenseEdit";
import { cleanAmountInput, formatFx, fxInfo } from "@/lib/fx";
import { categoriesForGroup, categoryMeta } from "@/lib/groupPresets";
import { ArrowLeftRight, Eye, History, Pencil, Trash2, X } from "lucide-react-native";
import { useState } from "react";
import { ScrollView, StyleSheet, TouchableOpacity, View } from "react-native";

const OFFLINE = "Couldn't reach the server. Check your internet and try again.";

/**
 * A saved expense, opened from the group. Everyone sees the details; the payer
 * can correct it (a mistyped amount, the name, the category) or delete it.
 */
export default function ExpenseSheet({ expense, group, currency, userId, onClose, onChanged, onViewReceipt, onOpenFx }) {
    const { colors, t } = useDesign();
    const styles = getStyles(colors, t);
    const start = editableAmount(expense, currency);
    const [editing, setEditing] = useState(false);
    const [form, setForm] = useState({
        description: expense.description || "", amount: start.value,
        category: expense.category || "general", notes: expense.notes || "",
    });
    const [errors, setErrors] = useState({});
    const [confirming, setConfirming] = useState(null); // "save" | "delete", asked inside the sheet: a popup can't sit above it on iOS
    const [busy, setBusy] = useState(false);

    const fx = fxInfo(expense);
    const settlement = isSettlement(expense);
    const canChange = canChangeExpense(expense, group, userId);
    const lock = amountLock(expense);
    const mine = String(expense.paidBy?._id || expense.paidBy) === String(userId);
    const change = (key, value) => {
        setForm((f) => ({ ...f, [key]: value }));
        setErrors((e) => ({ ...e, [key]: "", form: "" }));
        setConfirming(null);
    };
    const { amountChanged } = expenseChanges(expense, form, currency);
    const categories = [...new Set([...categoriesForGroup(group), expense.category || "general"])];
    const history = expense.revisions?.length ? expense.revisions[0]?.before?.amount : null;

    const failed = (err) => {
        const data = err?.response?.data;
        if (data?.code === "EXPENSE_CHANGED" || err?.response?.status === 404) {
            onChanged?.();
            onClose?.();
            Alert.alert("Expense changed", "This expense was just changed or removed. Check it and try again.");
            return;
        }
        const message = data?.message || OFFLINE;
        const key = data?.field === "originalAmount" ? "amount" : data?.field;
        setConfirming(null);
        setErrors(["description", "amount"].includes(key) ? { [key]: message } : { form: message });
    };

    const save = async () => {
        if (busy) return;
        const { body, errors: problems } = expenseChanges(expense, form, currency);
        if (Object.keys(problems).length) { setErrors(problems); return; }
        if (!Object.keys(body).length) { onClose?.(); return; }
        if (confirming !== "save") { setConfirming("save"); return; }
        try {
            setBusy(true);
            const { data } = await api.patch(`/expenses/${expense._id}`, body);
            onChanged?.();
            if (!amountWasSaved(body, data)) {
                setConfirming(null);
                setErrors({ amount: "The new amount wasn't saved. Please try again later." });
                return;
            }
            onClose?.();
        } catch (err) {
            failed(err);
        } finally {
            setBusy(false);
        }
    };

    const remove = async () => {
        try {
            setBusy(true);
            await api.delete(`/expenses/${expense._id}`);
            onChanged?.();
            onClose?.();
        } catch (err) {
            failed(err);
        } finally {
            setBusy(false);
        }
    };
    const rows = [
        ["Amount", formatFx(expense.amount, currency)],
        fx && ["Paid in", fx.originalText],
        ["Paid by", mine ? "You" : expense.paidBy?.name || "Someone"],
        !settlement && ["Category", categoryMeta(expense.category || "general").label],
        ...(expense.splits || []).map((sp) => [
            settlement ? "Paid to"
                : String(sp.userId?._id || sp.userId) === String(userId) ? "Your share" : `${sp.userId?.name || "Member"}'s share`,
            settlement ? (String(sp.userId?._id || sp.userId) === String(userId) ? "You" : sp.userId?.name || "Member") : formatFx(sp.share, currency),
        ]),
        expense.notes && ["Note", expense.notes],
    ].filter(Boolean);

    return (
        <BottomSheet visible onClose={busy ? undefined : onClose} backgroundColor={colors.background}
            header={(
                <View style={styles.header}>
                    <Text style={styles.title} numberOfLines={1}>{editing ? "Edit expense" : expense.description || "Expense"}</Text>
                    <TouchableOpacity onPress={onClose} disabled={busy} style={styles.close} accessibilityRole="button" accessibilityLabel="Close">
                        <X size={16} color={colors.textSecondary} />
                    </TouchableOpacity>
                </View>
            )}>
            <ScrollView style={styles.scroll} contentContainerStyle={styles.body} keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
                {editing ? (
                    <>
                        <View>
                            <Text style={styles.label}>What was it for?</Text>
                            <PillInput value={form.description} maxLength={200} accessibilityLabel="Description"
                                onChangeText={(v) => change("description", v)} />
                            {errors.description ? <Text style={styles.error}>{errors.description}</Text> : null}
                        </View>
                        <View>
                            <Text style={styles.label}>Amount</Text>
                            {lock ? (
                                <Text style={styles.hint}>{`${formatFx(expense.amount, currency)}. ${lock}`}</Text>
                            ) : (
                                <PillInput value={form.amount} keyboardType="decimal-pad" accessibilityLabel="Amount"
                                    icon={<Text style={styles.sym}>{start.currency}</Text>}
                                    onChangeText={(v) => change("amount", cleanAmountInput(v, start.currency))} />
                            )}
                            {errors.amount ? <Text style={styles.error}>{errors.amount}</Text> : null}
                            {amountChanged && !errors.amount ? (
                                <Text style={[styles.hint, { marginTop: 7 }]}>
                                    {`${start.rate ? `Same rate: 1 ${start.currency} = ${start.rate} ${currency}. ` : ""}Everyone's share and balance will change, and the group is told. Settle-ups already made stay as they are.`}
                                </Text>
                            ) : null}
                        </View>
                        <View>
                            <Text style={styles.label}>Category</Text>
                            <View style={styles.chips}>
                                {categories.map((c) => {
                                    const { label, Icon } = categoryMeta(c);
                                    const on = form.category === c;
                                    return (
                                        <TouchableOpacity key={c} onPress={() => change("category", c)} activeOpacity={0.8}
                                            accessibilityRole="button" accessibilityState={{ selected: on }}
                                            style={[styles.chip, on && { backgroundColor: t.ink, borderColor: t.ink }]}>
                                            <Icon size={13} color={on ? t.onInk : colors.textSecondary} />
                                            <Text style={[styles.chipText, on && { color: t.onInk }]}>{label}</Text>
                                        </TouchableOpacity>
                                    );
                                })}
                            </View>
                        </View>
                        <View>
                            <Text style={styles.label}>Note (optional)</Text>
                            <PillInput multiline value={form.notes} maxLength={500} accessibilityLabel="Note"
                                onChangeText={(v) => change("notes", v)} />
                        </View>
                    </>
                ) : (
                    <>
                        <View style={styles.card}>
                            {rows.map(([label, value], i) => (
                                <View key={i} style={[styles.row, i < rows.length - 1 && styles.divider]}>
                                    <Text style={styles.rowLabel} numberOfLines={1}>{label}</Text>
                                    <Text style={styles.rowValue}>{value}</Text>
                                </View>
                            ))}
                        </View>
                        {history != null ? (
                            <View style={styles.inline}>
                                <History size={14} color={colors.textSecondary} />
                                <Text style={styles.hint}>{`Edited. It was first added as ${formatFx(history, currency)}.`}</Text>
                            </View>
                        ) : null}
                        {fx && onOpenFx ? (
                            <TouchableOpacity style={styles.inline} onPress={onOpenFx} accessibilityRole="button">
                                <ArrowLeftRight size={14} color={colors.primary} />
                                <Text style={styles.link}>{canChange ? "Rate and amount charged" : "How it was converted"}</Text>
                            </TouchableOpacity>
                        ) : null}
                        {onViewReceipt ? (
                            <TouchableOpacity style={styles.inline} onPress={onViewReceipt} accessibilityRole="button">
                                <Eye size={14} color={colors.primary} />
                                <Text style={styles.link}>View receipt</Text>
                            </TouchableOpacity>
                        ) : null}
                        {confirming === "delete" ? (
                            <Text style={styles.confirm}>
                                {`Delete "${expense.description}" for everyone? Balances will change. This can't be undone.`}
                            </Text>
                        ) : null}
                    </>
                )}
                {errors.form ? <Text style={styles.error}>{errors.form}</Text> : null}
            </ScrollView>
            {confirming === "save" ? (
                <Text style={[styles.sure, { color: colors.text }]}>
                    {amountChanged
                        ? `Are you sure? ${formatFx(start.value, start.currency)} will change to ${formatFx(form.amount, start.currency)}.`
                        : "Are you sure you want to save these changes?"}
                </Text>
            ) : null}
            {canChange ? (
                <View style={styles.buttons}>
                    {confirming === "save" ? (
                        <>
                            <PillButton variant="secondary" label="Go back" disabled={busy} onPress={() => setConfirming(null)} style={{ flex: 1 }} />
                            <PillButton variant="primary" label="Yes, save" loading={busy} onPress={save} style={{ flex: 1.4 }} />
                        </>
                    ) : editing ? (
                        <>
                            <PillButton variant="secondary" label="Cancel" disabled={busy} onPress={onClose} style={{ flex: 1 }} />
                            <PillButton variant="primary" label="Save" onPress={save} style={{ flex: 1.4 }} />
                        </>
                    ) : confirming ? (
                        <>
                            <PillButton variant="secondary" label="Keep it" disabled={busy} onPress={() => { setConfirming(null); setErrors({}); }} style={{ flex: 1 }} />
                            <PillButton variant="danger" label="Yes, delete" loading={busy} onPress={remove} style={{ flex: 1.4 }} />
                        </>
                    ) : (
                        <>
                            <PillButton variant="danger" label="Delete" onPress={() => setConfirming("delete")} style={{ flex: 1 }}
                                icon={<Trash2 size={16} color={colors.error} />} />
                            <PillButton variant="primary" label="Edit" onPress={() => setEditing(true)} style={{ flex: 1.4 }}
                                icon={<Pencil size={16} color={t.onInk} />} />
                        </>
                    )}
                </View>
            ) : null}
        </BottomSheet>
    );
}

const getStyles = (colors, t) => StyleSheet.create({
    header: { flexDirection: "row", alignItems: "center", gap: 12, paddingBottom: 8 },
    title: { flex: 1, fontSize: 18, fontWeight: "700", color: colors.text },
    close: { width: 34, height: 34, borderRadius: 17, alignItems: "center", justifyContent: "center", backgroundColor: t.fill },
    scroll: { flexGrow: 0, flexShrink: 1 },
    body: { gap: 14, paddingBottom: 12 },
    card: { borderRadius: 20, backgroundColor: t.surface, borderWidth: StyleSheet.hairlineWidth, borderColor: t.outline },
    row: { flexDirection: "row", justifyContent: "space-between", gap: 12, paddingHorizontal: 16, paddingVertical: 12 },
    divider: { borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: t.outline },
    rowLabel: { fontSize: 13.5, color: colors.textSecondary, flexShrink: 1 },
    rowValue: { fontSize: 13.5, fontWeight: "600", color: colors.text, flexShrink: 1, textAlign: "right" },
    label: { fontSize: 12.5, fontWeight: "600", color: colors.textSecondary, marginBottom: 7 },
    hint: { fontSize: 12.5, color: colors.textSecondary, flexShrink: 1 },
    sym: { fontSize: 13, fontWeight: "700", color: colors.textSecondary },
    error: { fontSize: 12, color: colors.error, marginTop: 5 },
    confirm: { fontSize: 13.5, fontWeight: "600", color: colors.error },
    sure: { fontSize: 13.5, fontWeight: "600", paddingBottom: 10 },
    inline: { flexDirection: "row", alignItems: "center", gap: 6, minHeight: 28 },
    link: { fontSize: 13, fontWeight: "700", color: colors.primary },
    chips: { flexDirection: "row", flexWrap: "wrap", gap: 7 },
    chip: {
        flexDirection: "row", alignItems: "center", gap: 6, paddingHorizontal: 12, paddingVertical: 8,
        borderRadius: 999, borderWidth: 1, borderColor: t.outline, backgroundColor: t.surface,
    },
    chipText: { fontSize: 12.5, fontWeight: "600", color: colors.text },
    buttons: { flexDirection: "row", gap: 10, paddingTop: 4 },
});
