import React from "react";
import { FlexWidget, SvgWidget, TextWidget } from "react-native-android-widget";
import { GREEN, RED, Refresh, layoutFor, palette, shell, uri } from "./SplitEaseBalanceWidget";
import { groupIconSvg, plusSvg } from "./groupIconSvg";
import { groupsFor } from "./widgetData";

/*
 * The second home-screen widget ("SplitEaseGroup"): your current group with a "+"
 * that opens Add expense for that group. It is separate from the balance widget, so
 * both can be on the home screen together. Three looks, picked in the app:
 *   group   one group on a plain card
 *   trip    one group on the purple and pink card
 *   groups  several groups, each with its own "+"
 * The group is the one the person picked, or the one used most recently.
 */
export const GROUP_STYLES = [
  { id: "group", label: "Current group", hint: "Your group, what you owe or get back, and a + to add a bill to it" },
  { id: "trip", label: "Colour card", hint: "The same, big and bright, for the trip you're on" },
  { id: "groups", label: "Quick add", hint: "Your latest groups in a list, each with its own +" },
];
export const isGroupStyle = (id) => GROUP_STYLES.some((s) => s.id === id);

const SYMBOLS = { INR: "₹", USD: "$", EUR: "€", GBP: "£", JPY: "¥" };
export const groupMoney = (value, currency = "INR") =>
  `${SYMBOLS[currency] || `${currency} `}${Math.round(Math.abs(Number(value) || 0)).toLocaleString(currency === "INR" ? "en-IN" : "en-US")}`;

/** What a group's balance means, in words: never colour alone. */
export const groupLine = (g) =>
  g.balance >= 0.5 ? { label: "You get back", value: groupMoney(g.balance, g.currency), tone: "in" }
  : g.balance <= -0.5 ? { label: "You owe", value: groupMoney(g.balance, g.currency), tone: "out" }
  : { label: "All settled", value: groupMoney(0, g.currency), tone: "even" };

const lineText = (line, short) =>
  line.tone === "even" ? line.label : short ? `${line.tone === "in" ? "Get" : "Owe"} ${line.value}` : `${line.label} ${line.value}`;
const isNarrow = (size) => (Number(size.width) || 250) < 200; // two cells wide

const addUri = (g) => uri(`/groups/${g.id}?add=1`);
const open = (g) => ({ clickAction: "OPEN_URI", clickActionData: uri(`/groups/${g.id}`) });
const toneColor = (c, tone) => (tone === "in" ? GREEN : tone === "out" ? RED : c.muted);

const Plus = ({ g, size = 48, light = false }) => (
  <FlexWidget
    clickAction="OPEN_URI" clickActionData={addUri(g)} accessibilityLabel={`Add a bill to ${g.name}`}
    style={{ width: size, height: size, borderRadius: size / 2, alignItems: "center", justifyContent: "center", ...(light ? { backgroundColor: "#FFFFFF" } : { backgroundGradient: { from: "#7C3AED", to: "#EC4899", orientation: "TL_BR" } }) }}
  >
    <SvgWidget svg={plusSvg(light ? "#6D28D9" : "#FFFFFF")} style={{ width: size * 0.46, height: size * 0.46 }} />
  </FlexWidget>
);

const Tile = ({ g, size = 36, light = false }) => (
  <FlexWidget style={{ width: size, height: size, borderRadius: size * 0.32, alignItems: "center", justifyContent: "center", ...(light ? { backgroundColor: "#FFFFFF33" } : { backgroundGradient: { from: "#7C3AED", to: "#EC4899", orientation: "TL_BR" } }) }}>
    <SvgWidget svg={groupIconSvg(g.icon)} style={{ width: size * 0.52, height: size * 0.52 }} />
  </FlexWidget>
);

const Name = ({ g, color, size = 15 }) => <TextWidget text={g.name} truncate="END" maxLines={1} style={{ color, fontSize: size, fontWeight: "bold" }} />;

// No group yet: one clear thing to do.
const NoGroup = ({ c }) => (
  <FlexWidget clickAction="OPEN_URI" clickActionData={uri("/create-group")} style={shell(c, { justifyContent: "center", alignItems: "center" })}>
    <TextWidget text="Make your first group" style={{ color: c.text, fontSize: 15, fontWeight: "bold" }} />
    <TextWidget text="Then add bills to it from here" style={{ color: c.muted, fontSize: 12, marginTop: 3 }} />
  </FlexWidget>
);

/* One group. The whole card opens the group; the "+" opens Add expense in it. */
function OneGroup({ c, g, data, size, bright }) {
  const line = groupLine(g);
  const layout = layoutFor(size);
  const narrow = isNarrow(size);
  const text = bright ? "#FFFFFF" : c.text, soft = bright ? "#F5E9FF" : c.muted;
  const card = bright
    ? { width: "match_parent", height: "match_parent", flexDirection: "column", borderRadius: 24, padding: 16, backgroundGradient: { from: "#6D28D9", to: "#EC4899", orientation: "TL_BR" } }
    : shell(c, { padding: 16 });
  // Two cells wide, a long amount has to share the row with the "+".
  const amountSize = !narrow ? (layout === "large" ? 34 : 26) : line.value.length > 8 ? 13 : line.value.length > 6 ? 17 : 20;
  const amount = (fontSize) => <TextWidget text={line.value} maxLines={1} style={{ color: bright ? "#FFFFFF" : toneColor(c, line.tone), fontSize, fontWeight: "bold" }} />;

  if (layout === "small") {
    return (
      <FlexWidget {...open(g)} style={{ ...card, flexDirection: "row", alignItems: "center", flexGap: 10, padding: 10 }}>
        {narrow ? null : <Tile g={g} light={bright} />}
        <FlexWidget style={{ flex: 1, flexDirection: "column" }}>
          <Name g={g} color={text} />
          <TextWidget text={lineText(line, narrow)} truncate="END" maxLines={1} style={{ color: bright ? soft : toneColor(c, line.tone), fontSize: 12, fontWeight: "bold" }} />
        </FlexWidget>
        <Plus g={g} size={44} light={bright} />
      </FlexWidget>
    );
  }
  return (
    <FlexWidget {...open(g)} style={{ ...card, justifyContent: "space-between" }}>
      <FlexWidget style={{ width: "match_parent", flexDirection: "row", alignItems: "center", flexGap: 10 }}>
        <Tile g={g} size={narrow ? 30 : 36} light={bright} />
        <FlexWidget style={{ flex: 1, flexDirection: "column" }}><Name g={g} color={text} size={narrow ? 14 : 17} /></FlexWidget>
        {narrow ? null : <Refresh c={c} data={data} light={bright} />}
      </FlexWidget>
      {layout === "large" && g.latest ? (
        <FlexWidget style={{ width: "match_parent", flexDirection: "row", alignItems: "center", flexGap: 8, borderRadius: 14, paddingHorizontal: 12, paddingVertical: 10, backgroundColor: bright ? "#FFFFFF26" : c.panel }}>
          <FlexWidget style={{ flex: 1, flexDirection: "column" }}>
            <TextWidget text="Last bill" style={{ color: soft, fontSize: 11 }} />
            <TextWidget text={g.latest.description} truncate="END" maxLines={1} style={{ color: text, fontSize: 14, fontWeight: "bold" }} />
          </FlexWidget>
          <TextWidget text={groupMoney(g.latest.amount, g.currency)} style={{ color: text, fontSize: 14, fontWeight: "bold" }} />
        </FlexWidget>
      ) : null}
      <FlexWidget style={{ width: "match_parent", flexDirection: "row", alignItems: "flex-end", justifyContent: "space-between" }}>
        <FlexWidget style={{ flex: 1, flexDirection: "column" }}>
          <TextWidget text={narrow && line.tone === "in" ? "You get" : line.label} maxLines={1} style={{ color: soft, fontSize: 12, fontWeight: "bold" }} />
          {amount(amountSize)}
        </FlexWidget>
        <Plus g={g} size={layout === "large" ? 56 : narrow ? 42 : 48} light={bright} />
      </FlexWidget>
    </FlexWidget>
  );
}

/* Several groups: as many rows as the height allows. */
function GroupList({ c, list, size }) {
  const rows = Math.max(1, Math.min(6, Math.floor(((Number(size.height) || 110) - 12) / 48)));
  const narrow = isNarrow(size);
  return (
    <FlexWidget style={shell(c, { justifyContent: "space-around", paddingVertical: 6, paddingHorizontal: 12 })}>
      {list.slice(0, rows).map((g) => {
        const line = groupLine(g);
        return (
          <FlexWidget key={g.id} {...open(g)} style={{ width: "match_parent", flexDirection: "row", alignItems: "center", flexGap: 10 }}>
            {narrow ? null : <Tile g={g} size={32} />}
            <FlexWidget style={{ flex: 1, flexDirection: "column" }}>
              <Name g={g} color={c.text} size={14} />
              <TextWidget text={lineText(line, narrow)} truncate="END" maxLines={1} style={{ color: toneColor(c, line.tone), fontSize: 12 }} />
            </FlexWidget>
            <Plus g={g} size={40} />
          </FlexWidget>
        );
      })}
    </FlexWidget>
  );
}

function GroupWidget({ data, custom, size, dark = false }) {
  const c = palette(dark);
  const list = groupsFor(data, custom);
  if (!list.length) return <NoGroup c={c} />;
  if (custom?.groupStyle === "groups") return <GroupList c={c} list={list} size={size} />;
  return <OneGroup c={c} g={list[0]} data={data} size={size} bright={custom?.groupStyle === "trip"} />;
}

export function renderSplitEaseGroupWidget(data = {}, custom = {}, size = {}) {
  return {
    light: <GroupWidget data={data} custom={custom} size={size} />,
    dark: <GroupWidget data={data} custom={custom} size={size} dark />,
  };
}
