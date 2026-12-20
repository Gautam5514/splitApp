// context/AuthContext.jsx
import { setAuthToken } from "@/lib/api";
import { auth } from "@/lib/firebaseClient";
import { clearCache } from "@/lib/offline";
import { unregisterStoredPushToken } from "@/lib/pushNotifications";
import AsyncStorage from "@react-native-async-storage/async-storage";
import * as SecureStore from "expo-secure-store";
import { onIdTokenChanged, signOut } from "firebase/auth";
import { createContext, useContext, useEffect, useState } from "react";
import { Platform } from "react-native";

const AuthContext = createContext();

// Only these mean the account itself is no longer valid. Anything else (mostly
// no internet) must leave the user signed in.
const SIGNED_OUT_CODES = new Set([
  "auth/user-token-expired", "auth/user-disabled", "auth/user-not-found", "auth/invalid-user-token",
]);

// Screen data saved for instant and offline display. Cleared on logout so the
// next account on this phone never sees it.
const SAVED_SCREEN_DATA = [
  "analytics_cache_v1", "me_cache_v1", "profile_cache_v1", "groups_cache_v1", "chat_contacts_cache_v1",
];

export function AuthProvider({ children }) {
  const [token, setToken] = useState(null);
  const [loading, setLoading] = useState(true);

  // Platform-specific storage functions
  const setStorageItem = async (key, value) => {
    try {
      if (Platform.OS === "web") {
        localStorage.setItem(key, value);
      } else {
        await SecureStore.setItemAsync(key, value);
      }
    } catch (e) {
      console.error("Error setting storage item", e);
    }
  };

  const deleteStorageItem = async (key) => {
    try {
      if (Platform.OS === "web") {
        localStorage.removeItem(key);
      } else {
        await SecureStore.deleteItemAsync(key);
      }
    } catch (e) {
      console.error("Error deleting storage item", e);
    }
  };

  const getStorageItem = async (key) => {
    try {
      if (Platform.OS === "web") {
        return localStorage.getItem(key);
      } else {
        return await SecureStore.getItemAsync(key);
      }
    } catch (e) {
      console.error("Error getting storage item", e);
      return null;
    }
  };

  // Sync state and storage
  const updateAuthToken = async (newToken) => {
    if (newToken) {
      await setStorageItem("token", newToken);
      setAuthToken(newToken);
      setToken(newToken);
    } else {
      await deleteStorageItem("token");
      setAuthToken(null);
      setToken(null);
    }
  };

  // 1. Initial Load from Storage (Optimistic UI)
  useEffect(() => {
    const loadStoredToken = async () => {
      const stored = await getStorageItem("token");
      if (stored) {
        setToken(stored);
        setAuthToken(stored);
      }
    };
    loadStoredToken();
  }, []);

  // 2. Firebase Listener (Source of Truth)
  useEffect(() => {
    // onIdTokenChanged triggers on sign-in, sign-out, AND token refresh
    const unsub = onIdTokenChanged(auth, async (user) => {
      if (user) {
        // Already signed in: open the app now rather than waiting on the network.
        const stored = await getStorageItem("token");
        if (stored) {
          setToken(stored);
          setLoading(false);
        }
        try {
          // Force refresh if needed, but usually getIdToken() is efficient
          const idToken = await user.getIdToken();
          if (auth.currentUser?.uid === user.uid) await updateAuthToken(idToken);
        } catch (error) {
          console.warn("Couldn't refresh the login token:", error?.code || error?.message);
          if (SIGNED_OUT_CODES.has(error?.code)) await updateAuthToken(null);
          // Offline with an expired token: requests renew it once back online.
          else if (!stored) setToken("offline-session");
        }
      } else {
        await updateAuthToken(null);
      }
      setLoading(false);
    });

    return () => unsub();
  }, []);

  const logout = async () => {
    try {
      const owner = auth.currentUser?.uid;
      await unregisterStoredPushToken();
      await signOut(auth); // Properly sign out from Firebase
      // Unsynced expenses are kept (per account); saved screen data is not.
      await Promise.all([clearCache(owner), AsyncStorage.multiRemove(SAVED_SCREEN_DATA)]).catch(() => {});
      // Home-screen widgets show names and amounts, so blank them too.
      await require("@/lib/homeScreenWidget").clearHomeWidgets().catch(() => {});
      // The listener will handle the state update (user becomes null)
    } catch (error) {
      console.error("Logout failed:", error);
      // Fallback manual cleanup
      await updateAuthToken(null);
    }
  };

  return (
    <AuthContext.Provider value={{ token, saveToken: updateAuthToken, logout, loading }}>
      {children}
    </AuthContext.Provider>
  );
}

export const useAuth = () => useContext(AuthContext);
