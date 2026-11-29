import { useAuth } from "@/context/AuthContext";
import { startAutoSync } from "@/lib/offline";
import { useEffect } from "react";

/** Mounted once: keeps waiting expenses syncing while someone is signed in. */
export default function OfflineSync() {
    const { token, loading } = useAuth();
    const signedIn = !!token && !loading;
    useEffect(() => (signedIn ? startAutoSync() : undefined), [signedIn]);
    return null;
}
