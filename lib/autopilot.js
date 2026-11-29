// Autopilot client rules, shared by the screen and its tests. They mirror the web
// widget so both apps behave the same against the same /agent API.

export const OPEN_STATES = ["clarification_required", "waiting_approval"];
export const TERMINAL = ["completed", "failed", "partial_success", "cancelled", "rejected"];
export const READ_STEPS = ["read_summary", "read_overall", "list_expenses"];
export const DELETE_STEPS = ["delete_expense", "delete_group"];
export const STALLED_MS = 2 * 60_000;
// At or above this (minor units) a typed "yes" isn't enough: the user taps the button that names the amount.
export const BIG_MINOR = 50_000_00;

export const APPROVE_WORDS = /^(approve[ds]?|yes|yep|yeah|ok(?:ay)?|confirm(?:ed)?|go ahead|do it|looks good|lgtm|haan|ha|ji|theek hai|kar do)[.!\s]*$/i;
export const REJECT_WORDS = /^(no|nope|nah|reject|cancel|not now|stop|don'?t|nahi|nahin|mat karo|rehne do)[.!\s]*$/i;

// Starter prompts on the empty screen, grouped by what the user wants to do. Each one
// maps to a step type Autopilot really has, is one task, and is written to be edited
// (swap the names and the amount). "{group}" becomes the group you're working in.
export const TEMPLATES = [
  { key: "expense", label: "Add expense", items: [
    { key: "bill", label: "Split a bill", text: "Dinner 3600 paid by me, split equally" },
    { key: "skip", label: "Leave someone out", text: "Groceries 1840 paid by me, split equally, leave out Rahul" },
    { key: "exact", label: "Uneven split", text: "Cab 900 paid by me: me 400, Aman 300, Priya 200" },
  ] },
  { key: "balances", label: "Balances", items: [
    { key: "owe", label: "Who owes whom", text: "Who owes whom? Show the simplest settle-up" },
    { key: "total", label: "My balance", text: "What's my total balance across all groups?" },
    { key: "recent", label: "Recent expenses", text: "Show the recent expenses in {group}" },
  ] },
  { key: "groups", label: "Groups", items: [
    { key: "trip", label: "Start a trip", text: "Create group Goa Trip with Aman and Priya, budget 40000" },
    { key: "people", label: "Add people", text: "Add Sneha and Kabir to {group}" },
  ] },
  { key: "budget", label: "Budget", items: [
    { key: "budget", label: "Set a budget", text: "Set a budget of 25000 for {group}" },
    { key: "alert", label: "Budget alerts", text: "Alert me when {group} crosses 80% of its budget" },
    { key: "check", label: "Budget check", text: "How much of the {group} budget have we used?" },
  ] },
  { key: "wrap", label: "Wrap up", items: [
    { key: "complete", label: "Complete the group", text: "Mark {group} as completed" },
    { key: "statement", label: "Send the statement", text: "Email everyone the final statement for {group}" },
  ] },
  { key: "fix", label: "Fix a mistake", items: [
    { key: "undo", label: "Remove the last bill", text: "Delete the last expense in {group}" },
    { key: "remove", label: "Remove a bill by name", text: "Delete the dinner expense in {group}" },
  ] },
];
export const HINGLISH = ["Goa trip mein 1200 ka dinner add karo", "Kaun kisko kitna dega?", "Last expense hata do"];
export const fillTemplate = (text, groupName) => String(text).replace(/\{group\}/g, (groupName || "").trim() || "Goa Trip");

export const isDeletePlan = (run) => (run?.plan?.steps || []).some((s) => DELETE_STEPS.includes(s.type));
export const planTotal = (run) => (run?.plan?.steps || []).filter((s) => s.type === "create_expense").reduce((n, s) => n + (s.payload?.amountMinor || 0), 0);
export const planCurrency = (run) => run?.plan?.steps?.find((s) => s.payload?.currency)?.payload.currency || "INR";
export const isStalled = (run, now = Date.now()) =>
  run?.stale ?? (["planning", "running"].includes(run?.status) && !!run?.updatedAt && now - new Date(run.updatedAt).getTime() > STALLED_MS);

// What a typed reply means while a plan waits: approve, reject, or nothing special.
// Deletes and big amounts always need the button.
export function typedDecision(run, text) {
  if (run?.status !== "waiting_approval") return null;
  const t = String(text || "").trim();
  if (REJECT_WORDS.test(t)) return { decision: "reject" };
  if (!APPROVE_WORDS.test(t) || !run.writesEnabled) return null;
  if (isDeletePlan(run)) return { blocked: "Deleting can't be undone, so please tap the red Delete permanently button to confirm." };
  if (planTotal(run) >= BIG_MINOR) return { blocked: "That's a large amount, so please tap Approve on the plan to confirm it." };
  return { decision: "approve" };
}

export const approvedStepIds = (run) => (run?.plan?.steps || []).filter((s) => s.requiresApproval).map((s) => s.id);

export function money(minor, currency = "INR") {
  const value = (Number(minor) || 0) / 100;
  try {
    return new Intl.NumberFormat(currency === "INR" ? "en-IN" : "en-US", { style: "currency", currency, minimumFractionDigits: Number(minor) % 100 === 0 ? 0 : 2, maximumFractionDigits: 2 }).format(value);
  } catch {
    return `${currency} ${value.toFixed(2)}`;
  }
}

export const initials = (name = "") => name.trim().split(/\s+/).slice(0, 2).map((p) => p[0]?.toUpperCase() || "").join("") || "?";

export const STATUS_LABEL = {
  planning: "Preparing your plan",
  clarification_required: "Needs a detail",
  waiting_approval: "Awaiting your approval",
  running: "Working on it",
  completed: "Done and verified",
  partial_success: "Partly done",
  failed: "Needs attention",
  cancelled: "Cancelled",
  rejected: "Not done",
};

export function errText(err) {
  const code = err?.response?.data?.code;
  if (code === "AUTOPILOT_DISABLED") return "Autopilot is switched off on the server right now. Your groups and expenses are unaffected.";
  if (err?.response?.status === 429 || code === "RATE_LIMITED") return "You're going a little fast. Give it a few seconds and try again.";
  if (err?.code === "ECONNABORTED") return "That took longer than expected. Nothing was changed. Try again in a moment.";
  if (err?.response?.data?.message) return err.response.data.message;
  if (err?.response?.status >= 500) return "Something went wrong on our side. Nothing was changed. Try again in a moment.";
  return "I couldn't reach the server. Check your connection and try again.";
}

// A request body for POST /agent/runs. Very short chip labels are padded for older servers.
export function runPayload(text, { groupId = null, parentRunId = null, answers, reuse, edits, requestKey } = {}) {
  let message = String(text || "").trim();
  if (message.length < 3) message = `Use ${message}`;
  return {
    message: message.slice(0, 4000), groupId: groupId || null, requestKey: requestKey || uuid(), parentRunId: parentRunId || null,
    ...(answers ? { answers } : {}), ...(reuse ? { reuse: true } : {}), ...(edits ? { edits } : {}),
  };
}

// RFC 4122 v4, without depending on crypto.randomUUID (missing on some Android JS engines).
export function uuid() {
  const g = globalThis.crypto;
  if (g?.randomUUID) return g.randomUUID();
  const b = new Uint8Array(16);
  if (g?.getRandomValues) g.getRandomValues(b); else for (let i = 0; i < 16; i++) b[i] = Math.floor(Math.random() * 256);
  b[6] = (b[6] & 0x0f) | 0x40; b[8] = (b[8] & 0x3f) | 0x80;
  const h = [...b].map((x) => x.toString(16).padStart(2, "0")).join("");
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}

// Tips link to the web's "/dashboard?autopilot=1&prompt=..."; in the app that means
// "open Autopilot with this draft". Returns the draft, or null for other links.
export function autopilotPromptFrom(link) {
  if (typeof link !== "string" || !/[?&]autopilot=1/.test(link)) return null;
  const m = link.match(/[?&]prompt=([^&#]*)/);
  if (!m) return "";
  try { return decodeURIComponent(m[1].replace(/\+/g, " ")).slice(0, 500); } catch { return ""; }
}

// What the plan-card edit sheet sends: only fields that actually changed.
export function editChanges(step, { title, amount, chosen }) {
    const p = step.payload;
    const changes = {};
    if (title.trim() && title.trim() !== p.name) changes.title = title.trim().slice(0, 200);
    const valid = /^\d+(?:\.\d{1,2})?$/.test(amount.trim()) && Number(amount) > 0;
    if (valid && Math.round(Number(amount) * 100) !== p.amountMinor) changes.amount = amount.trim();
    const roster = p.roster || p.splits.map((x) => ({ memberId: x.memberId, name: x.name }));
    const before = new Set(p.splits.map((x) => x.memberId));
    if (p.splitType !== "exact" && (chosen.size !== before.size || [...chosen].some((id) => !before.has(id)))) {
        changes.excluded = roster.map((r) => r.memberId).filter((id) => !chosen.has(id));
    }
    return { changes, valid };
}

// ---------------------------------------------------------------------------
// What Autopilot knows the moment it opens, and what it offers next. Pure logic;
// the briefing mirrors the web workspace (frontend/components/autopilot/briefing.js).

const DRAFT_BILL = "Add  paid by me, split equally";
const major = (value, currency = "INR") => money(Math.round(Math.abs(Number(value) || 0) * 100), currency);

export const greeting = (hour = new Date().getHours()) => (hour < 5 ? "Up late?" : hour < 12 ? "Good morning." : hour < 17 ? "Good afternoon." : "Good evening.");

export function ago(date, now = Date.now()) {
  const sec = Math.max(0, (now - new Date(date).getTime()) / 1000);
  if (!Number.isFinite(sec)) return "";
  if (sec < 60) return "just now";
  if (sec < 3600) return `${Math.floor(sec / 60)}m ago`;
  if (sec < 86400) return `${Math.floor(sec / 3600)}h ago`;
  if (sec < 7 * 86400) return `${Math.floor(sec / 86400)}d ago`;
  return new Date(date).toLocaleDateString("en-IN", { day: "numeric", month: "short" });
}

/** The few facts worth saying out loud. `balances` is GET /balances/summary (major units). */
export function readBriefing({ groups, balances, runs } = {}) {
  const list = Array.isArray(groups) ? groups : [];
  const per = balances?.perGroup || {};
  const ranked = list.map((g) => ({ group: g, balance: Number(per[g._id]) || 0 }));
  return {
    groupCount: list.length,
    totalOwed: Number(balances?.totalOwed) || 0,
    totalOwe: Number(balances?.totalOwe) || 0,
    hasBalances: !!balances,
    youOwe: ranked.filter((x) => x.balance < -0.01).sort((a, b) => a.balance - b.balance),
    owedToYou: ranked.filter((x) => x.balance > 0.01).sort((a, b) => b.balance - a.balance),
    waiting: (Array.isArray(runs) ? runs : []).filter((r) => OPEN_STATES.includes(r.status)),
  };
}

/** One sentence that says where things stand, or null when there is nothing to say yet. */
export function standingLine(brief) {
  if (!brief?.hasBalances || !brief.groupCount) return null;
  const parts = [brief.totalOwed >= 0.01 && `${major(brief.totalOwed)} is owed to you`, brief.totalOwe >= 0.01 && `you owe ${major(brief.totalOwe)}`].filter(Boolean).join(" and ");
  return `You're in ${brief.groupCount} group${brief.groupCount === 1 ? "" : "s"}. ${parts ? `${parts[0].toUpperCase()}${parts.slice(1)}.` : "Everything is settled."}`;
}

/**
 * Up to three things to offer first: unfinished plans, then the biggest debt either way.
 * Each: { key, tone, title, hint, action, do } where `do` is
 *   { type: "run", runId } | { type: "settle", groupId } | { type: "draft", text }.
 */
export function forYouCards(brief, { ready = true } = {}) {
  if (!brief) return [];
  const [w] = brief.waiting, [owe] = brief.youOwe, [owed] = brief.owedToYou;
  return [
    w && { key: "waiting", tone: "wait", title: brief.waiting.length === 1 ? "One plan is waiting for you" : `${brief.waiting.length} plans are waiting for you`, hint: `“${w.message}”`, action: "Review it", do: { type: "run", runId: w._id } },
    owe && { key: "owe", tone: "owe", title: `Settle up in ${owe.group.name}`, hint: `You owe ${major(owe.balance, owe.group.settings?.currency)} there.`, action: "Show who to pay", do: { type: "settle", groupId: owe.group._id } },
    owed && { key: "owed", tone: "owed", title: `Collect in ${owed.group.name}`, hint: `${major(owed.balance, owed.group.settings?.currency)} is owed to you.`, action: "See who owes you", do: { type: "settle", groupId: owed.group._id } },
    ready && brief.groupCount === 0 && { key: "first", tone: "plain", title: "Create your first group", hint: "A trip, a flat or a team. Add people as you go.", action: "Start one", do: { type: "draft", text: "Create group Goa Trip with Aman and Priya, budget 40000" } },
  ].filter(Boolean).slice(0, 3);
}

export const isAnswerOnly = (run) => { const steps = run?.plan?.steps || []; return steps.length > 0 && steps.every((st) => READ_STEPS.includes(st.type)); };

// Where a run sits on the five-stage pipeline: `at` is the active stage, `tone` colours it.
export const STAGES = ["Understand", "Plan", "Review", "Execute", "Verify"];
export function stageFor(status) {
  switch (status) {
    case "planning": return { at: 1, tone: "active" };
    case "clarification_required": return { at: 1, tone: "warn" };
    case "waiting_approval": return { at: 2, tone: "active" };
    case "running": return { at: 3, tone: "active" };
    case "completed": return { at: 5, tone: "done" };
    case "partial_success": return { at: 3, tone: "warn" };
    case "failed": return { at: 3, tone: "bad" };
    case "rejected": case "cancelled": return { at: 2, tone: "bad" };
    default: return { at: 0, tone: "active" };
  }
}

/** The group a run's finished work lives in (so the app can offer to open it), or null. */
export function runGroupId(run) {
  const results = run?.results || [];
  if (!results.length || results.some((r) => r.deletedGroup)) return null;
  const hit = [...results].reverse().find((r) => r.groupId || /^\/groups\//.test(r.href || ""));
  const id = String(hit?.groupId || hit?.href?.match(/^\/groups\/([^/?#]+)/)?.[1] || (hit ? "" : results.some((r) => r.overall) ? "" : run.groupId || ""));
  return /^[\w-]+$/.test(id) ? id : null;
}

/**
 * After a run finishes: where to go, and the two or three things people usually do next.
 * Returns { groupId, chips } with chips { key, label, kind: "send" | "draft", text, groupId?, global? }.
 * Questions are sent straight away; anything that changes data only fills the box.
 */
export function nextActions(run) {
  const steps = run?.plan?.steps || [];
  const results = run?.results || [];
  const did = new Set(steps.filter((st) => results.some((r) => r.stepId === st.id && r.verified)).map((st) => st.type));
  const groupId = runGroupId(run);
  const owes = { key: "owes", label: "Who owes whom?", kind: "send", text: "Who owes whom? Show the simplest settle-up" };
  const recent = { key: "recent", label: "Recent expenses", kind: "send", text: "List the last 10 expenses" };
  const total = { key: "total", label: "My total balance", kind: "send", text: "What's my total balance across all groups?", global: true };
  const bill = (label = "Add a bill") => ({ key: "bill", label, kind: "draft", text: DRAFT_BILL });
  const chips = [];
  if (did.has("delete_group")) chips.push(total);
  if (did.has("create_group")) {
    chips.push(bill("Add the first bill"));
    if (!did.has("add_members")) chips.push({ key: "people", label: "Add people", kind: "draft", text: "Add  to {group}" });
    if (!did.has("set_group_budget")) chips.push({ key: "budget", label: "Set a budget", kind: "draft", text: "Set a budget of 25000 for {group}" });
  }
  if (did.has("create_expense")) chips.push(owes, bill("Add another bill"), recent);
  if (did.has("add_members")) chips.push(bill(), owes);
  if (did.has("set_group_budget") && !did.has("monitor_budget")) chips.push({ key: "alert", label: "Turn on budget alerts", kind: "draft", text: "Alert me when {group} crosses 80% of its budget" });
  if (did.has("set_group_budget") || did.has("monitor_budget")) chips.push({ key: "check", label: "Budget check", kind: "send", text: "How much of the {group} budget have we used?" });
  if (did.has("delete_expense")) chips.push(owes, recent);
  if (did.has("complete_group")) { if (!did.has("send_statement")) chips.push({ key: "statement", label: "Email the statement", kind: "draft", text: "Email everyone the final statement" }); chips.push(total); }
  if (did.has("send_statement")) chips.push(total);
  if (did.has("read_summary")) chips.push(recent, bill());
  if (did.has("list_expenses")) chips.push(owes, bill());
  if (did.has("read_overall")) {
    const worst = (results.find((r) => r.overall)?.overall?.groups || []).find((g) => g.balanceMinor < 0);
    if (worst) chips.push({ key: "pay", label: `Who to pay in ${worst.name}`, kind: "send", text: owes.text, groupId: String(worst.groupId) });
    chips.push(bill());
  }
  if (!chips.length) chips.push(...(groupId ? [owes] : []), total, bill());
  // A question about "this group" only makes sense when there is a group to ask it in.
  const seen = new Set();
  const usable = (c) => (groupId || c.global || c.groupId || c.kind === "draft") && !seen.has(c.key) && !!seen.add(c.key);
  return { groupId, chips: chips.filter(usable).slice(0, 3) };
}
