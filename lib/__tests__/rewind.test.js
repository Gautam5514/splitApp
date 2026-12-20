// Rewind in the app: handing the numbers to the story page, and sending the picture
// to WhatsApp Status, Instagram Story or any other app with the link.
const mockShare = {
  Social: { WHATSAPP: "whatsapp", INSTAGRAM: "instagram", INSTAGRAM_STORIES: "instagramstories" },
  open: jest.fn(async () => ({ success: true })), shareSingle: jest.fn(async () => ({ success: true })),
  isPackageInstalled: jest.fn(async () => ({ isInstalled: true })),
};
jest.mock("react-native-share", () => ({ __esModule: true, default: mockShare }));
const mockCopy = jest.fn(async () => true);
jest.mock("expo-clipboard", () => ({ setStringAsync: (...a) => mockCopy(...a) }));
jest.mock("@react-native-async-storage/async-storage", () => ({ getItem: jest.fn(async () => null), setItem: jest.fn(async () => {}) }));
const mockGet = jest.fn();
jest.mock("@/lib/api", () => ({ api: { get: (...a) => mockGet(...a) } }));
jest.mock("@/context/AuthContext", () => ({ useAuth: () => ({ token: "t", loading: false }) }));
const mockRouter = { push: jest.fn(), replace: jest.fn(), back: jest.fn(), canGoBack: jest.fn(() => true) };
jest.mock("expo-router", () => ({ router: mockRouter }));
jest.mock("react-native-safe-area-context", () => ({ useSafeAreaInsets: () => ({ top: 40, bottom: 20, left: 0, right: 0 }) }));
const mockInject = jest.fn();
let mockWeb;
jest.mock("react-native-webview", () => {
  const React = require("react");
  return { WebView: React.forwardRef((props, ref) => { mockWeb = props; React.useImperativeHandle(ref, () => ({ injectJavaScript: mockInject })); return null; }) };
});

const { Platform } = require("react-native");
const React = require("react");
const TR = require("react-test-renderer");
const picture = { year: 2026, title: "Trip Captain", link: "https://splitease.tech/app", png: "data:image/png;base64,AAAA" };

beforeEach(() => { jest.clearAllMocks(); Platform.OS = "android"; mockShare.isPackageInstalled.mockResolvedValue({ isInstalled: true }); mockShare.shareSingle.mockResolvedValue({ success: true }); });

describe("sharing", () => {
  const { shareRewind, isPlayerUrl, PLAYER_URL } = require("@/lib/rewind");
  test("WhatsApp gets the picture with the link in the caption", async () => {
    await shareRewind(picture, "whatsapp");
    expect(mockShare.shareSingle).toHaveBeenCalledWith(expect.objectContaining({ social: "whatsapp", url: picture.png, message: expect.stringContaining(picture.link) }));
    expect(mockCopy).toHaveBeenCalledWith(picture.link);
  });
  test("Instagram gets the picture, and the link is copied for the Link sticker", async () => {
    await shareRewind(picture, "instagram");
    expect(mockShare.shareSingle).toHaveBeenCalledWith(expect.objectContaining({ social: "instagram", url: picture.png }));
    expect(mockCopy).toHaveBeenCalledWith(picture.link);
  });
  test("an app that isn't there, or refuses, leads to the phone's share menu", async () => {
    mockShare.isPackageInstalled.mockResolvedValue({ isInstalled: false });
    await shareRewind(picture, "whatsapp");
    expect(mockShare.shareSingle).not.toHaveBeenCalled();
    mockShare.isPackageInstalled.mockResolvedValue({ isInstalled: true });
    mockShare.shareSingle.mockRejectedValue(new Error("boom"));
    await shareRewind(picture, "instagram");
    expect(mockShare.open).toHaveBeenCalledTimes(2);
  });
  test("iPhone and More apps use the phone's share menu; backing out is not an error", async () => {
    mockShare.open.mockResolvedValue({ success: false, dismissedAction: true });
    expect(await shareRewind(picture, "more")).toBe(false);
    Platform.OS = "ios";
    expect(await shareRewind(picture, "whatsapp")).toBe(false);
    expect(mockShare.open.mock.calls[1][0].message).toContain(picture.link);
  });
  test("only the story page itself may talk to the app", () => {
    expect(isPlayerUrl(`${PLAYER_URL}?v=2`)).toBe(true);
    for (const bad of ["https://evil.example/rewind/player.html", `${PLAYER_URL}/x`, "https://splitease.tech/login", "", undefined]) expect(isPlayerUrl(bad)).toBe(false);
  });
});

describe("the screen", () => {
  const { PLAYER_URL } = require("@/lib/rewind");
  const { ThemeProvider } = require("@/context/ThemeContext");
  const say = (data, url = PLAYER_URL) => TR.act(async () => mockWeb.onMessage({ nativeEvent: { url, data: JSON.stringify(data) } }));
  const open = async (review) => {
    mockWeb = null;
    if (review instanceof Error) mockGet.mockRejectedValueOnce(review); else mockGet.mockResolvedValueOnce({ data: review });
    const Screen = require("../../app/rewind").default;
    let tree;
    await TR.act(async () => { tree = TR.create(React.createElement(ThemeProvider, null, React.createElement(Screen))); });
    return tree;
  };
  const words = (tree) => JSON.stringify(tree.toJSON());

  test("hands the numbers over once the page is ready, then closes and shares on request", async () => {
    const tree = await open({ open: true, eligible: true, year: 2026, name: "</script>'\"" });
    expect(mockInject).not.toHaveBeenCalled();
    await say({ type: "rewind:ready" });
    expect(mockInject).toHaveBeenCalledTimes(1);
    let given;
    new Function("rewindLoad", mockInject.mock.calls[0][0])((d, room) => { given = [d, room]; });
    expect(given).toEqual([{ open: true, eligible: true, year: 2026, name: "</script>'\"" }, { top: 40, bottom: 20 }]);
    await say({ type: "rewind:share", ...picture });
    expect(words(tree)).toContain("WhatsApp Status");
    await say({ type: "rewind:close" });
    expect(mockRouter.back).toHaveBeenCalledTimes(1);
    TR.act(() => tree.unmount());
  });
  test("starts on Android, which reports only the site's origin with a message", async () => {
    const tree = await open({ open: true, eligible: true, year: 2026 });
    await say({ type: "rewind:ready" }, "https://splitease.tech");
    expect(mockInject).toHaveBeenCalledTimes(1);
    expect(words(tree)).not.toContain("Rewinding your year");
    await say({ type: "rewind:close" }, "https://splitease.tech");
    expect(mockRouter.back).toHaveBeenCalledTimes(1);
    TR.act(() => tree.unmount());
  });
  test("ignores messages from any other page", async () => {
    const tree = await open({ open: true, eligible: true, year: 2026 });
    for (const bad of ["https://evil.example/", "https://evil.example", "https://splitease.tech.evil.example", "null", ""]) await say({ type: "rewind:ready" }, bad);
    expect(mockInject).not.toHaveBeenCalled();
    TR.act(() => tree.unmount());
  });
  test("after 1 January an old link just goes Home", async () => {
    const tree = await open({ open: false, eligible: true, year: 2026 });
    expect(mockRouter.replace).toHaveBeenCalledWith("/(tabs)/home");
    await say({ type: "rewind:ready" });
    expect(mockInject).not.toHaveBeenCalled(); // the story never gets the numbers
    TR.act(() => tree.unmount());
  });
  test("too few bills and a failed load both say so", async () => {
    const few = await open({ open: true, eligible: false, minBills: 5 });
    expect(words(few)).toContain("Not enough bills yet");
    const broken = await open(new Error("offline"));
    expect(words(broken)).toContain("Try again");
    TR.act(() => { few.unmount(); broken.unmount(); });
  });
});
