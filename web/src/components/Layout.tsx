import { useEffect, useState } from "react";
import { NavLink, Outlet, useLocation } from "react-router-dom";
import { useSession } from "../auth/AuthContext";
import { isIos, isStandalone } from "../lib/pwa";
import { Icon, type IconName } from "./Icon";

const NAV: { to: string; label: string; icon: IconName; end: boolean }[] = [
  { to: "/", label: "Rapportino", icon: "edit", end: true },
  { to: "/trasferte", label: "Trasferte", icon: "car", end: false },
  { to: "/riepilogo", label: "Riepilogo", icon: "list", end: false },
  { to: "/impostazioni", label: "Impostazioni", icon: "tune", end: false },
];

export function Layout() {
  const { api, user } = useSession();
  const location = useLocation();
  const [pending, setPending] = useState(0);
  const [hideInstall, setHideInstall] = useState(() => {
    try {
      return localStorage.getItem("hideInstallHint") === "1";
    } catch {
      return false;
    }
  });

  // Badge with the trips waiting for my confirmation, refreshed on every navigation.
  useEffect(() => {
    api
      .trips(true)
      .then((t) => setPending(t.length))
      .catch(() => undefined);
  }, [api, location.pathname]);

  const showInstall = isIos() && !isStandalone() && !hideInstall;

  return (
    <div className="shell">
      <aside className="sidebar">
        <div className="brand">
          <img src="/icons/icon.svg" alt="" width={32} height={32} />
          <span>GB Attività</span>
        </div>
        <nav>
          {NAV.map((n) => (
            <NavLink key={n.to} to={n.to} end={n.end} className="nav-item">
              <span className="nav-icon">
                <Icon name={n.icon} />
              </span>
              <span>{n.label}</span>
              {n.to === "/trasferte" && pending > 0 && <span className="badge">{pending}</span>}
            </NavLink>
          ))}
        </nav>
        <div className="sidebar-user">
          <strong>{user.name ?? user.email}</strong>
          <small>{user.email}</small>
        </div>
      </aside>

      <main className="content">
        {showInstall && (
          <div className="banner">
            <span>
              Installa l'app: tocca <b>Condividi</b> ⬆️ e poi <b>Aggiungi alla schermata Home</b> per ricevere le
              notifiche.
            </span>
            <button
              className="icon-btn"
              aria-label="Nascondi"
              onClick={() => {
                setHideInstall(true);
                try {
                  localStorage.setItem("hideInstallHint", "1");
                } catch {
                  /* private mode */
                }
              }}
            >
              ✕
            </button>
          </div>
        )}
        <Outlet />
      </main>

      <nav className="tabbar">
        {NAV.map((n) => (
          <NavLink key={n.to} to={n.to} end={n.end} className="tab">
            <span className="nav-icon">
              <Icon name={n.icon} />
              {n.to === "/trasferte" && pending > 0 && <span className="badge dot">{pending}</span>}
            </span>
            <span>{n.label}</span>
          </NavLink>
        ))}
      </nav>
    </div>
  );
}
