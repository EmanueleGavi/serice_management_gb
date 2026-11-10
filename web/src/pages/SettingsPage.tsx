import { useEffect, useState } from "react";
import type { Preferences } from "../api/types";
import { useSession } from "../auth/AuthContext";
import { useToast } from "../components/Toast";
import { disablePush, enablePush, isIos, pushState, type PushState } from "../lib/pwa";

const PUSH_TEXT: Record<PushState, string> = {
  unsupported: "Questo browser non supporta le notifiche push.",
  "needs-install": "Su iPhone/iPad le notifiche funzionano solo dall'app installata: Condividi → Aggiungi alla schermata Home, poi apri l'app dall'icona.",
  denied: "Notifiche bloccate: riattivale nelle impostazioni del browser/dispositivo.",
  off: "Notifiche non attive su questo dispositivo.",
  on: "Notifiche attive su questo dispositivo.",
};

export function SettingsPage() {
  const { api, user, config, logout } = useSession();
  const toast = useToast();
  const [prefs, setPrefs] = useState<Preferences | null>(null);
  const [push, setPush] = useState<PushState>("off");
  const [newTime, setNewTime] = useState("17:30");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    api.profile().then((p) => setPrefs(p.preferences), (e: Error) => toast(e.message, "error"));
    pushState().then(setPush, () => setPush("unsupported"));
  }, [api, toast]);

  const save = async (next: Preferences) => {
    setPrefs(next);
    try {
      setPrefs(await api.savePreferences(next));
      toast("Impostazioni salvate");
    } catch (e) {
      toast((e as Error).message, "error");
    }
  };

  const togglePush = async () => {
    setBusy(true);
    try {
      if (push === "on") await disablePush(api);
      else await enablePush(api, config.pushPublicKey!);
      setPush(await pushState());
    } catch (e) {
      toast((e as Error).message, "error");
    } finally {
      setBusy(false);
    }
  };

  if (!prefs) return <div className="page"><div className="progress" /></div>;
  const times = [...prefs.reminderTimes].sort();

  return (
    <div className="page narrow">
      <header className="page-head">
        <h1>Impostazioni</h1>
      </header>

      <section className="card">
        <h2>{user.name ?? user.email}</h2>
        <p className="muted">{user.email}</p>
      </section>

      <section className="card">
        <h2>Promemoria</h2>
        <p className="muted small">Se a questi orari non hai ancora inserito rapportini, ricevi un promemoria.</p>
        <ul className="time-list">
          {times.map((t) => (
            <li key={t}>
              <span className="time">{t}</span>
              <button
                className="btn text small"
                onClick={() => save({ ...prefs, reminderTimes: prefs.reminderTimes.filter((x) => x !== t) })}
              >
                Rimuovi
              </button>
            </li>
          ))}
          {times.length === 0 && <li className="muted">Nessun orario</li>}
        </ul>
        <div className="row gap">
          <input className="input w-auto" type="time" value={newTime} onChange={(e) => setNewTime(e.target.value)} />
          <button
            className="btn outline small"
            disabled={!newTime || times.includes(newTime)}
            onClick={() => save({ ...prefs, reminderTimes: [...prefs.reminderTimes, newTime] })}
          >
            Aggiungi orario
          </button>
        </div>
        <label className="switch">
          <input type="checkbox" checked={prefs.weekdaysOnly} onChange={(e) => save({ ...prefs, weekdaysOnly: e.target.checked })} />
          <span>Solo giorni feriali (lun-ven)</span>
        </label>
        <label className="switch">
          <input type="checkbox" checked={prefs.emailReminders} onChange={(e) => save({ ...prefs, emailReminders: e.target.checked })} />
          <span>Promemoria via email</span>
        </label>
        <label className="switch">
          <input type="checkbox" checked={prefs.pushReminders} onChange={(e) => save({ ...prefs, pushReminders: e.target.checked })} />
          <span>Promemoria con notifica push (web/iPhone)</span>
        </label>
        <label className="switch">
          <input
            type="checkbox"
            checked={prefs.emailConfirmations}
            onChange={(e) => save({ ...prefs, emailConfirmations: e.target.checked })}
          />
          <span>Email di conferma per ogni rapportino</span>
        </label>
      </section>

      <section className="card">
        <h2>Notifiche su questo dispositivo</h2>
        <p className="muted small">{PUSH_TEXT[push]}</p>
        {config.pushPublicKey ? (
          (push === "on" || push === "off") && (
            <button className="btn outline" disabled={busy} onClick={togglePush}>
              {push === "on" ? "Disattiva notifiche" : "Attiva notifiche"}
            </button>
          )
        ) : (
          <p className="muted small">Le notifiche push non sono configurate sul server.</p>
        )}
        {isIos() && push === "on" && <p className="muted small">Richiede iOS 16.4 o successivo.</p>}
      </section>

      <button className="btn outline block" onClick={logout}>
        Esci
      </button>
    </div>
  );
}
