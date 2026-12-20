import { renderSplitEaseGroupWidget } from "./GroupWidgets";
import { renderSplitEaseBalanceWidget } from "./SplitEaseBalanceWidget";
import { GROUP_WIDGET_NAME, WIDGET_NAME } from "./widgetData";

// Native widget name (see app.json) -> what draws it.
const RENDERERS = { [WIDGET_NAME]: renderSplitEaseBalanceWidget, [GROUP_WIDGET_NAME]: renderSplitEaseGroupWidget };

export const WIDGET_NAMES = Object.keys(RENDERERS);
export const renderWidget = (name, data, custom, info) =>
  RENDERERS[name](data, custom, { width: info?.width, height: info?.height });
