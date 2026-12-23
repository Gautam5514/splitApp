import { useDesign } from "@/components/ui/Design";
import { Switch } from "react-native";

/** A switch whose thumb always shows: in Black mode the "on" track is white, so its thumb is dark. */
export default function AppSwitch({ value, ...rest }) {
    const { t, isDark } = useDesign();
    const off = isDark ? "#3A3A3C" : "#E5E7EB";
    return <Switch value={value} trackColor={{ false: off, true: t.ink }} thumbColor={value ? t.onInk : "#FFFFFF"} ios_backgroundColor={off} {...rest} />;
}
