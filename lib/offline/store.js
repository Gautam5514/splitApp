// The phone's own database (SQLite): expenses waiting to sync, and the last
// copy of what the server showed, so screens open without internet.
// `open` returns an expo-sqlite style database; it is passed in for testing.

const SCHEMA = `
PRAGMA journal_mode = WAL;
CREATE TABLE IF NOT EXISTS outbox (
    client_id TEXT PRIMARY KEY NOT NULL,
    owner TEXT NOT NULL,
    created_at INTEGER NOT NULL,
    doc TEXT NOT NULL,
    receipt TEXT
);
CREATE INDEX IF NOT EXISTS outbox_owner ON outbox (owner, created_at);
CREATE TABLE IF NOT EXISTS cache (
    owner TEXT NOT NULL,
    key TEXT NOT NULL,
    value TEXT NOT NULL,
    PRIMARY KEY (owner, key)
);
`;

const parse = (text) => {
    try { return JSON.parse(text); } catch { return null; }
};

export function createSqliteStore(open) {
    let ready = null;
    const database = () => {
        if (!ready) {
            ready = (async () => {
                const db = await open();
                await db.execAsync(SCHEMA);
                return db;
            })().catch((error) => { ready = null; throw error; });
        }
        return ready;
    };

    // Read-modify-write updates run one at a time.
    let writes = Promise.resolve();
    const serial = (task) => {
        const run = writes.then(task);
        writes = run.catch(() => {});
        return run;
    };

    const get = async (clientId) => {
        const row = await (await database()).getFirstAsync("SELECT doc FROM outbox WHERE client_id = ?", [clientId]);
        return row ? parse(row.doc) : null;
    };

    return {
        get,
        async insert(item, receipt) {
            await (await database()).runAsync(
                "INSERT INTO outbox (client_id, owner, created_at, doc, receipt) VALUES (?, ?, ?, ?, ?)",
                [item.clientId, item.owner, item.createdAt, JSON.stringify(item), receipt || null]
            );
        },
        async list(owner) {
            const rows = await (await database()).getAllAsync(
                "SELECT doc FROM outbox WHERE owner = ? ORDER BY created_at, client_id", [owner]
            );
            return rows.map((r) => parse(r.doc)).filter(Boolean);
        },
        update(clientId, patch) {
            return serial(async () => {
                const current = await get(clientId);
                if (!current) return null; // deleted meanwhile: stay deleted
                const next = { ...current, ...patch };
                await (await database()).runAsync(
                    "UPDATE outbox SET doc = ? WHERE client_id = ?", [JSON.stringify(next), clientId]
                );
                return next;
            });
        },
        async receipt(clientId) {
            const row = await (await database()).getFirstAsync("SELECT receipt FROM outbox WHERE client_id = ?", [clientId]);
            return row?.receipt || null;
        },
        /** Swaps one waiting expense for its edited version in a single statement. */
        async replace(oldClientId, item, receipt) {
            await (await database()).runAsync(
                "UPDATE outbox SET client_id = ?, owner = ?, created_at = ?, doc = ?, receipt = ? WHERE client_id = ?",
                [item.clientId, item.owner, item.createdAt, JSON.stringify(item), receipt || null, oldClientId]
            );
        },
        async remove(clientId) {
            await (await database()).runAsync("DELETE FROM outbox WHERE client_id = ?", [clientId]);
        },
        async removeAll(owner) {
            await (await database()).runAsync("DELETE FROM outbox WHERE owner = ?", [owner]);
        },
        async cacheGet(owner, key) {
            const row = await (await database()).getFirstAsync(
                "SELECT value FROM cache WHERE owner = ? AND key = ?", [owner, key]
            );
            return row ? parse(row.value) : null;
        },
        async cacheSet(owner, key, value) {
            const db = await database();
            if (value === null || value === undefined) {
                await db.runAsync("DELETE FROM cache WHERE owner = ? AND key = ?", [owner, key]);
                return;
            }
            await db.runAsync(
                "INSERT OR REPLACE INTO cache (owner, key, value) VALUES (?, ?, ?)", [owner, key, JSON.stringify(value)]
            );
        },
        async cacheClear(owner) {
            await (await database()).runAsync("DELETE FROM cache WHERE owner = ?", [owner]);
        },
    };
}
