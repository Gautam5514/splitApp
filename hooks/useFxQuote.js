import { api } from "@/lib/api";
import { amountProblem, requestQuote } from "@/lib/fx";
import { useEffect, useRef, useState } from "react";

/**
 * Live server preview of a foreign-currency bill, refreshed (debounced) as the
 * user types. mode: "reference" (published rate), "manual_rate" or
 * "actual_debit". `quote` is only returned while it still matches the inputs,
 * so a save can never use numbers the user isn't looking at.
 */
export default function useFxQuote({ groupId, enabled, amount, currency, date, mode, manualRate, charged, refresh = 0, delay = 450 }) {
    const key = [amount, currency, date, mode, mode === "manual_rate" ? manualRate : "", mode === "actual_debit" ? charged : "", refresh].join("|");
    const [state, setState] = useState({ key: null, quote: null, error: null, loading: false });
    const seq = useRef(0);

    useEffect(() => {
        const ready = enabled && !amountProblem(amount, currency)
            && (mode !== "manual_rate" || Number(manualRate) > 0)
            && (mode !== "actual_debit" || Number(charged) > 0);
        if (!ready) {
            seq.current += 1;
            setState({ key, quote: null, error: null, loading: false });
            return undefined;
        }
        const mine = ++seq.current;
        setState((s) => ({ ...s, key, loading: true, error: null }));
        const timer = setTimeout(async () => {
            const body = { amount: String(amount).trim(), currency, date };
            if (mode === "manual_rate") body.override = { type: "manual_rate", rate: String(manualRate).trim() };
            if (mode === "actual_debit") body.override = { type: "actual_debit", groupAmount: String(charged).trim() };
            try {
                const quote = await requestQuote(api, groupId, body);
                if (mine === seq.current) setState({ key, quote, error: null, loading: false });
            } catch (err) {
                if (mine !== seq.current) return;
                const data = err?.response?.data || {};
                setState({
                    key, quote: null, loading: false,
                    error: { code: data.code || (err?.response ? "FX_ERROR" : "FX_OFFLINE"), field: data.field || null,
                        message: data.message || "Couldn't get the rate. Enter it yourself or use the amount charged." },
                });
            }
        }, delay);
        return () => clearTimeout(timer);
    }, [key, enabled]); // eslint-disable-line react-hooks/exhaustive-deps

    const current = state.key === key;
    return {
        quote: current ? state.quote : null,
        error: current ? state.error : null,
        loading: !current || state.loading,
    };
}
