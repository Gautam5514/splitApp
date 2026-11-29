// Autopilot client rules: approval guards, payloads, money, tip links.
import { approvedStepIds, autopilotPromptFrom, editChanges, errText, fillTemplate, isDeletePlan, isStalled, money, planTotal, runPayload, TEMPLATES, typedDecision, uuid } from "../autopilot";

const waiting = (steps, extra = {}) => ({ status: "waiting_approval", writesEnabled: true, plan: { steps }, ...extra });
const expense = (amountMinor) => ({ id: "step_1", type: "create_expense", requiresApproval: true, payload: { amountMinor, currency: "INR" } });

test("typed yes approves small plans; no rejects; deletes and big amounts need the button", () => {
  expect(typedDecision(waiting([expense(120000)]), "haan")).toEqual({ decision: "approve" });
  expect(typedDecision(waiting([expense(120000)]), "nahi")).toEqual({ decision: "reject" });
  expect(typedDecision(waiting([expense(6000000)]), "yes").blocked).toMatch(/large amount/);
  expect(typedDecision(waiting([{ id: "s", type: "delete_group", requiresApproval: true, payload: {} }]), "ok").blocked).toMatch(/Delete permanently/);
  expect(typedDecision(waiting([expense(100)], { writesEnabled: false }), "yes")).toBeNull();
  expect(typedDecision({ status: "completed" }, "yes")).toBeNull();
  expect(typedDecision(waiting([expense(100)]), "dinner 300 paid by me")).toBeNull();
});
test("plan helpers", () => {
  const run = waiting([expense(1000), { id: "r", type: "read_summary", requiresApproval: false, payload: {} }, expense(500)]);
  expect(planTotal(run)).toBe(1500);
  expect(approvedStepIds(run)).toEqual(["step_1", "step_1"]);
  expect(isDeletePlan(run)).toBe(false);
  expect(isStalled({ status: "running", stale: true })).toBe(true);
  expect(isStalled({ status: "running", updatedAt: new Date(Date.now() - 5 * 60_000).toISOString() })).toBe(true);
  expect(isStalled({ status: "completed", updatedAt: "2020-01-01" })).toBe(false);
});
test("payloads pad short chip labels and carry continuation fields", () => {
  const p = runPayload("Go", { groupId: "g1", parentRunId: "r1", reuse: true, edits: [{ action: 0, amount: "50" }] });
  expect(p).toMatchObject({ message: "Use Go", groupId: "g1", parentRunId: "r1", reuse: true, edits: [{ action: 0, amount: "50" }] });
  expect(p.requestKey).toMatch(/^[0-9a-f-]{36}$/);
  expect(runPayload("Dinner 300").groupId).toBeNull();
  expect(uuid()).not.toBe(uuid());
});
test("starter prompts are short, unique and name the group you're working in", () => {
  const items = TEMPLATES.flatMap((c) => c.items);
  expect(new Set(items.map((i) => i.key)).size).toBe(items.length);
  for (const i of items) expect(fillTemplate(i.text, "Flat 302").length).toBeLessThanOrEqual(80);
  expect(fillTemplate("Add Sneha to {group}", "Flat 302")).toBe("Add Sneha to Flat 302");
  expect(fillTemplate("Add Sneha to {group}")).toBe("Add Sneha to Goa Trip");
});
test("money is formatted the Indian way", () => {
  expect(money(150000000)).toBe("₹15,00,000");
  expect(money(12345)).toBe("₹123.45");
});
test("friendly errors", () => {
  expect(errText({ response: { status: 429 } })).toMatch(/a little fast/);
  expect(errText({ response: { data: { code: "AUTOPILOT_DISABLED" } } })).toMatch(/switched off/);
  expect(errText({ response: { status: 400, data: { message: "Use a positive amount." } } })).toBe("Use a positive amount.");
  expect(errText({})).toMatch(/couldn't reach/);
});
test("tip links become an Autopilot draft", () => {
  expect(autopilotPromptFrom("/dashboard?autopilot=1&prompt=Create%20group%20Puri%20Trip%2C%20budget%2030000")).toBe("Create group Puri Trip, budget 30000");
  expect(autopilotPromptFrom("/dashboard?autopilot=1")).toBe("");
  expect(autopilotPromptFrom("/groups/123")).toBeNull();
  expect(autopilotPromptFrom(undefined)).toBeNull();
});
test("edit sheet sends only what changed", () => {
  const step = { payload: { name: "Dinner", amountMinor: 300000, splitType: "equal", splits: [{ memberId: "a", name: "You" }, { memberId: "b", name: "Aman" }], roster: [{ memberId: "a", name: "You" }, { memberId: "b", name: "Aman" }, { memberId: "c", name: "Rahul" }] } };
  expect(editChanges(step, { title: "Dinner", amount: "3000", chosen: new Set(["a", "b"]) }).changes).toEqual({});
  expect(editChanges(step, { title: "Team dinner", amount: "4500", chosen: new Set(["a", "b", "c"]) }).changes).toEqual({ title: "Team dinner", amount: "4500", excluded: [] });
  expect(editChanges(step, { title: "Dinner", amount: "-1", chosen: new Set(["a"]) }).valid).toBe(false);
});

// --- briefing and smart follow-ups ---
const { forYouCards, nextActions, readBriefing, runGroupId, standingLine, isAnswerOnly } = require("../autopilot");
const G1 = { _id: "g1", name: "Goa Trip", settings: { currency: "INR" } };
const G2 = { _id: "g2", name: "Flat", settings: { currency: "INR" } };

test("the briefing says where you stand and what to do first", () => {
  const brief = readBriefing({ groups: [G1, G2], balances: { perGroup: { g1: -450.5, g2: 1200 }, totalOwed: 1200, totalOwe: 450.5 }, runs: [{ _id: "r1", status: "waiting_approval", message: "Dinner 900" }, { _id: "r2", status: "completed", message: "x" }] });
  expect(standingLine(brief)).toBe("You're in 2 groups. ₹1,200 is owed to you and you owe ₹450.50.");
  const cards = forYouCards(brief);
  expect(cards.map((c) => c.key)).toEqual(["waiting", "owe", "owed"]);
  expect(cards[0].do).toEqual({ type: "run", runId: "r1" });
  expect(cards[1]).toMatchObject({ title: "Settle up in Goa Trip", do: { type: "settle", groupId: "g1" } });
  expect(standingLine(readBriefing({ groups: [G1], balances: { perGroup: { g1: 0 } } }))).toBe("You're in 1 group. Everything is settled.");
  expect(standingLine(readBriefing({ groups: [G1] }))).toBeNull();
  expect(forYouCards(readBriefing({ groups: [], balances: {} })).map((c) => c.key)).toEqual(["first"]);
});

test("a finished run knows which group to open and what usually comes next", () => {
  const done = (steps, results) => ({ status: "completed", plan: { steps }, results });
  const created = done([{ id: "s1", type: "create_group" }, { id: "s2", type: "add_members" }], [{ stepId: "s1", verified: true, groupId: "g9", href: "/groups/g9" }, { stepId: "s2", verified: true, groupId: "g9" }]);
  expect(nextActions(created).groupId).toBe("g9");
  expect(nextActions(created).chips.map((c) => c.key)).toEqual(["bill", "budget", "owes"]);
  expect(nextActions(created).chips[0]).toMatchObject({ label: "Add the first bill", kind: "draft" });

  const expense = done([{ id: "s1", type: "create_expense" }], [{ stepId: "s1", verified: true, href: "/groups/g1" }]);
  expect(nextActions(expense)).toMatchObject({ groupId: "g1", chips: [{ key: "owes", kind: "send" }, { key: "bill" }, { key: "recent" }] });

  // A deleted group has nowhere to open, and group questions are dropped.
  const gone = done([{ id: "s1", type: "delete_group" }], [{ stepId: "s1", verified: true, deletedGroup: true, recordId: "g1" }]);
  expect(runGroupId(gone)).toBeNull();
  expect(nextActions(gone).chips.map((c) => c.key)).toEqual(["total"]);

  // "My total balance" points at the group where you owe the most.
  const overall = done([{ id: "s1", type: "read_overall" }], [{ stepId: "s1", verified: true, overall: { groups: [{ groupId: "g2", name: "Flat", balanceMinor: 500 }, { groupId: "g1", name: "Goa Trip", balanceMinor: -300 }] } }]);
  expect(isAnswerOnly(overall)).toBe(true);
  expect(nextActions({ ...overall, groupId: "g2" }).groupId).toBeNull();
  expect(nextActions(overall).chips[0]).toMatchObject({ label: "Who to pay in Goa Trip", groupId: "g1", kind: "send" });
  expect(runGroupId({ results: [{ href: "/groups/../x" }] })).toBeNull();
});
