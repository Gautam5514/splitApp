// The offline screens and the stay-signed-in rule, with the real queue logic
// on an in-memory store.
const mockNet = { online: false };
jest.mock("@react-native-community/netinfo", () => ({
  fetch: jest.fn(async () => ({ isConnected: mockNet.online })),
  addEventListener: jest.fn((fn) => { fn({ isConnected: mockNet.online }); return () => {}; }),
}));
jest.mock("@/lib/offline/database", () => {
  const rows = new Map();
  const cache = new Map();
  return {
    __rows: rows,
    store: {
      get: async (id) => rows.get(id)?.item || null,
      insert: async (item, receipt) => { rows.set(item.clientId, { item, receipt }); },
      list: async (owner) => [...rows.values()].map((r) => r.item).filter((i) => i.owner === owner),
      update: async (id, patch) => { const r = rows.get(id); if (r) r.item = { ...r.item, ...patch }; return r?.item || null; },
      receipt: async (id) => rows.get(id)?.receipt || null,
      replace: async (old, item, receipt) => { rows.delete(old); rows.set(item.clientId, { item, receipt }); },
      remove: async (id) => { rows.delete(id); },
      removeAll: async () => rows.clear(),
      cacheGet: async (o, k) => cache.get(`${o}/${k}`) ?? null,
      cacheSet: async (o, k, v) => { cache.set(`${o}/${k}`, v); },
      cacheClear: async () => cache.clear(),
    },
  };
});
jest.mock("@/lib/api", () => ({ api: { post: jest.fn(), get: jest.fn(async () => ({ data: {} })) }, setAuthToken: jest.fn() }));
const mockAuth = { currentUser: { uid: "alice", getIdToken: jest.fn(async () => "t") } };
jest.mock("@/lib/firebaseClient", () => ({ auth: mockAuth }));
jest.mock("@/lib/socket", () => ({ __esModule: true, default: { on: jest.fn(), off: jest.fn() }, connectSocket: jest.fn() }));
jest.mock("@/lib/pushNotifications", () => ({ unregisterStoredPushToken: jest.fn(async () => {}) }));
let mockTokenListener;
jest.mock("firebase/auth", () => ({ onIdTokenChanged: jest.fn((_a, fn) => { mockTokenListener = fn; return () => {}; }), signOut: jest.fn() }));
const mockSecure = new Map();
jest.mock("expo-secure-store", () => ({
  getItemAsync: jest.fn(async (k) => mockSecure.get(k) ?? null),
  setItemAsync: jest.fn(async (k, v) => { mockSecure.set(k, v); }),
  deleteItemAsync: jest.fn(async (k) => { mockSecure.delete(k); }),
}));
jest.mock("@react-native-async-storage/async-storage", () => ({ getItem: jest.fn(async () => null), multiRemove: jest.fn(async () => {}) }));
jest.mock("react-native-safe-area-context", () => ({ useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }) }));
jest.mock("expo-image-picker", () => ({ MediaTypeOptions: { Images: "Images" }, launchImageLibraryAsync: jest.fn() }));
jest.mock("expo-router", () => ({ router: {} }));
jest.mock("@/lib/alert", () => ({ Alert: { alert: jest.fn() } }));

const TR = require("react-test-renderer");
const React = require("react");
const { Text: RNText, TextInput } = require("react-native");
const { api } = require("@/lib/api");
const { Alert } = require("@/lib/alert");
const { outbox } = require("@/lib/offline");
const rows = require("@/lib/offline/database").__rows;
const { ThemeProvider } = require("@/context/ThemeContext");

const group = { _id: "g1", name: "Goa", settings: { currency: "INR" }, members: ["u1", "u2", "u3", "u4"].map((_id) => ({ _id, name: _id })) };
const tick = (ms = 10) => TR.act(async () => { await new Promise((r) => setTimeout(r, ms)); });
const mount = async (element) => {
  let tree;
  await TR.act(async () => { tree = TR.create(React.createElement(ThemeProvider, null, element)); });
  await tick();
  return tree;
};
const flat = (c) => (Array.isArray(c) ? c.map(flat).join("") : typeof c === "string" || typeof c === "number" ? String(c) : "");
const text = (tree) => tree.root.findAllByType(RNText).map((n) => flat(n.props.children)).join(" | ");
const button = (tree, label) => tree.root.findAll((n) => n.props.accessibilityLabel === label && typeof n.props.onPress === "function")[0];

beforeEach(() => { rows.clear(); mockNet.online = false; api.post.mockReset(); Alert.alert.mockClear(); });

const openForm = async (props = {}) => {
  const AddExpenseModal = require("../AddExpenseModal").default;
  const onClose = jest.fn();
  const onSuccess = jest.fn();
  const tree = await mount(React.createElement(AddExpenseModal, { group, onClose, onSuccess, ...props }));
  return { tree, onClose, onSuccess };
};
const fill = async (tree, description, amount) => {
  const inputs = tree.root.findAllByType(TextInput);
  await TR.act(async () => { inputs[0].props.onChangeText(description); inputs[1].props.onChangeText(amount); });
};

test("adding offline saves on the phone, closes the form and says so", async () => {
  const { tree, onClose, onSuccess } = await openForm();
  expect(text(tree)).toContain("Offline · will sync later");
  await fill(tree, "Dinner", "900");
  await TR.act(async () => { button(tree, "Add expense").props.onPress(); });
  await tick(400);
  expect(api.post).not.toHaveBeenCalled();
  expect(onSuccess).toHaveBeenCalled();
  expect(onClose).toHaveBeenCalled();
  const [saved] = await outbox.list();
  expect(saved.payload).toMatchObject({ description: "Dinner", amount: 900, participants: ["u1", "u2", "u3", "u4"] });
  expect(Alert.alert).toHaveBeenCalledWith("Saved on this phone", "It will sync automatically when you're back online.");
});

test("a refusal while online stays on the form and leaves nothing queued", async () => {
  mockNet.online = true;
  api.post.mockRejectedValue(Object.assign(new Error("400"), { response: { status: 400, data: { field: "amount", message: "Amount exceeds the limit." } } }));
  const { tree, onClose } = await openForm();
  await fill(tree, "Dinner", "900");
  await TR.act(async () => { button(tree, "Add expense").props.onPress(); });
  await tick();
  expect(onClose).not.toHaveBeenCalled();
  expect(text(tree)).toContain("Amount exceeds the limit.");
  expect(await outbox.list()).toEqual([]);
});

test("editing a waiting expense fills the form and replaces it, keeping when it happened", async () => {
  const first = await openForm();
  await fill(first.tree, "Dinner", "900");
  await TR.act(async () => { button(first.tree, "Add expense").props.onPress(); });
  await tick();
  const [item] = await outbox.list();
  const { tree } = await openForm({ editing: item });
  expect(text(tree)).toContain("Edit expense");
  expect(tree.root.findAllByType(TextInput).map((i) => i.props.value)).toEqual(["Dinner", "900"]);
  await fill(tree, "Dinner and dessert", "1000");
  await TR.act(async () => { button(tree, "Save").props.onPress(); });
  await tick();
  const list = await outbox.list();
  expect(list).toHaveLength(1);
  expect(list[0].payload).toMatchObject({ description: "Dinner and dessert", amount: 1000, spentAt: item.payload.spentAt });
});

test("the waiting list shows each expense, why one is held, and offers only safe actions", async () => {
  const PendingExpenses = require("../offline/PendingExpenses").default;
  const base = { owner: "alice", groupId: "g1", groupName: "Goa", currency: "INR", attempts: 0, maybeSent: false, error: null };
  const row = (clientId, extra) => rows.set(clientId, { item: { ...base, clientId, createdAt: 1, status: "waiting", payload: { description: clientId, amount: 100, spentAt: "2026-01-05T10:00:00.000Z" }, ...extra } });
  row("Taxi", {});
  row("Hotel", { status: "held", error: { message: "u4 is no longer in this group." } });
  row("Snacks", { maybeSent: true });
  const onEdit = jest.fn();
  const tree = await mount(React.createElement(PendingExpenses, { groupId: "g1", onEdit, knownIds: new Set() }));
  const shown = text(tree);
  for (const s of ["Not synced yet", "Taxi", "Hotel", "Snacks", "Waiting for internet", "u4 is no longer in this group."]) expect(shown).toContain(s);
  // Tapping a row offers what can be done with that expense.
  const choices = async (description) => {
    const row = tree.root.findAll((n) => n.props.accessibilityLabel?.startsWith(`${description},`) && typeof n.props.onPress === "function")[0];
    await TR.act(async () => { row.props.onPress(); });
    return Alert.alert.mock.calls.at(-1)[2];
  };
  const names = (buttons) => buttons.map((b) => b.text);
  expect(names(await choices("Taxi"))).toEqual(["Edit", "Delete", "Cancel"]);
  expect(names(await choices("Hotel"))).toEqual(["Try again", "Edit", "Delete", "Cancel"]);
  expect(names(await choices("Snacks"))).toEqual(["Delete", "Cancel"]); // the server may already have it
  const taxi = await choices("Taxi");
  await TR.act(async () => { taxi.find((b) => b.text === "Edit").onPress(); });
  expect(onEdit).toHaveBeenCalledWith(expect.objectContaining({ clientId: "Taxi" }));
  // Deleting asks again before anything is removed.
  await TR.act(async () => { taxi.find((b) => b.text === "Delete").onPress(); });
  expect(Alert.alert.mock.calls.at(-1)[0]).toBe("Delete this expense?");
  expect(rows.has("Taxi")).toBe(true);
  await TR.act(async () => { tree.unmount(); });
  // One the server's list already contains is not shown twice.
  const again = await mount(React.createElement(PendingExpenses, { groupId: "g1", onEdit, knownIds: new Set(["Taxi"]) }));
  expect(text(again)).not.toContain("Taxi");
});

describe("staying signed in", () => {
  const start = async () => {
    const { AuthProvider, useAuth } = require("@/context/AuthContext");
    const seen = {};
    const Probe = () => { Object.assign(seen, useAuth()); return null; };
    await TR.act(async () => { TR.create(React.createElement(AuthProvider, null, React.createElement(Probe))); });
    return seen;
  };
  const failing = (code) => ({ uid: "alice", getIdToken: async () => { throw Object.assign(new Error(code), { code }); } });

  beforeAll(() => { jest.spyOn(console, "warn").mockImplementation(() => {}); });

  test("no internet at start-up keeps the user signed in", async () => {
    mockSecure.set("token", "old-token");
    const auth = await start();
    await TR.act(async () => { await mockTokenListener(failing("auth/network-request-failed")); });
    expect(auth.token).toBe("old-token");
    expect(auth.loading).toBe(false);
    expect(mockSecure.get("token")).toBe("old-token");
  });

  test("an account that is no longer valid is signed out", async () => {
    mockSecure.set("token", "old-token");
    const auth = await start();
    await TR.act(async () => { await mockTokenListener(failing("auth/user-disabled")); });
    expect(auth.token).toBeNull();
    expect(mockSecure.has("token")).toBe(false);
  });
});

// ── Paid in another currency ────────────────────────────────────────────────
const { todayIn } = require("@/lib/fx");
const trip = { ...group, groupType: "trip", settings: { currency: "INR", defaultExpenseCurrency: "THB", tripTimezone: "Asia/Bangkok" } };
const quoteFor = (body, extra = {}) => ({
  quoteId: "q1", originalCurrency: "THB", groupCurrency: "INR", originalAmount: "1200.00", groupAmount: "3000.00",
  rate: "2.5", source: "frankfurter", requestedDate: body.date, effectiveDate: body.date, rateAgeDays: 0, needsConfirmation: false, ...extra,
});

test("offline, a THB bill needs the amount charged (or a rate) and queues it as an override", async () => {
  const { tree } = await openForm({ group: trip });
  expect(text(tree)).toContain("Paid in THB");
  await fill(tree, "Dinner", "1200");
  // No "today's rate" offline: amount charged is pre-selected.
  await TR.act(async () => { tree.root.findAllByType(TextInput)[2].props.onChangeText("3048"); });
  expect(text(tree)).toContain("THB 1,200.00 ≈ INR 3,048.00");
  await TR.act(async () => { button(tree, "Add expense").props.onPress(); });
  await tick(400);
  const [saved] = await outbox.list();
  expect(saved.payload).toMatchObject({
    amount: 3048,
    fx: { amount: "1200", currency: "THB", date: todayIn("Asia/Bangkok"), override: { type: "actual_debit", groupAmount: "3048" } },
  });
  expect(api.post).not.toHaveBeenCalled();
});

test("whole-number currencies refuse decimals before anything is sent", async () => {
  const { tree } = await openForm({ group: { ...trip, settings: { ...trip.settings, defaultExpenseCurrency: "JPY" } } });
  await fill(tree, "Ramen", "1200.5");
  expect(tree.root.findAllByType(TextInput)[1].props.value).toBe("12005");
});

test("online: previews with the server, posts the quote, and re-previews instead of saving a changed amount", async () => {
  mockNet.online = true;
  let expensePosts = 0;
  api.post.mockImplementation(async (url, body) => {
    if (url.endsWith("/fx/quote")) return { data: quoteFor(body, expensePosts ? { groupAmount: "3100.00", quoteId: "q2" } : {}) };
    expensePosts += 1;
    if (expensePosts === 1) {
      throw Object.assign(new Error("409"), { response: { status: 409, data: { code: "QUOTE_EXPIRED", message: "That rate preview expired." } } });
    }
    return { data: { _id: "e1", ...body } };
  });
  const { tree, onClose } = await openForm({ group: trip });
  await fill(tree, "Dinner", "1200");
  await tick(600);
  expect(api.post).toHaveBeenCalledWith("/groups/g1/fx/quote", { amount: "1200", currency: "THB", date: todayIn("Asia/Bangkok") });
  expect(text(tree)).toContain("THB 1,200.00 ≈ INR 3,000.00");
  expect(text(tree)).toContain("Reference rate");

  await TR.act(async () => { button(tree, "Add expense").props.onPress(); });
  await tick(700);
  // Refused: still on the form, new numbers shown, nothing saved or queued.
  expect(onClose).not.toHaveBeenCalled();
  expect(text(tree)).toContain("THB 1,200.00 ≈ INR 3,100.00");
  expect(await outbox.list()).toEqual([]);

  await TR.act(async () => { button(tree, "Add expense").props.onPress(); });
  await tick(400);
  const sent = api.post.mock.calls.filter(([url]) => url === "/expenses").at(-1)[1];
  expect(sent.fx).toEqual({ amount: "1200", currency: "THB", date: todayIn("Asia/Bangkok"), quoteId: "q2" });
  expect(onClose).toHaveBeenCalled();
});

test("an INR bill in an INR trip makes no rate calls", async () => {
  mockNet.online = true;
  api.post.mockResolvedValue({ data: { _id: "e2" } });
  const { tree } = await openForm({ group: { ...trip, settings: { currency: "INR" } } });
  await fill(tree, "Cab", "450");
  await tick(600);
  await TR.act(async () => { button(tree, "Add expense").props.onPress(); });
  await tick(400);
  expect(api.post.mock.calls.map(([url]) => url)).toEqual(["/expenses"]);
  expect(api.post.mock.calls[0][1].fx).toBeUndefined();
  expect(api.post.mock.calls[0][1].amount).toBe(450);
});
