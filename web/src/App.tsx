import { useEffect, useMemo, useState } from "react";
import { BrowserRouter, Navigate, Route, Routes } from "react-router-dom";
import { createApi } from "./api/client";
import type { PublicConfig } from "./api/types";
import { SessionContext, type Session } from "./auth/AuthContext";
import type { AuthService, AuthUser } from "./auth/types";
import { Layout } from "./components/Layout";
import { ToastProvider } from "./components/Toast";
import { AdminPage } from "./pages/AdminPage";
import { HistoryPage } from "./pages/HistoryPage";
import { LoginPage } from "./pages/LoginPage";
import { ReportPage } from "./pages/ReportPage";
import { SettingsPage } from "./pages/SettingsPage";
import { TripsPage } from "./pages/TripsPage";

type State =
  | { phase: "loading" }
  | { phase: "error"; message: string }
  | { phase: "signed-out"; auth: AuthService; config: PublicConfig; error: string | null; busy: boolean }
  | { phase: "signed-in"; auth: AuthService; config: PublicConfig; user: AuthUser };

async function loadConfig(): Promise<PublicConfig> {
  const res = await fetch("/config.json", { cache: "no-store" });
  if (!res.ok) throw new Error(`Configurazione non disponibile (${res.status})`);
  return res.json();
}

async function createAuth(config: PublicConfig): Promise<AuthService> {
  // Fake login only in builds made for screenshots / UI development.
  if (import.meta.env.VITE_FAKE_AUTH === "true") {
    const { FakeAuth } = await import("./auth/fake");
    return new FakeAuth();
  }
  if (!config.msalClientId || !config.tenantId) throw new Error("Login Microsoft non configurato (WEB_CLIENT_ID).");
  const { MsalAuth } = await import("./auth/msal");
  return new MsalAuth(config);
}

export function App() {
  const [state, setState] = useState<State>({ phase: "loading" });

  useEffect(() => {
    (async () => {
      try {
        const config = await loadConfig();
        const auth = await createAuth(config);
        const user = await auth.init();
        setState(user ? { phase: "signed-in", auth, config, user } : { phase: "signed-out", auth, config, error: null, busy: false });
      } catch (e) {
        setState({ phase: "error", message: (e as Error).message });
      }
    })();
  }, []);

  const session = useMemo<Session | null>(() => {
    if (state.phase !== "signed-in") return null;
    return {
      user: state.user,
      config: state.config,
      api: createApi(() => state.auth.getToken()),
      logout: () => {
        void state.auth.logout().then(() =>
          setState({ phase: "signed-out", auth: state.auth, config: state.config, error: null, busy: false }),
        );
      },
    };
  }, [state]);

  if (state.phase === "loading") return <div className="splash"><div className="progress" /></div>;
  if (state.phase === "error")
    return (
      <div className="splash">
        <p className="error-text">{state.message}</p>
        <button className="btn outline" onClick={() => window.location.reload()}>
          Riprova
        </button>
      </div>
    );
  if (state.phase === "signed-out") {
    return (
      <LoginPage
        busy={state.busy}
        error={state.error}
        onLogin={async () => {
          setState({ ...state, busy: true, error: null });
          try {
            await state.auth.login();
            const user = await state.auth.init();
            if (user) setState({ phase: "signed-in", auth: state.auth, config: state.config, user });
          } catch (e) {
            setState({ ...state, busy: false, error: (e as Error).message });
          }
        }}
      />
    );
  }

  return (
    <SessionContext.Provider value={session}>
      <ToastProvider>
        <BrowserRouter>
          <Routes>
            <Route element={<Layout />}>
              <Route index element={<ReportPage />} />
              <Route path="trasferte" element={<TripsPage />} />
              <Route path="riepilogo" element={<HistoryPage />} />
              <Route path="impostazioni" element={<SettingsPage />} />
              <Route path="admin" element={<AdminPage />} />
              <Route path="*" element={<Navigate to="/" replace />} />
            </Route>
          </Routes>
        </BrowserRouter>
      </ToastProvider>
    </SessionContext.Provider>
  );
}
