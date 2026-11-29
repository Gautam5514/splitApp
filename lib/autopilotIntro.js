// The Autopilot opening (a short blur with the orb) plays at most once per
// user every 24 hours. This is the rule and where it is remembered.
import AsyncStorage from "@react-native-async-storage/async-storage";

export const INTRO_EVERY_MS = 24 * 60 * 60 * 1000;
const KEY = "autopilot.intro.";

/** Has it been at least 24 hours since `lastSeen` (a timestamp, or anything unreadable)? */
export const introDue = (lastSeen, now = Date.now()) => {
    const last = Number(lastSeen);
    return !Number.isFinite(last) || last <= 0 || now - last >= INTRO_EVERY_MS;
};

/**
 * True when this user hasn't seen the opening in the last 24 hours; marks it
 * seen in the same step. If storage can't be read or written we can't
 * remember, so it answers false rather than risk replaying it on every open.
 */
export async function claimIntro(uid, now = Date.now()) {
    const key = KEY + (uid || "me");
    try {
        if (!introDue(await AsyncStorage.getItem(key), now)) return false;
        await AsyncStorage.setItem(key, String(now));
        return true;
    } catch {
        return false;
    }
}
