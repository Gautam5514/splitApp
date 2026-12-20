// Multi-currency trip expenses: helpers shared by Add expense, the group
// screen and group settings. The server (backend services/fxService.js) does
// all pricing; nothing here decides an amount that gets saved.
//
// Keep EXPENSE_CURRENCIES in step with backend utils/groupPresets.js.
import { CURRENCIES } from "./groupPresets";

/** Currencies a bill can be paid in. Balances are only kept in CURRENCIES. */
export const EXPENSE_CURRENCIES = [
    ...CURRENCIES,
    "CHF", "HKD", "NZD", "CNY", "KRW", "PHP", "SAR", "QAR", "ZAR", "TRY", "MVR", "BDT", "BTN",
    "KWD", "OMR", "BHD",
];

// ISO 4217 minor units; anything not listed uses 2.
const MINOR_UNITS = { JPY: 0, KRW: 0, VND: 0, KWD: 3, BHD: 3, OMR: 3 };
export const minorUnitOf = (currency) => MINOR_UNITS[currency] ?? 2;

/** "" when `value` is a valid positive amount for `currency`, else a message. */
export function amountProblem(value, currency) {
    const s = String(value ?? "").trim();
    if (!s) return "Enter the amount.";
    if (!/^\d+(\.\d+)?$/.test(s)) return "Enter a number.";
    if (!(Number(s) > 0)) return "Amount must be more than 0.";
    const decimals = (s.split(".")[1] || "").replace(/0+$/, "").length;
    const allowed = minorUnitOf(currency);
    if (decimals > allowed) {
        return allowed === 0 ? `${currency} has no decimals. Enter a whole amount.` : `${currency} allows at most ${allowed} decimals.`;
    }
    return "";
}

/** Keeps digits and one dot; drops the dot for whole-number currencies. */
export const cleanAmountInput = (value, currency) => {
    let s = String(value || "").replace(/[^0-9.]/g, "");
    if (minorUnitOf(currency) === 0) return s.replace(/\./g, "");
    const dot = s.indexOf(".");
    if (dot >= 0) s = s.slice(0, dot + 1) + s.slice(dot + 1).replace(/\./g, "");
    return s;
};

/** "THB 1,200.50" / "JPY 1,000" from a decimal string or number. Hermes-safe. */
export function formatFx(amount, currency) {
    const n = Number(amount);
    if (!Number.isFinite(n)) return `${currency} -`;
    const [int, frac] = Math.abs(n).toFixed(minorUnitOf(currency)).split(".");
    const grouped = currency === "INR"
        ? int.replace(/(\d)(?=(\d\d)+\d$)/g, "$1,")
        : int.replace(/\B(?=(\d{3})+(?!\d))/g, ",");
    return `${n < 0 ? "-" : ""}${currency} ${grouped}${frac ? `.${frac}` : ""}`;
}

// ── Dates (plain YYYY-MM-DD in the trip's time zone) ────────────────────────

export const DEFAULT_TIMEZONE = "Asia/Kolkata";

export const deviceTimeZone = () => {
    try { return Intl.DateTimeFormat().resolvedOptions().timeZone || DEFAULT_TIMEZONE; } catch { return DEFAULT_TIMEZONE; }
};

export const tripTimeZoneOf = (group) => group?.settings?.tripTimezone || DEFAULT_TIMEZONE;

/** Today's date in `tz`, falling back to the phone's own calendar. */
export function todayIn(tz, now = new Date()) {
    try {
        const parts = new Intl.DateTimeFormat("en-US", { timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit" })
            .formatToParts(now)
            .reduce((acc, p) => ({ ...acc, [p.type]: p.value }), {});
        if (parts.year && parts.month && parts.day) return `${parts.year}-${parts.month}-${parts.day}`;
    } catch { /* time zone data missing */ }
    const pad = (x) => String(x).padStart(2, "0");
    return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}

export const addDays = (ymd, days) => {
    const d = new Date(`${ymd}T00:00:00Z`);
    d.setUTCDate(d.getUTCDate() + days);
    return d.toISOString().slice(0, 10);
};

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
/** "2026-11-27" -> "27 Nov 2026". */
export const fmtYmd = (ymd) => {
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(ymd || ""));
    return m ? `${Number(m[3])} ${MONTHS[Number(m[2]) - 1]} ${m[1]}` : "";
};

/** Common trip zones; the phone's own zone is added on top when different. */
export const TIMEZONES = [
    { key: "Asia/Kolkata", label: "India" },
    { key: "Asia/Bangkok", label: "Thailand / Vietnam" },
    { key: "Asia/Singapore", label: "Singapore / Malaysia / Bali" },
    { key: "Asia/Dubai", label: "UAE" },
    { key: "Asia/Kathmandu", label: "Nepal" },
    { key: "Asia/Colombo", label: "Sri Lanka" },
    { key: "Indian/Maldives", label: "Maldives" },
    { key: "Asia/Tokyo", label: "Japan / Korea" },
    { key: "Europe/London", label: "UK" },
    { key: "Europe/Paris", label: "Central Europe" },
    { key: "America/New_York", label: "US East" },
    { key: "America/Los_Angeles", label: "US West" },
    { key: "Australia/Sydney", label: "Sydney" },
];

export function timeZoneOptions(current) {
    const list = [...TIMEZONES];
    for (const zone of [deviceTimeZone(), current]) {
        if (zone && !list.some((z) => z.key === zone)) list.unshift({ key: zone, label: zone.split("/").pop().replace(/_/g, " ") });
    }
    return list;
}

// ── Labels for a posted conversion ─────────────────────────────────────────

export const SOURCE_LABEL = {
    frankfurter: "Reference rate",
    manual_rate: "Your rate",
    actual_debit: "Amount charged",
    legacy_client: "Rate at the time",
    same_currency: "Same currency",
};

/**
 * What a list row / detail shows for a foreign-currency expense, or null.
 * Works for new expenses (`fx`) and older ones (flat currency/originalAmount).
 */
export function fxInfo(expense) {
    const fx = expense?.fx;
    if (fx?.originalAmountMinor && fx.originalCurrency !== fx.groupCurrency) {
        const original = Number(fx.originalAmountMinor) / 10 ** (fx.originalMinorUnit ?? minorUnitOf(fx.originalCurrency));
        return {
            currency: fx.originalCurrency,
            original,
            originalText: formatFx(original, fx.originalCurrency),
            rate: fx.rate,
            source: fx.source,
            sourceLabel: SOURCE_LABEL[fx.source] || "Rate",
            date: fx.expenseLocalDate || fx.requestedDate || null,
            effectiveDate: fx.effectiveDate || null,
            reason: fx.overrideReason || null,
            edited: (expense.revisions || []).length > 0,
        };
    }
    if (expense?.currency && expense.originalAmount) {
        return {
            currency: expense.currency,
            original: expense.originalAmount,
            originalText: formatFx(expense.originalAmount, expense.currency),
            rate: expense.fxRate != null ? String(expense.fxRate) : null,
            source: "legacy_client",
            sourceLabel: SOURCE_LABEL.legacy_client,
            date: null, effectiveDate: null, reason: null, edited: false,
        };
    }
    return null;
}

/** "Reference rate · 27 Nov 2026 (latest before 29 Nov)" for a quote. */
export function quoteNote(q) {
    if (!q) return "";
    const label = SOURCE_LABEL[q.source] || "Rate";
    if (q.source !== "frankfurter") return `${label} · 1 ${q.originalCurrency} = ${q.rate} ${q.groupCurrency}`;
    const when = fmtYmd(q.effectiveDate);
    const older = q.effectiveDate && q.requestedDate && q.effectiveDate !== q.requestedDate
        ? ` (latest published before ${fmtYmd(q.requestedDate)})` : "";
    return `${label} · ${when}${older} · 1 ${q.originalCurrency} = ${q.rate} ${q.groupCurrency}`;
}

/** Quote / commit codes that mean "show a fresh preview and ask again". */
export const REQUOTE_CODES = ["QUOTE_REQUIRED", "QUOTE_EXPIRED", "QUOTE_MISMATCH", "STALE_RATE_CONFIRM"];
/** Codes where no reference rate exists: offer "Enter rate" / "Amount charged". */
export const NO_RATE_CODES = ["FX_UNAVAILABLE", "FX_PROVIDER_DOWN", "FX_UNSUPPORTED"];

// ── Server calls ──────────────────────────────────────────────────────────

export const requestQuote = (api, groupId, body) => api.post(`/groups/${groupId}/fx/quote`, body).then((r) => r.data);

export const repriceExpense = (api, expenseId, override) =>
    api.patch(`/expenses/${expenseId}/fx`, { override }).then((r) => r.data);

// ── Last currency used, per user and group ──────────────────────────────────

const lastKey = (userId, groupId) => `fx:lastCurrency:${userId || "me"}:${groupId}`;
// Loaded on use, so screens and tests that only format amounts don't need the
// native storage module.
const storage = () => require("@react-native-async-storage/async-storage").default;

export async function readLastCurrency(userId, groupId) {
    try { return await storage().getItem(lastKey(userId, groupId)); } catch { return null; }
}

export async function saveLastCurrency(userId, groupId, currency) {
    try { await storage().setItem(lastKey(userId, groupId), currency); } catch { /* best effort */ }
}

/** Remembered currency (if still allowed), else the group's default, else settlement. */
export function startingCurrency(group, remembered) {
    const settle = group?.settings?.currency || "INR";
    if (remembered && EXPENSE_CURRENCIES.includes(remembered)) return remembered;
    const preset = group?.settings?.defaultExpenseCurrency;
    return preset && EXPENSE_CURRENCIES.includes(preset) ? preset : settle;
}
