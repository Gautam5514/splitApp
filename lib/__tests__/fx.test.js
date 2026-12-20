jest.mock("@react-native-async-storage/async-storage", () => {
  const data = new Map();
  return { __esModule: true, default: { getItem: async (k) => data.get(k) ?? null, setItem: async (k, v) => { data.set(k, v); } } };
});

const {
  amountProblem, cleanAmountInput, formatFx, fxInfo, quoteNote, startingCurrency, todayIn, addDays, fmtYmd,
  readLastCurrency, saveLastCurrency, minorUnitOf, timeZoneOptions,
} = require("../fx");
const { describeRejection } = require("../offline/outbox");
const { buildSettingsPayload } = require("../groupSettingsPayload");

test("per-currency decimals", () => {
  expect(minorUnitOf("JPY")).toBe(0);
  expect(minorUnitOf("KWD")).toBe(3);
  expect(minorUnitOf("THB")).toBe(2);
  expect(amountProblem("1200", "THB")).toBe("");
  expect(amountProblem("12.345", "INR")).toMatch(/at most 2/);
  expect(amountProblem("100.5", "JPY")).toMatch(/whole/);
  expect(amountProblem("1.234", "KWD")).toBe("");
  expect(amountProblem("0", "THB")).toMatch(/more than 0/);
  expect(cleanAmountInput("1,200.5.3", "THB")).toBe("1200.53");
  expect(cleanAmountInput("1200.5", "VND")).toBe("12005");
});

test("formatting and labels", () => {
  expect(formatFx("3048", "INR")).toBe("INR 3,048.00");
  expect(formatFx(123456.5, "INR")).toBe("INR 1,23,456.50");
  expect(formatFx("1000", "JPY")).toBe("JPY 1,000");
  expect(fmtYmd("2026-11-27")).toBe("27 Nov 2026");
  expect(addDays("2026-03-01", -1)).toBe("2026-02-28");
  expect(quoteNote({ source: "frankfurter", originalCurrency: "THB", groupCurrency: "INR", rate: "2.741", requestedDate: "2026-11-29", effectiveDate: "2026-11-27" }))
    .toBe("Reference rate · 27 Nov 2026 (latest published before 29 Nov 2026) · 1 THB = 2.741 INR");
  expect(quoteNote({ source: "actual_debit", originalCurrency: "THB", groupCurrency: "INR", rate: "2.54" })).toMatch(/^Amount charged/);
  expect(/^\d{4}-\d{2}-\d{2}$/.test(todayIn("Asia/Bangkok"))).toBe(true);
  expect(timeZoneOptions("Pacific/Fiji")[0].key).toBe("Pacific/Fiji");
});

test("fxInfo reads new and old expenses", () => {
  const info = fxInfo({
    amount: 3048,
    fx: { originalCurrency: "THB", groupCurrency: "INR", originalAmountMinor: "120000", originalMinorUnit: 2, rate: "2.54", source: "actual_debit", expenseLocalDate: "2026-11-29" },
    revisions: [{ before: { amount: 3000 } }],
  });
  expect(info).toMatchObject({ originalText: "THB 1,200.00", sourceLabel: "Amount charged", edited: true, date: "2026-11-29" });
  expect(fxInfo({ currency: "USD", originalAmount: 50, fxRate: 83.5 })).toMatchObject({ originalText: "USD 50.00", rate: "83.5" });
  expect(fxInfo({ amount: 100 })).toBeNull();
  expect(fxInfo({ fx: { originalCurrency: "INR", groupCurrency: "INR", originalAmountMinor: "100" } })).toBeNull();
});

test("starting currency: remembered, then group default, then settle-in", async () => {
  const g = { _id: "g", settings: { currency: "INR", defaultExpenseCurrency: "THB" } };
  expect(startingCurrency(g, null)).toBe("THB");
  expect(startingCurrency({ settings: { currency: "USD" } }, null)).toBe("USD");
  await saveLastCurrency("u1", "g", "VND");
  expect(startingCurrency(g, await readLastCurrency("u1", "g"))).toBe("VND");
  expect(await readLastCurrency("u2", "g")).toBeNull();
});

test("a stale quote while syncing is held with a clear message", () => {
  const err = { response: { status: 409, data: { code: "QUOTE_EXPIRED", message: "expired" } } };
  expect(describeRejection(err, {})).toMatchObject({ code: "QUOTE_EXPIRED", message: expect.stringMatching(/Open it to check the amount/) });
});

test("trip currency and time zone are sent even when the group is locked", () => {
  const body = buildSettingsPayload({ locked: true, receiptRequired: false, joinApproval: true, tripCurrency: { defaultExpenseCurrency: "THB", tripTimezone: "Asia/Bangkok" } });
  expect(body).toEqual({ settings: { receiptRequired: false, joinApproval: true, defaultExpenseCurrency: "THB", tripTimezone: "Asia/Bangkok" } });
  expect(buildSettingsPayload({ locked: true }).settings.defaultExpenseCurrency).toBeUndefined();
});
