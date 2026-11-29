// Decides when to try syncing: as soon as something suggests the connection is
// back, and otherwise on a slowly growing timer while anything is waiting.
// (Runs only while the app is open.)

export const FIRST_DELAY_MS = 15000;
export const MAX_DELAY_MS = 5 * 60 * 1000;

export function createScheduler({ sync }) {
    let timer = null;
    let failures = 0;
    let stopped = false;

    const clear = () => { clearTimeout(timer); timer = null; };

    const schedule = () => {
        if (stopped || timer) return;
        const delay = Math.min(FIRST_DELAY_MS * 2 ** failures, MAX_DELAY_MS);
        timer = setTimeout(async () => {
            timer = null;
            failures += 1;
            await run();
        }, delay);
    };

    const run = async () => {
        if (stopped) return;
        let remaining = 1;
        try { ({ remaining } = await sync()); } catch { /* database busy or similar: try again later */ }
        if (stopped) return;
        if (remaining) schedule();
        else { failures = 0; clear(); }
    };

    return {
        /** Try immediately (app opened, back to foreground, network returned). */
        now() { failures = 0; clear(); return run(); },
        /** Something is waiting: make sure a later try is booked. */
        later: schedule,
        stop() { stopped = true; clear(); },
    };
}
