"use client";

import { createContext, useCallback, useContext, useEffect, useRef, useState } from "react";
import { api, ApiError } from "./api";
import type { User } from "./types";

interface AuthState {
  user: User | null;
  loading: boolean;
  sessionError: string;
  refreshSession: () => Promise<void>;
  login: (email: string, password: string) => Promise<void>;
  signup: (name: string, email: string, password: string) => Promise<void>;
  logout: () => Promise<void>;
}

const AuthContext = createContext<AuthState | null>(null);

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
        try {
          setUser(await api.me());
        } catch (err) {
          if (!(err instanceof ApiError) || err.status !== 401) throw err;
          await api.demoLogin();
          setUser(await api.me());
        }
      } catch (err) {
        setUser(null);
        setSessionError(
          err instanceof ApiError && err.status === 401
            ? "The browser did not accept the demo session cookie."
            : "Could not connect to the meeting server.",
        );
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
    setSessionError("");
  }, []);

  const signup = useCallback(async (name: string, email: string, password: string) => {
    setUser(await api.signup(name, email, password));
    setSessionError("");
  }, []);

  const logout = useCallback(async () => {
    await api.logout();
    // Return to the demo account so the dashboard stays usable, matching
    // the brief's default-user assumption.
    setUser(await api.demoLogin());
  }, []);

  return (
    <AuthContext.Provider value={{ user, loading, sessionError, refreshSession, login, signup, logout }}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth(): AuthState {
  const context = useContext(AuthContext);
  if (!context) throw new Error("useAuth must be used inside AuthProvider");
  return context;
}
