import { memo } from "react";
import Svg, { Circle, G, Path, Rect } from "react-native-svg";

// Same navigation needle and orbital paths as the web AutopilotMark.
// Keep the existing export so every native entry point shares this identity.
function Autopilot3DIcon({ size = 44 }) {
    return (
        <Svg width={size} height={size} viewBox="0 0 40 40" accessible={false}>
            <Rect width="40" height="40" rx="12" fill="#176E61" />
            <G transform="translate(6 6)">
                <Path
                    d="M4.5 16.7A10 10 0 0 1 17.3 4.5M23.5 11.3A10 10 0 0 1 10.7 23.5"
                    stroke="#FFFFFF"
                    strokeWidth="1.65"
                    strokeLinecap="round"
                    opacity="0.65"
                    fill="none"
                />
                <Path
                    d="m14 6.7 5.1 13-5.1-3-5.1 3 5.1-13Z"
                    fill="#FFFFFF"
                    stroke="#FFFFFF"
                    strokeWidth="0.7"
                    strokeLinejoin="round"
                />
                <Circle cx="21.5" cy="5.7" r="2" fill="#99F6E4" />
                <Circle cx="6.5" cy="22.3" r="1.25" fill="#FFFFFF" opacity="0.85" />
            </G>
        </Svg>
    );
}

export default memo(Autopilot3DIcon);
