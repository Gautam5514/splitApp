// A saved expense opened from the group: view, correct, delete.
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react-native";
import ExpenseSheet from "../group/ExpenseSheet";

const mockPatch = jest.fn();
const mockDelete = jest.fn();
const mockAlert = jest.fn();
jest.mock("@/lib/api", () => ({ api: { patch: (...a) => mockPatch(...a), delete: (...a) => mockDelete(...a) } }));
jest.mock("@/lib/alert", () => ({ Alert: { alert: (...a) => mockAlert(...a) } }));
jest.mock("lucide-react-native", () => new Proxy({}, { get: (_t, n) => (n === "__esModule" ? false : () => null) }));
jest.mock("@/components/ui/BottomSheet", () => {
  const { View } = require("react-native");
  return ({ children, header }) => <View>{header}{children}</View>;
});
jest.mock("@/components/ui/Typography", () => ({ Text: require("react-native").Text }));
jest.mock("@/components/ui/Design", () => {
  const RN = require("react-native");
  return {
    useDesign: () => ({ colors: {}, t: {} }),
    PillInput: ({ icon, ...p }) => <RN.TextInput {...p} />,
    PillButton: ({ label, onPress, disabled }) => <RN.TouchableOpacity accessibilityLabel={label} disabled={disabled} onPress={onPress}><RN.Text>{label}</RN.Text></RN.TouchableOpacity>,
  };
});

const group = { _id: "g1", groupType: "trip", settings: { currency: "INR" } };
const expense = {
  _id: "e1", description: "Dinner", amount: 9000, category: "food", notes: "", splitType: "equal",
  paidBy: { _id: "me", name: "Asha" },
  splits: [{ userId: { _id: "me", name: "Asha" }, share: 4500 }, { userId: { _id: "b", name: "Bela" }, share: 4500 }],
};
const open = async (over = {}, props = {}) => {
  const onClose = jest.fn(); const onChanged = jest.fn();
  await render(<ExpenseSheet expense={{ ...expense, ...over }} group={group} currency="INR" userId="me" onClose={onClose} onChanged={onChanged} {...props} />);
  return { onClose, onChanged };
};
const press = async (label) => { await fireEvent.press(screen.getByLabelText(label)); };
const type = async (label, v) => { await fireEvent.changeText(screen.getByLabelText(label), v); };

beforeEach(() => { jest.clearAllMocks(); mockPatch.mockImplementation(async (_u, body) => ({ data: body })); mockDelete.mockResolvedValue({ data: {} }); });
afterEach(async () => { await cleanup(); });

test("the payer fixes a mistyped amount; only that is sent", async () => {
  const { onClose, onChanged } = await open();
  await press("Edit");
  await type("Amount", "900");
  expect(screen.getByText(/Everyone's share and balance will change/)).toBeTruthy();
  await press("Save");
  expect(screen.getByText("Are you sure? INR 9,000.00 will change to INR 900.00.")).toBeTruthy();
  expect(mockPatch).not.toHaveBeenCalled();
  await press("Yes, save");
  await waitFor(() => expect(onClose).toHaveBeenCalled());
  expect(mockPatch).toHaveBeenCalledWith("/expenses/e1", { amount: "900" });
  expect(onChanged).toHaveBeenCalled();
});

test("a bill paid in another currency is edited in that currency", async () => {
  await open({ amount: 30000, fx: { originalCurrency: "THB", groupCurrency: "INR", originalAmountMinor: "1200000", originalMinorUnit: 2, rate: "2.5", source: "manual_rate" } });
  await press("Edit");
  expect(screen.getByLabelText("Amount").props.value).toBe("12000");
  await type("Amount", "1200");
  await press("Save");
  await press("Yes, save");
  await waitFor(() => expect(mockPatch).toHaveBeenCalledWith("/expenses/e1", { originalAmount: "1200" }));
});

test("nothing changed: closes without a request; a bad amount is not sent", async () => {
  const { onClose } = await open();
  await press("Edit");
  await type("Amount", "");
  await press("Save");
  expect(screen.getByText("Enter the amount.")).toBeTruthy();
  await type("Amount", "9000");
  await press("Save");
  expect(onClose).toHaveBeenCalled();
  expect(mockPatch).not.toHaveBeenCalled();
});

test("offline or refused: stays open with the reason", async () => {
  const { onClose } = await open();
  await press("Edit");
  await type("Amount", "900");
  mockPatch.mockRejectedValueOnce(new Error("Network Error"));
  await press("Save");
  await press("Yes, save");
  await waitFor(() => expect(screen.getByText(/Check your internet/)).toBeTruthy());
  mockPatch.mockRejectedValueOnce({ response: { status: 409, data: { field: "amount", code: "MEMBER_LEFT", message: "Someone in this split has left." } } });
  await press("Save");
  await press("Yes, save");
  await waitFor(() => expect(screen.getByText("Someone in this split has left.")).toBeTruthy());
  expect(onClose).not.toHaveBeenCalled();
});

test("delete asks first", async () => {
  const { onClose, onChanged } = await open();
  await press("Delete");
  expect(mockDelete).not.toHaveBeenCalled();
  await press("Yes, delete");
  await waitFor(() => expect(onClose).toHaveBeenCalled());
  expect(mockDelete).toHaveBeenCalledWith("/expenses/e1");
  expect(onChanged).toHaveBeenCalled();
});

test.each([
  ["someone else's bill", {}, { userId: "b" }],
  ["a settle-up", { isSettlement: true, description: "Settlement (Cash)" }, {}],
  ["a completed group", {}, { group: { ...group, isCompleted: true } }],
])("%s is view only", async (_n, over, props) => {
  await open(over, props);
  expect(screen.queryByLabelText("Edit")).toBeNull();
  expect(screen.queryByLabelText("Delete")).toBeNull();
});

test("an itemized bill can be renamed but not re-priced", async () => {
  await open({ splitType: "itemized" });
  await press("Edit");
  expect(screen.queryByLabelText("Amount")).toBeNull();
  await type("Description", "Pizza");
  await press("Save");
  await press("Yes, save");
  await waitFor(() => expect(mockPatch).toHaveBeenCalledWith("/expenses/e1", { description: "Pizza" }));
});

test("going back or typing again cancels the confirmation", async () => {
  await open();
  await press("Edit");
  await type("Amount", "900");
  await press("Save");
  await press("Go back");
  await press("Save");
  await type("Amount", "90");
  expect(screen.queryByLabelText("Yes, save")).toBeNull();
  expect(mockPatch).not.toHaveBeenCalled();
});

test("an old server that ignores the amount is not reported as saved", async () => {
  const { onClose } = await open();
  await press("Edit");
  await type("Amount", "900");
  await type("Description", "Lunch");
  mockPatch.mockResolvedValueOnce({ data: { amount: 9000, description: "Lunch" } });
  await press("Save");
  await press("Yes, save");
  await waitFor(() => expect(screen.getByText(/new amount wasn't saved/)).toBeTruthy());
  expect(onClose).not.toHaveBeenCalled();
});
