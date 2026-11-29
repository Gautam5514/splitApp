// The offline queue against a REAL SQLite database file and a pretend server
// that, like the real one, records each clientId only once.
import { buildExpenseDraft, snapshotSplit } from "../offline/draft";
import { createOutbox } from "../offline/outbox";
import { createScheduler, FIRST_DELAY_MS, MAX_DELAY_MS } from "../offline/scheduler";
import { createSqliteStore } from "../offline/store";

const fs = require("fs");
const os = require("os");
const path = require("path");
const { DatabaseSync } = process.getBuiltinModule("node:sqlite");

// expo-sqlite's async calls, on Node's built-in SQLite.
const openFile = (file) => async () => {
    const db = new DatabaseSync(file);
    return {
        execAsync: async (sql) => db.exec(sql),
        runAsync: async (sql, params) => db.prepare(sql).run(...params),
        getFirstAsync: async (sql, params) => db.prepare(sql).get(...params) || null,
        getAllAsync: async (sql, params) => db.prepare(sql).all(...params),
    };
};

const memoryStorage = () => {
    const data = new Map();
    return { getItem: (k) => data.get(k) ?? null, setItem: (k, v) => data.set(k, String(v)) };
};

const group = {
    _id: "g1", name: "Goa", settings: { currency: "INR" },
    members: [{ _id: "u1", name: "Meera" }, { _id: "u2", name: "Asha" }, { _id: "u3", name: "Bilal" }, { _id: "u4", name: "Chen" }],
};
let clock = 1700000000000;
const draft = (extra = {}) => buildExpenseDraft({
    group, description: "Dinner", amount: 900, category: "food", notes: "", now: (clock += 1000), ...extra,
});

const noAnswer = () => Object.assign(new Error("Network Error"), { code: "ERR_NETWORK" });
const answer = (status, data = {}) => Object.assign(new Error(`HTTP ${status}`), { response: { status, data } });

function fakeServer() {
    const saved = new Map();
    const posts = [];
    const uploads = [];
    const script = []; // what the next calls do instead of succeeding
    const api = {
        post: jest.fn(async (url, body) => {
            const next = script.shift();
            if (url === "/upload") {
                if (next) return next(body);
                uploads.push(body);
                return { data: { url: `https://cdn/receipt-${uploads.length}.jpg` } };
            }
            posts.push(body);
            const record = () => {
                if (!saved.has(body.clientId)) saved.set(body.clientId, { _id: `e${saved.size + 1}`, ...body });
                return { data: saved.get(body.clientId) };
            };
            return next ? next(body, record) : record();
        }),
    };
    return { api, saved, posts, uploads, script };
}

let dir;
beforeEach(() => { dir = fs.mkdtempSync(path.join(os.tmpdir(), "outbox-")); });
afterEach(() => { fs.rmSync(dir, { recursive: true, force: true }); });

const STORES = [
    ["SQLite (phone)", () => createSqliteStore(openFile(path.join(dir, "offline.db")))],
    ["localStorage (web)", () => {
        if (!global.__web) global.__web = memoryStorage();
        global.localStorage = global.__web;
        return require("../offline/database.web").store;
    }],
];
afterEach(() => { delete global.__web; delete global.localStorage; });

describe.each(STORES)("offline queue on %s", (_name, openStore) => {
    let server, net;
    const make = () => {
        const store = openStore();
        const outbox = createOutbox({ store, api: server.api, getOwner: () => net.user, isOnline: async () => net.online });
        return { store, outbox };
    };
    beforeEach(() => { server = fakeServer(); net = { online: true, user: "alice" }; });

    test("online: sent at once and removed from the phone", async () => {
        const { outbox } = make();
        const result = await outbox.add(draft());
        expect(result.status).toBe("sent");
        expect(server.saved.size).toBe(1);
        expect(await outbox.list()).toEqual([]);
    });

    test("offline: kept on the phone, survives an app restart, syncs once with the members seen then", async () => {
        net.online = false;
        const first = make();
        const d = draft();
        expect(await first.outbox.add(d)).toMatchObject({ status: "waiting", reason: "offline" });
        expect(server.api.post).not.toHaveBeenCalled();

        const restarted = make(); // the app was closed and opened again
        const [item] = await restarted.outbox.list();
        expect(item).toMatchObject({ clientId: d.clientId, status: "waiting", maybeSent: false });

        net.online = true;
        const done = jest.fn();
        restarted.outbox.onSynced(done);
        expect(await restarted.outbox.sync()).toEqual({ remaining: 0 });
        expect(server.posts).toHaveLength(1);
        expect(server.posts[0]).toMatchObject({
            clientId: d.clientId, spentAt: d.payload.spentAt, splitType: "equal", participants: ["u1", "u2", "u3", "u4"],
        });
        expect(done).toHaveBeenCalledTimes(1);
        expect(await restarted.outbox.list()).toEqual([]);
    });

    test("the server saved it but the reply was lost: the re-send does not duplicate it", async () => {
        const { outbox } = make();
        server.script.push((body, record) => { record(); throw noAnswer(); });
        expect((await outbox.add(draft())).status).toBe("waiting");
        expect((await outbox.list())[0]).toMatchObject({ maybeSent: true, attempts: 1 });
        await outbox.sync();
        expect(server.posts).toHaveLength(2);
        expect(server.posts[1].clientId).toBe(server.posts[0].clientId);
        expect(server.saved.size).toBe(1);
        expect(await outbox.list()).toEqual([]);
    });

    test("many syncs at once send each expense once", async () => {
        net.online = false;
        const { outbox } = make();
        for (let i = 0; i < 3; i++) await outbox.add(draft());
        net.online = true;
        await Promise.all([outbox.sync(), outbox.sync(), outbox.sync()]);
        expect(server.posts).toHaveLength(3);
        expect(server.saved.size).toBe(3);
    });

    test("a refusal is held with the reason, is not re-sent by itself, and can be retried", async () => {
        const { outbox } = make();
        server.script.push(() => { throw answer(409, { code: "MEMBER_LEFT", missingUserIds: ["u4"], message: "x" }); });
        const result = await outbox.add(draft());
        expect(result.status).toBe("held");
        expect(result.item.error.message).toBe("Chen is no longer in this group. Edit to split among the current members.");
        await outbox.sync();
        expect(server.posts).toHaveLength(1);
        expect((await outbox.list())[0]).toMatchObject({ status: "held", maybeSent: false });
        expect((await outbox.retry(result.item.clientId)).status).toBe("sent");
        expect(await outbox.list()).toEqual([]);
    });

    test.each([401, 408, 429, 500, 503])("HTTP %i is retried later, and the next expense still gets its turn", async (status) => {
        net.online = false;
        const { outbox } = make();
        await outbox.add(draft());
        await outbox.add(draft());
        net.online = true;
        server.script.push(() => { throw answer(status); });
        expect(await outbox.sync()).toEqual({ remaining: 1 });
        expect(server.posts).toHaveLength(2);
        expect((await outbox.list())[0].status).toBe("waiting");
        expect(await outbox.sync()).toEqual({ remaining: 0 });
    });

    test("no answer at all stops the run instead of trying every expense", async () => {
        net.online = false;
        const { outbox } = make();
        await outbox.add(draft());
        await outbox.add(draft());
        net.online = true;
        server.script.push(() => { throw noAnswer(); });
        expect(await outbox.sync()).toEqual({ remaining: 2 });
        expect(server.posts).toHaveLength(1);
    });

    test("a reply that doesn't confirm the expense keeps it on the phone", async () => {
        const { outbox } = make();
        server.script.push(() => ({ data: "<html>Sign in to the Wi-Fi</html>" }));
        expect((await outbox.add(draft())).status).toBe("waiting");
        expect(await outbox.list()).toHaveLength(1);
    });

    test("the bill photo is uploaded once even when sending the expense fails", async () => {
        net.online = false;
        const { outbox } = make();
        const photo = `data:image/jpeg;base64,${"A".repeat(3 * 1024 * 1024)}`;
        const d = draft({ receipt: photo });
        await outbox.add(d);
        expect(await outbox.receipt(d.clientId)).toBe(photo);
        expect(JSON.stringify(await outbox.list()).length).toBeLessThan(2000); // lists stay light
        net.online = true;
        server.script.push(undefined, () => { throw answer(503); });
        await outbox.sync();
        await outbox.sync();
        expect(server.uploads).toHaveLength(1);
        expect(server.posts.at(-1).fileUrl).toBe("https://cdn/receipt-1.jpg");
        expect(await outbox.list()).toEqual([]);
    });

    test("one account's expenses are never shown to or sent by another", async () => {
        net.online = false;
        const { outbox } = make();
        await outbox.add(draft());
        net = { online: true, user: "bob" };
        expect(await outbox.list()).toEqual([]);
        await outbox.sync();
        await outbox.clear();
        expect(server.api.post).not.toHaveBeenCalled();
        net.user = "alice";
        expect(await outbox.list()).toHaveLength(1);
        await outbox.sync();
        expect(server.saved.size).toBe(1);
    });

    test("editing replaces a waiting expense; once it may have been sent, editing is refused", async () => {
        net.online = false;
        const { outbox } = make();
        const d = draft();
        await outbox.add(d);
        const edited = draft({ description: "Lunch", spentAt: d.payload.spentAt });
        await outbox.replace(d.clientId, edited);
        expect((await outbox.list()).map((i) => i.payload.description)).toEqual(["Lunch"]);

        net.online = true;
        server.script.push((body, record) => { record(); throw noAnswer(); });
        await outbox.sync();
        await expect(outbox.replace(edited.clientId, draft())).rejects.toMatchObject({ code: "ALREADY_SENT" });
        await outbox.sync();
        // Already synced and gone: saving an edit must not create a second copy.
        await expect(outbox.replace(edited.clientId, draft())).rejects.toMatchObject({ code: "ALREADY_SENT" });
        expect(server.saved.size).toBe(1);
    });

    test("an expense can't be deleted while it is being sent", async () => {
        const { outbox } = make();
        let release;
        server.script.push((body, record) => new Promise((resolve) => { release = () => resolve(record()); }));
        const d = draft();
        const adding = outbox.add(d);
        while (!release) await new Promise((r) => setTimeout(r, 1));
        expect(outbox.sendingId()).toBe(d.clientId);
        expect(await outbox.remove(d.clientId)).toBe(false);
        release();
        expect((await adding).status).toBe("sent");
        expect(await outbox.remove(d.clientId)).toBe(true);
    });

    test("saved screen data is kept per account and can be cleared", async () => {
        const { store } = make();
        await store.cacheSet("alice", "expenses:g1", [{ _id: "e1" }]);
        expect(await store.cacheGet("alice", "expenses:g1")).toEqual([{ _id: "e1" }]);
        expect(await store.cacheGet("bob", "expenses:g1")).toBeNull();
        await store.cacheClear("alice");
        expect(await store.cacheGet("alice", "expenses:g1")).toBeNull();
    });
});

test("if the phone can't save, nothing is sent and the form is told", async () => {
    const server = fakeServer();
    let fail = true;
    const store = createSqliteStore(async () => {
        if (fail) throw new Error("disk full");
        return openFile(path.join(dir, "later.db"))();
    });
    const outbox = createOutbox({ store, api: server.api, getOwner: () => "alice", isOnline: async () => true });
    await expect(outbox.add(draft())).rejects.toThrow("disk full");
    expect(server.api.post).not.toHaveBeenCalled();
    fail = false; // the database is tried again next time
    expect((await outbox.add(draft())).status).toBe("sent");
});

test("a database fault after saving is not reported as unsaved (so nobody adds it twice)", async () => {
    const server = fakeServer();
    const store = createSqliteStore(openFile(path.join(dir, "fault.db")));
    const faulty = { ...store, get: jest.fn(async () => { throw new Error("database is locked"); }) };
    const outbox = createOutbox({ store: faulty, api: server.api, getOwner: () => "alice", isOnline: async () => true });
    expect(await outbox.add(draft())).toMatchObject({ status: "waiting" });
    expect(await store.list("alice")).toHaveLength(1);
});

describe("what gets frozen when Add is tapped", () => {
    const withSplit = (defaultSplit) => ({ ...group, settings: { defaultSplit } });

    test("equal: every current member", () => {
        expect(snapshotSplit(group)).toEqual({ splitType: "equal", participants: ["u1", "u2", "u3", "u4"] });
    });
    test("shares: saved weights, unlisted members count as 1, zero shares left out", () => {
        const split = snapshotSplit(withSplit({ type: "shares", weights: [{ userId: "u1", value: 2 }, { userId: "u2", value: 0 }] }));
        expect(split.participants).toEqual(["u1", "u3", "u4"]);
        expect(split.sharesSplits).toEqual([{ userId: "u1", shares: 2 }, { userId: "u3", shares: 1 }, { userId: "u4", shares: 1 }]);
    });
    test("percent: only when it covers everyone and totals 100, otherwise equal", () => {
        const weights = ["u1", "u2", "u3", "u4"].map((userId) => ({ userId, value: 25 }));
        expect(snapshotSplit(withSplit({ type: "percent", weights })).splitType).toBe("percent");
        expect(snapshotSplit(withSplit({ type: "percent", weights: weights.slice(1) })).splitType).toBe("equal");
    });
    test("a group without its member list can't be used", () => {
        expect(() => buildExpenseDraft({ group: { _id: "g1" }, description: "x", amount: 1 })).toThrow("Open this group once");
    });
    test("every expense gets its own reference the server accepts", () => {
        const ids = Array.from({ length: 500 }, () => draft().clientId);
        expect(new Set(ids).size).toBe(500);
        expect(ids.every((id) => /^[A-Za-z0-9_-]{8,64}$/.test(id))).toBe(true);
    });
});

describe("when syncing is tried", () => {
    beforeEach(() => jest.useFakeTimers());
    afterEach(() => jest.useRealTimers());

    test("waits longer after each failure, resets on reconnect, stops when empty", async () => {
        let remaining = 1;
        const sync = jest.fn(async () => ({ remaining }));
        const scheduler = createScheduler({ sync });
        await scheduler.now();
        expect(sync).toHaveBeenCalledTimes(1);
        await jest.advanceTimersByTimeAsync(FIRST_DELAY_MS);
        expect(sync).toHaveBeenCalledTimes(2);
        await jest.advanceTimersByTimeAsync(FIRST_DELAY_MS); // not yet: the gap doubled
        expect(sync).toHaveBeenCalledTimes(2);
        await jest.advanceTimersByTimeAsync(FIRST_DELAY_MS);
        expect(sync).toHaveBeenCalledTimes(3);
        await jest.advanceTimersByTimeAsync(MAX_DELAY_MS * 3);
        const before = sync.mock.calls.length;
        remaining = 0;
        await scheduler.now();
        await jest.advanceTimersByTimeAsync(MAX_DELAY_MS * 3);
        expect(sync).toHaveBeenCalledTimes(before + 1);
        scheduler.stop();
        scheduler.later();
        await jest.advanceTimersByTimeAsync(MAX_DELAY_MS);
        expect(sync).toHaveBeenCalledTimes(before + 1);
    });
});
