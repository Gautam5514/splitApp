/**
 * A person in an Autopilot card: their real profile photo when we have one,
 * otherwise the coloured initials. The directory (me + everyone I share a group
 * with) loads once and is shared by every avatar on screen. Same rules as the web.
 */
import { Text } from "@/components/ui/Typography";
import { api } from "@/lib/api";
import { initials } from "@/lib/autopilot";
import { useState, useSyncExternalStore } from "react";
import { Image, View } from "react-native";

// Same order as the split bar in PlanSteps, so a person's initials and their slice match.
const COLORS = ["#0891B2", "#8B5CF6", "#F59E0B", "#10B981", "#EC4899", "#3B82F6", "#EF4444", "#14B8A6"];
const EMPTY = { me: "", people: {}, byName: new Map() };
let directory = EMPTY;
let started = false;
const listeners = new Set();
const norm = (s) => String(s || "").trim().toLowerCase();

function load() {
    if (started) return;
    started = true;
    api.get("/agent/people", { timeout: 15000 }).then(({ data }) => {
        const people = data?.people || {};
        // Name lookup is only for cards that carry no id; a name two people share is never guessed.
        const byName = new Map();
        for (const [id, p] of Object.entries(people)) { const k = norm(p.name); byName.set(k, byName.has(k) ? null : id); }
        directory = { me: data?.me || "", people, byName };
        listeners.forEach((fn) => fn());
    }).catch(() => { started = false; }); // older server or a blip: initials stay, the next avatar retries
}
const subscribe = (fn) => { listeners.add(fn); load(); return () => listeners.delete(fn); };
const snapshot = () => directory;

/** Forget the directory (sign-out, tests). */
export const resetPeopleDirectory = () => { directory = EMPTY; started = false; };

/** The photo for a person, by id when the card has one, else by "You" or an unambiguous name. */
export function photoFor(dir, { id, name }) {
    if (id && dir.people[id]) return dir.people[id].photoUrl || null;
    if (id) return null;
    const key = norm(name);
    if (key === "you" || key === "me") return dir.people[dir.me]?.photoUrl || null;
    const match = dir.byName.get(key);
    return match ? dir.people[match]?.photoUrl || null : null;
}

export default function PersonAvatar({ id, name, index = 0, size = 30 }) {
    const dir = useSyncExternalStore(subscribe, snapshot, snapshot);
    const url = photoFor(dir, { id, name });
    const [broken, setBroken] = useState(null); // the url that failed to load, if any
    const shape = { width: size, height: size, borderRadius: size / 2 };
    if (url && broken !== url) {
        return <Image source={{ uri: url }} onError={() => setBroken(url)} style={[shape, { backgroundColor: "rgba(127,127,127,0.18)" }]} accessibilityIgnoresInvertColors />;
    }
    return (
        <View style={[shape, { backgroundColor: COLORS[index % COLORS.length], alignItems: "center", justifyContent: "center" }]}>
            <Text style={{ color: "#fff", fontSize: size * 0.38, fontWeight: "700" }}>{initials(name)}</Text>
        </View>
    );
}
