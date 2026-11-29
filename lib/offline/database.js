import { createSqliteStore } from "./store";

export const store = createSqliteStore(() => {
    // Loaded on first use, so importing a screen never needs the native module.
    const SQLite = require("expo-sqlite");
    return SQLite.openDatabaseAsync("splitease-offline.db");
});
