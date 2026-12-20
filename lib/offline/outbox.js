// The queue of expenses saved on this phone. Rules:
//  - an expense is written to the database before anything is sent;
//  - it is removed only after the server confirms it has saved it;
//  - every re-send carries the same clientId, so it can't be recorded twice;
//  - one send runs at a time;
//  - a refusal keeps the expense ("held") with the reason, for the user to fix.

// No answer, or a passing fault: send again later. Anything else is a refusal.
export function classifyError(error) {
    const status = error?.response?.status;
    if (!status) return "offline";
    if (status === 401 || status === 408 || status === 425 || status === 429 || status >= 500) return "later";
    return "rejected";
}

export function describeRejection(error, item) {
    const data = error?.response?.data || {};
    let message = data.message
        || (error?.response?.status === 413 ? "The bill photo is too large." : "The server didn't accept this expense.");
    // A foreign-currency bill whose rate preview went stale before it synced:
    // never re-priced behind the user's back - they open it and save again.
    if (["QUOTE_REQUIRED", "QUOTE_EXPIRED", "QUOTE_MISMATCH", "STALE_RATE_CONFIRM"].includes(data.code)) {
        message = "The exchange rate preview expired before this synced. Open it to check the amount and save again.";
    }
    if (data.code === "MEMBER_LEFT") {
        const names = (data.missingUserIds || []).map((id) => item.memberNames?.[id] || "Someone");
        if (names.length) {
            message = `${names.join(", ")} ${names.length === 1 ? "is" : "are"} no longer in this group. Edit to split among the current members.`;
        }
    }
    return { code: data.code || null, field: data.field || null, message };
}

const alreadySent = () => Object.assign(
    new Error("This expense is already being synced, so it can't be edited here."), { code: "ALREADY_SENT" }
);

export function createOutbox({ store, api, getOwner, isOnline, ensureSignedIn = async () => {} }) {
    const emitter = () => {
        const set = new Set();
        return {
            add: (fn) => { set.add(fn); return () => set.delete(fn); },
            emit: (...args) => { for (const fn of [...set]) { try { fn(...args); } catch { /* one screen must not stop the queue */ } } },
        };
    };
    const changes = emitter();
    const synced = emitter();
    const deferred = emitter();

    let inFlight = null;
    let tail = Promise.resolve();
    const exclusive = (task) => {
        const run = tail.then(task);
        tail = run.catch(() => {});
        return run;
    };

    const attempt = async (clientId) => {
        inFlight = clientId;
        try {
            const item = await store.get(clientId);
            if (!item) return { status: "gone" };
            if (item.status === "held") return { status: "held", item };
            // Never send one account's expense with another account's login.
            const mine = () => getOwner() === item.owner;
            if (!mine() || !(await isOnline())) return { status: "waiting", reason: "offline" };
            changes.emit();
            try {
                await ensureSignedIn();
                let { fileUrl } = item;
                if (item.hasReceipt && !fileUrl) {
                    const receipt = await store.receipt(clientId);
                    const upload = await api.post(
                        "/upload", { file: receipt, folder: "splitwise_receipts", resourceType: "auto" }, { timeout: 60000 }
                    );
                    fileUrl = upload.data?.url;
                    if (!fileUrl) throw new Error("Upload returned no address.");
                    // Remembered, so a retry doesn't upload the photo again.
                    await store.update(clientId, { fileUrl });
                }
                if (!mine()) return { status: "waiting", reason: "offline" };
                // From here the server may have it even if we never hear back.
                await store.update(clientId, { maybeSent: true });
                const { data } = await api.post(
                    "/expenses", { ...item.payload, ...(fileUrl && { fileUrl }) }, { timeout: 30000 }
                );
                if (!data?._id) throw new Error("The server did not confirm the expense.");
                await store.remove(clientId);
                synced.emit(item, data);
                return { status: "sent", expense: data };
            } catch (error) {
                const kind = classifyError(error);
                if (kind === "rejected") {
                    const held = await store.update(clientId, {
                        status: "held", maybeSent: false, error: describeRejection(error, item),
                    });
                    return { status: "held", item: held };
                }
                await store.update(clientId, { attempts: (item.attempts || 0) + 1 });
                return { status: "waiting", reason: kind };
            }
        } finally {
            inFlight = null;
            changes.emit();
        }
    };

    const send = async (clientId) => {
        const result = await exclusive(() => attempt(clientId));
        if (result.status === "waiting") deferred.emit();
        return result;
    };

    const submit = async (clientId) => {
        // Offline: answer at once instead of waiting behind a send that is timing out.
        if (!(await isOnline())) {
            deferred.emit();
            return { status: "waiting", reason: "offline", clientId };
        }
        try {
            return { ...(await send(clientId)), clientId };
        } catch {
            // The expense is already saved: never report that as "not saved",
            // or the user would add it a second time.
            deferred.emit();
            return { status: "waiting", reason: "later", clientId };
        }
    };

    const toItem = ({ receipt, ...draft }, owner) => ({
        ...draft, owner, hasReceipt: !!receipt, fileUrl: null,
        status: "waiting", maybeSent: false, attempts: 0, error: null,
    });

    const requireOwner = () => {
        const owner = getOwner();
        if (!owner) throw Object.assign(new Error("Please sign in again."), { code: "SIGNED_OUT" });
        return owner;
    };

    let syncing = null;
    const runSync = async () => {
        const owner = getOwner();
        if (!owner) return { remaining: 0 };
        for (const item of await store.list(owner)) {
            if (item.status !== "waiting") continue;
            const result = await send(item.clientId);
            if (result.status === "waiting" && result.reason === "offline") break; // no point trying the rest
        }
        const left = await store.list(owner);
        return { remaining: left.filter((i) => i.status === "waiting").length };
    };

    return {
        /** Saves on the phone first, then tries to send it straight away. */
        async add(draft) {
            await store.insert(toItem(draft, requireOwner()), draft.receipt);
            changes.emit();
            return submit(draft.clientId);
        },
        /** Saves an edited version in place of a waiting or held expense. */
        async replace(oldClientId, draft) {
            const owner = requireOwner();
            await exclusive(async () => {
                const old = await store.get(oldClientId);
                if (!old || old.maybeSent || old.owner !== owner) throw alreadySent();
                await store.replace(oldClientId, toItem(draft, owner), draft.receipt);
            });
            changes.emit();
            return submit(draft.clientId);
        },
        async retry(clientId) {
            const item = await store.get(clientId);
            if (item?.status === "held") await store.update(clientId, { status: "waiting", error: null });
            changes.emit();
            return submit(clientId);
        },
        /** False while that expense is being sent. */
        async remove(clientId) {
            if (inFlight === clientId) return false;
            await store.remove(clientId);
            changes.emit();
            return true;
        },
        /** Sends everything waiting; calls made meanwhile share the same run. */
        sync() {
            if (!syncing) syncing = runSync().finally(() => { syncing = null; });
            return syncing;
        },
        async list() {
            const owner = getOwner();
            return owner ? store.list(owner) : [];
        },
        async clear() {
            const owner = getOwner();
            if (owner) await store.removeAll(owner);
            changes.emit();
        },
        receipt: (clientId) => store.receipt(clientId),
        sendingId: () => inFlight,
        subscribe: changes.add,
        onSynced: synced.add,
        onDeferred: deferred.add,
    };
}
