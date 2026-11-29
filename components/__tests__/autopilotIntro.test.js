// The Autopilot opening overlay: shown on the first open of the day, wordless,
// and absent on later opens or when Reduce Motion is on.
const mockStore = new Map();
jest.mock("@react-native-async-storage/async-storage", () => ({
    getItem: jest.fn(async (k) => (mockStore.has(k) ? mockStore.get(k) : null)),
    setItem: jest.fn(async (k, v) => { mockStore.set(k, v); }),
}));
jest.mock("@/lib/firebaseClient", () => ({ auth: { currentUser: { uid: "u1" } } }));
jest.mock("expo-blur", () => { const { View } = require("react-native"); return { BlurView: View }; });

const React = require("react");
const TR = require("react-test-renderer");
const { AccessibilityInfo } = require("react-native");
const Intro = require("@/components/autopilot/AutopilotIntro").default;

let tree;
const flush = (ms = 30) => TR.act(async () => { await new Promise((r) => setTimeout(r, ms)); });
const overlay = () => tree.root.findAll((n) => typeof n.props?.accessibilityLabel === "string" && n.props.accessibilityLabel.startsWith("Opening Autopilot") && n.props.onPress);
const mount = async () => { await TR.act(async () => { tree = TR.create(<Intro />); }); await flush(); };
const unmount = () => { if (tree) TR.act(() => tree.unmount()); tree = null; };

beforeEach(() => { mockStore.clear(); jest.spyOn(AccessibilityInfo, "isReduceMotionEnabled").mockResolvedValue(false); });
afterEach(() => { unmount(); jest.restoreAllMocks(); });

test("first open of the day shows a wordless blur; opening again the same day shows nothing", async () => {
    await mount();
    expect(overlay().length).toBeGreaterThan(0);
    expect(tree.root.findAll((n) => typeof n.children?.[0] === "string")).toHaveLength(0); // nothing to read
    unmount();

    await mount();
    expect(overlay()).toHaveLength(0);
});

test("it clears by itself after a moment", async () => {
    await mount();
    expect(overlay().length).toBeGreaterThan(0);
    await flush(2600);
    expect(overlay()).toHaveLength(0);
});

test("Reduce Motion: never shown, and the day's first open is not used up", async () => {
    AccessibilityInfo.isReduceMotionEnabled.mockResolvedValue(true);
    await mount();
    expect(overlay()).toHaveLength(0);
    expect(mockStore.size).toBe(0);
});
