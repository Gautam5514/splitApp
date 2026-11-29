// Offline support, wired to the real app: the phone database, the sync queue,
// the network status and the saved copies screens fall back to.
import NetInfo from "@react-native-community/netinfo";
import { AppState } from "react-native";
import { api } from "@/lib/api";
import { auth } from "@/lib/firebaseClient";
import socket, { connectSocket } from "@/lib/socket";
import { store } from "./database";
import { createOutbox } from "./outbox";
import { createScheduler } from "./scheduler";

const getOwner = () => auth?.currentUser?.uid || null;

// "Connected" only: reachability probes report false on some working networks.
export const isOfflineState = (state) => state?.isConnected === false;

const isOnline = async () => {
    try { return !isOfflineState(await NetInfo.fetch()); } catch { return true; }
};

export const outbox = createOutbox({
    store,
    api,
    getOwner,
    isOnline,
    // Fails fast (before anything is sent) if the login token can't be renewed.
    ensureSignedIn: async () => { await auth?.currentUser?.getIdToken(); },
});

export function startAutoSync() {
    const scheduler = createScheduler({ sync: () => outbox.sync() });
    const reconnected = () => {
        connectSocket(); // after an offline start the live connection never began
        scheduler.now();
    };

    let wasOffline = true;
    const stopNet = NetInfo.addEventListener((state) => {
        const offline = isOfflineState(state);
        if (wasOffline && !offline) reconnected();
        wasOffline = offline;
    });
    const appState = AppState.addEventListener("change", (s) => { if (s === "active") scheduler.now(); });
    const onConnect = () => scheduler.now();
    socket.on("connect", onConnect);
    const stopDeferred = outbox.onDeferred(() => scheduler.later());
    scheduler.now();

    return () => {
        scheduler.stop();
        stopNet?.();
        appState?.remove?.();
        socket.off("connect", onConnect);
        stopDeferred();
    };
}

// ── Saved copies of server data (per account) ───────────────────────────────
// Best effort: a failure here must never break a screen.

export async function readCache(key) {
    const owner = getOwner();
    if (!owner) return null;
    try { return await store.cacheGet(owner, key); } catch { return null; }
}

export async function writeCache(key, value) {
    const owner = getOwner();
    if (!owner) return;
    try { await store.cacheSet(owner, key, value); } catch { /* ignore */ }
}

export async function clearCache(owner = getOwner()) {
    if (!owner) return;
    try { await store.cacheClear(owner); } catch { /* ignore */ }
}

export async function unsentCount() {
    try { return (await outbox.list()).length; } catch { return 0; }
}

export const logoutMessage = (count) => count
    ? `${count} ${count === 1 ? "expense hasn't" : "expenses haven't"} synced yet. ${count === 1 ? "It stays" : "They stay"} on this phone and will sync when you log in to this account again.`
    : "Are you sure you want to log out?";
