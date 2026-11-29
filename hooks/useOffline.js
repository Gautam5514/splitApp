import NetInfo from "@react-native-community/netinfo";
import { useEffect, useRef, useState } from "react";
import { isOfflineState, outbox } from "@/lib/offline";

export function useIsOffline() {
    const [offline, setOffline] = useState(false);
    useEffect(() => NetInfo.addEventListener((state) => setOffline(isOfflineState(state))), []);
    return offline;
}

/** Runs `fn` when the phone gets its connection back. */
export function useOnReconnect(fn) {
    const handler = useRef(fn);
    handler.current = fn;
    const offline = useIsOffline();
    const wasOffline = useRef(false);
    useEffect(() => {
        if (wasOffline.current && !offline) handler.current?.();
        wasOffline.current = offline;
    }, [offline]);
}

/** Runs `fn(item)` each time a waiting expense reaches the server. */
export function useOnSynced(fn) {
    const handler = useRef(fn);
    handler.current = fn;
    useEffect(() => outbox.onSynced((item) => handler.current?.(item)), []);
}

/** Expenses saved on this phone but not yet confirmed (all groups, or one). */
export function usePendingExpenses(groupId) {
    const [state, setState] = useState({ items: [], sendingId: null });
    useEffect(() => {
        let alive = true;
        let latest = 0;
        const load = async () => {
            const run = ++latest;
            let all;
            try { all = await outbox.list(); } catch { return; }
            if (!alive || run !== latest) return;
            const items = groupId ? all.filter((i) => i.groupId === String(groupId)) : all;
            setState({ items, sendingId: outbox.sendingId() });
        };
        load();
        const stop = outbox.subscribe(load);
        return () => { alive = false; stop(); };
    }, [groupId]);
    return state;
}
