// Browser build of the app: the same store kept in localStorage, so it needs no
// SQLite WebAssembly setup. Phones use database.js.

const KEY = "splitease_offline_v1";

const read = () => {
    try { return JSON.parse(localStorage.getItem(KEY)) || { outbox: {}, cache: {} }; } catch { return { outbox: {}, cache: {} }; }
};
// Throws when storage is full or blocked, so nothing is reported as saved.
const write = (data) => localStorage.setItem(KEY, JSON.stringify(data));
const change = async (fn) => { const data = read(); const result = fn(data); write(data); return result; };

export const store = {
    get: async (id) => read().outbox[id]?.item || null,
    insert: (item, receipt) => change((d) => { d.outbox[item.clientId] = { item, receipt: receipt || null }; }),
    list: async (owner) => Object.values(read().outbox).map((r) => r.item)
        .filter((i) => i.owner === owner).sort((a, b) => a.createdAt - b.createdAt),
    update: (id, patch) => change((d) => {
        if (!d.outbox[id]) return null;
        d.outbox[id].item = { ...d.outbox[id].item, ...patch };
        return d.outbox[id].item;
    }),
    receipt: async (id) => read().outbox[id]?.receipt || null,
    replace: (oldId, item, receipt) => change((d) => {
        if (!d.outbox[oldId]) return;
        delete d.outbox[oldId];
        d.outbox[item.clientId] = { item, receipt: receipt || null };
    }),
    remove: (id) => change((d) => { delete d.outbox[id]; }),
    removeAll: (owner) => change((d) => {
        for (const [id, row] of Object.entries(d.outbox)) if (row.item.owner === owner) delete d.outbox[id];
    }),
    cacheGet: async (owner, key) => read().cache[owner]?.[key] ?? null,
    cacheSet: (owner, key, value) => change((d) => { d.cache[owner] = { ...d.cache[owner], [key]: value }; }),
    cacheClear: (owner) => change((d) => { delete d.cache[owner]; }),
};
