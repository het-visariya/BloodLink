import React, { createContext, useCallback, useContext, useEffect, useState } from "react";
import * as api from "@/services/api";

/**
 * Auth context backed by the mock api layer. Persists the current user via
 * localStorage inside the api module. Exposes login/register/logout.
 */
const AuthCtx = createContext(null);

export function AuthProvider({ children }) {
  const [user, setUser] = useState(() => api.getCurrentUser());
  const [loading, setLoading] = useState(false);

  // Keep in sync with other tabs / demo reset.
  useEffect(() => {
    function onStorage() {
      setUser(api.getCurrentUser());
    }
    window.addEventListener("storage", onStorage);
    return () => window.removeEventListener("storage", onStorage);
  }, []);

  const doLogin = useCallback(async (payload) => {
    setLoading(true);
    try {
      const u = await api.login(payload);
      setUser(u);
      return u;
    } finally {
      setLoading(false);
    }
  }, []);

  const doRegister = useCallback(async (payload) => {
    setLoading(true);
    try {
      const u = await api.register(payload);
      // The mock only sets the current user for donors (auto-verified).
      if (u.verified) setUser(u);
      return u;
    } finally {
      setLoading(false);
    }
  }, []);

  const doLogout = useCallback(async () => {
    await api.logout();
    setUser(null);
  }, []);

  const refreshFromStorage = useCallback(() => {
    setUser(api.getCurrentUser());
  }, []);

  return (
    <AuthCtx.Provider
      value={{ user, loading, login: doLogin, register: doRegister, logout: doLogout, refreshFromStorage }}
    >
      {children}
    </AuthCtx.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(AuthCtx);
  if (!ctx) throw new Error("useAuth must be used inside <AuthProvider>");
  return ctx;
}
