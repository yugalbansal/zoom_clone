"use client";

import { createContext, useCallback, useContext, useEffect, useRef, useState } from "react";
import { api, ApiError, setToken } from "./api";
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
    pendingSession.current = (async () => {
      try {
        setUser(await api.me());
      } catch (err) {
        if (err instanceof ApiError && err.status === 401) {
          // A stale or revoked token must not shadow a fresh sign-in.
          setToken(null);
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
