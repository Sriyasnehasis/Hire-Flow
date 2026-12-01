import { create } from "zustand";
import { clearApiCache } from "@/lib/api";

interface AuthState {
  token: string | null;
  user: any | null;
  setToken: (token: string) => void;
  setUser: (user: any) => void;
  logout: () => void;
  /** Re-read localStorage and sync the store. Call after any direct localStorage write. */
  hydrateAuth: () => void;
}

const hasStorage = () =>
  typeof window !== "undefined" && typeof window.localStorage !== "undefined";

const readToken = (): string | null => (hasStorage() ? window.localStorage.getItem("token") : null);

const readUser = (): any | null => {
  if (!hasStorage()) return null;
  try {
    return JSON.parse(window.localStorage.getItem("user") || "null");
  } catch {
    // Corrupt/legacy value — clear it so the app can recover instead of crashing.
    window.localStorage.removeItem("user");
    return null;
  }
};

export const useAuthStore = create<AuthState>((set) => ({
  token: readToken(),
  user: readUser(),
  setToken: (token: string) => {
    if (hasStorage()) window.localStorage.setItem("token", token);
    // A new session must never read the previous user's cached responses.
    clearApiCache();
    set({ token });
  },
  setUser: (user: any) => {
    if (hasStorage()) window.localStorage.setItem("user", JSON.stringify(user));
    set({ user });
  },
  logout: () => {
    if (hasStorage()) {
      window.localStorage.removeItem("token");
      window.localStorage.removeItem("user");
    }
    clearApiCache();
    set({ token: null, user: null });
  },
  hydrateAuth: () => set({ token: readToken(), user: readUser() }),
}));

// Custom hook for easy access
export const useAuth = () => {
  const token = useAuthStore((state) => state.token);
  const user = useAuthStore((state) => state.user);
  const setToken = useAuthStore((state) => state.setToken);
  const setUser = useAuthStore((state) => state.setUser);
  const logout = useAuthStore((state) => state.logout);
  const hydrateAuth = useAuthStore((state) => state.hydrateAuth);

  return { token, user, setToken, setUser, logout, hydrateAuth };
};
