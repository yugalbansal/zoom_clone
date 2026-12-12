"use client";

import { createContext, useCallback, useContext, useEffect, useRef, useState } from "react";
import { api, ApiError, getToken, SESSION_EXPIRED_EVENT, setToken } from "./api";
import type { User } from "./types";

interface AuthState {
  user: User | null;
  loading: boolean;
  sessionError: string;
  refreshSession: () => Promise<void>;
  login: (email: string, password: string) => Promise<void>;
  signup: (name: string, email: string, password: string) => Promise<void>;
  demoLogin: () => Promise<void>;
  logout: () => Promise<void>;
}

const AuthContext = createContext<AuthState | null>(null);

/*
 * The assignment says to assume a default user is logged in. A visitor with
 * no session is signed in as the seeded default user automatically, unless
 * they explicitly signed out in this browser; then the login page is shown
 * until they sign in again (or pick the demo account).
 */
const SIGNED_OUT_KEY = "zc:signed-out";

function explicitlySignedOut(): boolean {
  try {
    return window.localStorage.getItem(SIGNED_OUT_KEY) === "1";
  } catch {
    return false;
  }
}

function rememberSignedOut(value: boolean): void {
  try {
    if (value) window.localStorage.setItem(SIGNED_OUT_KEY, "1");
    else window.localStorage.removeItem(SIGNED_OUT_KEY);
  } catch {
    // Without storage the default user simply signs in again next visit.
  }
}

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(true);

  const [sessionError, setSessionError] = useState("");
  const pendingSession = useRef<Promise<void> | null>(null);

  const refreshSession = useCallback(() => {
    if (pendingSession.current) return pendingSession.current;
    setLoading(true);
    setSessionError("");
    // A token existed before this check: its 401 means an expired or
    // revoked real session. Silently swapping that user into the shared
    // demo account would put their work in a workspace every visitor
    // shares, so only a visitor with no token at all gets demo sign-in.
    const hadToken = getToken() !== null;
    pendingSession.current = (async () => {
      try {
        setUser(await api.me());
      } catch (err) {
        if (err instanceof ApiError && err.status === 401) {
          // A stale or revoked token must not shadow a fresh sign-in.
          setToken(null);
          if (hadToken) {
            setUser(null);
            setSessionError("Your session expired or was signed out. Please sign in again.");
            return;
          }
          if (!explicitlySignedOut()) {
            try {
              setUser(await api.demoLogin());
              return;
            } catch {
              // Fall through to the signed-out state below.
            }
          }
          setUser(null);
        } else {
          setUser(null);
          setSessionError("Could not connect to the meeting server.");
        }
      } finally {
        setLoading(false);
        pendingSession.current = null;
      }
    })();
    return pendingSession.current;
  }, []);

  useEffect(() => { void refreshSession(); }, [refreshSession]);

  // A 401 mid-session (expired/revoked) clears the signed-in shell and
  // sends the user to sign in, returning to the page they were on.
  useEffect(() => {
    function onExpired() {
      setUser(null);
      setSessionError("Your session expired or was signed out. Please sign in again.");
      const path = window.location.pathname;
      const publicPaths = ["/", "/login", "/signup", "/join", "/support", "/test"];
      const isPublic = publicPaths.includes(path) || path.startsWith("/j/") || path.startsWith("/book/") || path.startsWith("/poll/");
      if (!isPublic) {
        window.location.assign(`/login?next=${encodeURIComponent(path)}`);
      }
    }
    window.addEventListener(SESSION_EXPIRED_EVENT, onExpired);
    return () => window.removeEventListener(SESSION_EXPIRED_EVENT, onExpired);
  }, []);

  const login = useCallback(async (email: string, password: string) => {
    setUser(await api.login(email, password));
    rememberSignedOut(false);
    setSessionError("");
  }, []);

  const signup = useCallback(async (name: string, email: string, password: string) => {
    setUser(await api.signup(name, email, password));
    rememberSignedOut(false);
    setSessionError("");
  }, []);

  const demoLogin = useCallback(async () => {
    setUser(await api.demoLogin());
    rememberSignedOut(false);
    setSessionError("");
  }, []);

  const logout = useCallback(async () => {
    rememberSignedOut(true);
    // Meeting entries hold passcodes; they must not survive sign-out.
    try {
      for (let i = window.sessionStorage.length - 1; i >= 0; i--) {
        const key = window.sessionStorage.key(i);
        if (key?.startsWith("meeting-entry:")) window.sessionStorage.removeItem(key);
      }
    } catch {
      // Storage unavailable; nothing to clear.
    }
    try {
      await api.logout();
    } finally {
      setUser(null);
    }
    setSessionError("");
  }, []);

  return (
    <AuthContext.Provider value={{ user, loading, sessionError, refreshSession, login, signup, demoLogin, logout }}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth(): AuthState {
  const context = useContext(AuthContext);
  if (!context) throw new Error("useAuth must be used inside AuthProvider");
  return context;
}
