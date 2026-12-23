// In Black mode the main colour is white, so whatever sits on it must be dark.
import React from "react";
import { StyleSheet, Switch } from "react-native";
import TR from "react-test-renderer";
let mockMode;
jest.mock("@react-native-async-storage/async-storage", () => ({ getItem: jest.fn(async (k) => (k === "user-theme" ? mockMode : null)), setItem: jest.fn(), removeItem: jest.fn(), multiRemove: jest.fn(async () => {}) }));
const { ThemeProvider } = require("@/context/ThemeContext");
const { PremiumAlertProvider, showAlert } = require("../ui/PremiumAlert");
const AppSwitch = require("../ui/AppSwitch").default;
const { Colors } = require("@/constants/theme");

describe.each(["light", "dark"])("%s mode", (mode) => {
  let tree;
  beforeEach(async () => {
    mockMode = mode;
    await TR.act(async () => { tree = TR.create(<ThemeProvider><PremiumAlertProvider><AppSwitch value /><AppSwitch value={false} /></PremiumAlertProvider></ThemeProvider>); });
  });
  afterEach(() => TR.act(() => tree.unmount()));

  test("the alert's main button can be read", async () => {
    await TR.act(async () => { showAlert("Error", "Something broke", [{ text: "Retry" }]); });
    const label = tree.root.findAll((n) => n.type === "Text" && n.props.children === "Retry")[0];
    expect(StyleSheet.flatten(label.props.style).color).toBe(Colors[mode].onPrimary);
  });
  test("a switch's thumb never matches its track", () => {
    const [on, off] = tree.root.findAllByType(Switch).map((s) => s.props);
    expect(on.thumbColor).not.toBe(on.trackColor.true);
    expect(off.thumbColor).not.toBe(off.trackColor.false);
  });
});
