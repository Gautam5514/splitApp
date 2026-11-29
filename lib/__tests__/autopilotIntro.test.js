// The Autopilot opening plays once per user every 24 hours.
const mockStore = new Map();
jest.mock("@react-native-async-storage/async-storage", () => ({
    getItem: jest.fn(async (k) => (mockStore.has(k) ? mockStore.get(k) : null)),
    setItem: jest.fn(async (k, v) => { mockStore.set(k, v); }),
}));
const AsyncStorage = require("@react-native-async-storage/async-storage");
const { claimIntro, introDue, INTRO_EVERY_MS } = require("@/lib/autopilotIntro");

const T0 = 1_800_000_000_000;
beforeEach(() => { mockStore.clear(); jest.clearAllMocks(); });

test("due when never seen, unreadable, or 24 hours have passed", () => {
    expect(introDue(null, T0)).toBe(true);
    expect(introDue("garbage", T0)).toBe(true);
    expect(introDue(String(T0 - INTRO_EVERY_MS), T0)).toBe(true);
    expect(introDue(String(T0 - INTRO_EVERY_MS + 1), T0)).toBe(false);
    expect(introDue(String(T0 - 60_000), T0)).toBe(false);
});

test("first open of the day plays; the second, fourth, tenth do not; tomorrow it plays again", async () => {
    expect(await claimIntro("u1", T0)).toBe(true);
    expect(await claimIntro("u1", T0 + 5 * 60_000)).toBe(false);
    expect(await claimIntro("u1", T0 + 23 * 3_600_000)).toBe(false);
    expect(await claimIntro("u1", T0 + INTRO_EVERY_MS)).toBe(true);
    // The 24 hours count from the last time it actually played.
    expect(await claimIntro("u1", T0 + INTRO_EVERY_MS + 3_600_000)).toBe(false);
});

test("the limit is per user on a shared phone", async () => {
    expect(await claimIntro("u1", T0)).toBe(true);
    expect(await claimIntro("u2", T0 + 1000)).toBe(true);
    expect(await claimIntro("u1", T0 + 2000)).toBe(false);
});

test("if storage fails it never replays on every open", async () => {
    AsyncStorage.getItem.mockRejectedValueOnce(new Error("disk"));
    expect(await claimIntro("u1", T0)).toBe(false);
    AsyncStorage.setItem.mockRejectedValueOnce(new Error("disk"));
    expect(await claimIntro("u1", T0)).toBe(false);
});
