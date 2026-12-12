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
  demoLogin: () => Promise<void>;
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
        setUser(await api.me());
      } catch (err) {
        // Strict production auth: never silently sign anyone in. A 401 just
        // means "signed out"; pages decide whether to redirect to /login.
        setUser(null);
        if (!(err instanceof ApiError) || err.status !== 401) {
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
    setSessionError("");
  }, []);

  const signup = useCallback(async (name: string, email: string, password: string) => {
    setUser(await api.signup(name, email, password));
    setSessionError("");
  }, []);

  const demoLogin = useCallback(async () => {
    setUser(await api.demoLogin());
    setSessionError("");
  }, []);

  const logout = useCallback(async () => {
    await api.logout();
    setUser(null);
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
