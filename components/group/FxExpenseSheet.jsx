import BottomSheet from "@/components/ui/BottomSheet";
import { PillButton, PillInput, useDesign } from "@/components/ui/Design";
import { Text } from "@/components/ui/Typography";
import { api } from "@/lib/api";
import { Alert } from "@/lib/alert";
import { amountProblem, cleanAmountInput, fmtYmd, formatFx, fxInfo, repriceExpense } from "@/lib/fx";
import { ArrowLeftRight, Eye, History, X } from "lucide-react-native";
import { useEffect, useState } from "react";
import { StyleSheet, TouchableOpacity, View } from "react-native";

/**
 * A bill paid in another currency: what was paid, what it counts as, and how
 * it was converted. The payer can switch it to the amount their card was
 * actually charged (or a rate the group agreed); the split keeps the same
 * people and proportions and the change is kept as a revision.
 */
export default function FxExpenseSheet({ expense, currency, isPayer, editable, onClose, onChanged, onViewReceipt }) {
    const { colors, t } = useDesign();
    const styles = getStyles(colors, t);
    const info = fxInfo(expense);
    const [mode, setMode] = useState(null); // null | "actual_debit" | "manual_rate"
    const [value, setValue] = useState("");
    const [reason, setReason] = useState("");
    const [error, setError] = useState("");
    const [saving, setSaving] = useState(false);
    useEffect(() => { setMode(null); setValue(""); setReason(""); setError(""); }, [expense?._id]);

    if (!expense || !info) return null;

    const save = async () => {
        const problem = mode === "actual_debit" ? amountProblem(value, currency) : (Number(value) > 0 ? "" : "Enter a rate.");
        if (problem) { setError(problem); return; }
        const override = mode === "actual_debit"
            ? { type: "actual_debit", groupAmount: value.trim(), ...(reason.trim() && { reason: reason.trim() }) }
            : { type: "manual_rate", rate: value.trim(), ...(reason.trim() && { reason: reason.trim() }) };
        try {
            setSaving(true);
            const updated = await repriceExpense(api, expense._id, override);
            onChanged?.(updated);
            onClose?.();
        } catch (err) {
            const data = err?.response?.data || {};
            if (data.code === "EXPENSE_CHANGED") {
                onChanged?.(null);
                onClose?.();
                Alert.alert("Expense changed", "Someone changed this expense meanwhile. Check it and try again.");
            } else setError(data.message || "Couldn't update it. Please try again.");
        } finally {
            setSaving(false);
        }
    };

    const row = (label, val, last) => (
        <View style={[styles.row, !last && styles.divider]}>
            <Text style={styles.rowLabel}>{label}</Text>
            <Text style={styles.rowValue} numberOfLines={2}>{val}</Text>
        </View>
    );

    return (
        <BottomSheet visible onClose={onClose} backgroundColor={colors.background}
            header={(
                <View style={styles.header}>
                    <View style={{ flex: 1 }}>
                        <Text style={styles.title} numberOfLines={1}>{expense.description || "Expense"}</Text>
                        <Text style={styles.hint}>{info.edited ? "Paid in another currency · edited" : "Paid in another currency"}</Text>
                    </View>
                    <TouchableOpacity onPress={onClose} style={styles.close} accessibilityRole="button" accessibilityLabel="Close">
                        <X size={16} color={colors.textSecondary} />
                    </TouchableOpacity>
                </View>
            )}>
            <View style={{ gap: 14, paddingBottom: 8 }}>
                <View style={styles.card}>
                    {row("Paid", info.originalText)}
                    {row("Counts as", formatFx(expense.amount, currency))}
                    {row("How", info.rate ? `${info.sourceLabel} · 1 ${info.currency} = ${info.rate} ${currency}` : info.sourceLabel)}
                    {info.date ? row("Date", fmtYmd(info.date)) : null}
                    {info.source === "frankfurter" && info.effectiveDate && info.effectiveDate !== info.date
                        ? row("Rate published", fmtYmd(info.effectiveDate)) : null}
                    {row("Note", info.reason || "-", true)}
                </View>

                {info.edited ? (
                    <View style={styles.inline}>
                        <History size={14} color={colors.textSecondary} />
                        <Text style={styles.hint}>
                            {`Changed from ${formatFx(expense.revisions[0]?.before?.amount, currency)}. Settle-ups already made stay as they are.`}
                        </Text>
                    </View>
                ) : null}

                {onViewReceipt ? (
                    <TouchableOpacity style={styles.inline} onPress={onViewReceipt}>
                        <Eye size={14} color={colors.primary} />
                        <Text style={styles.link}>View receipt</Text>
                    </TouchableOpacity>
                ) : null}

                {isPayer && editable ? (
                    mode ? (
                        <View style={{ gap: 10 }} testID="fx-reprice">
                            <PillInput autoFocus keyboardType="decimal-pad" value={value}
                                placeholder={mode === "actual_debit" ? `${currency} charged, as on your statement` : `1 ${info.currency} = ? ${currency}`}
                                icon={mode === "manual_rate" ? <ArrowLeftRight size={15} color={colors.textSecondary} /> : <Text style={styles.sym}>{currency}</Text>}
                                onChangeText={(v) => { setValue(mode === "actual_debit" ? cleanAmountInput(v, currency) : v.replace(/[^0-9.]/g, "")); setError(""); }} />
                            <PillInput value={reason} onChangeText={setReason} maxLength={200} placeholder="Why (optional) - e.g. card statement incl. fees" />
                            <Text style={styles.hint}>Everyone&apos;s share changes in the same proportion. Agree with the group first, and count card fees only once.</Text>
                            {error ? <Text style={styles.error}>{error}</Text> : null}
                            <View style={styles.buttons}>
                                <PillButton variant="secondary" label="Cancel" onPress={() => { setMode(null); setError(""); }} style={{ flex: 1 }} />
                                <PillButton variant="primary" label="Update" loading={saving} disabled={saving} onPress={save} style={{ flex: 1.3 }} />
                            </View>
                        </View>
                    ) : (
                        <View style={styles.buttons}>
                            <PillButton variant="secondary" label="Enter rate" onPress={() => { setMode("manual_rate"); setValue(""); }} style={{ flex: 1 }} />
                            <PillButton variant="primary" label="Use amount charged" onPress={() => { setMode("actual_debit"); setValue(""); }} style={{ flex: 1.4 }} />
                        </View>
                    )
                ) : null}
            </View>
        </BottomSheet>
    );
}

const getStyles = (colors, t) => StyleSheet.create({
    header: { flexDirection: "row", alignItems: "center", gap: 12, paddingBottom: 8 },
    title: { fontSize: 18, fontWeight: "700", color: colors.text },
    hint: { fontSize: 12.5, color: colors.textSecondary, flexShrink: 1 },
    close: { width: 34, height: 34, borderRadius: 17, alignItems: "center", justifyContent: "center", backgroundColor: t.fill },
    card: { borderRadius: 20, backgroundColor: t.surface, borderWidth: StyleSheet.hairlineWidth, borderColor: t.outline },
    row: { flexDirection: "row", justifyContent: "space-between", gap: 12, paddingHorizontal: 16, paddingVertical: 12 },
    divider: { borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: t.outline },
    rowLabel: { fontSize: 13.5, color: colors.textSecondary },
    rowValue: { fontSize: 13.5, fontWeight: "600", color: colors.text, flexShrink: 1, textAlign: "right" },
    inline: { flexDirection: "row", alignItems: "center", gap: 6 },
    link: { fontSize: 13, fontWeight: "700", color: colors.primary },
    sym: { fontSize: 13, fontWeight: "700", color: colors.textSecondary },
    error: { fontSize: 12, color: colors.error },
    buttons: { flexDirection: "row", gap: 10 },
});
