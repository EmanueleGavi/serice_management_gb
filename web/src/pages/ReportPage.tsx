import { useCallback, useEffect, useRef, useState } from "react";
import type { Activity, Catalog } from "../api/types";
import { useSession } from "../auth/AuthContext";
import { ColleaguePicker } from "../components/ColleaguePicker";
import { Combobox } from "../components/Combobox";
import { Icon } from "../components/Icon";
import { Pill, StatusPill } from "../components/StatusPill";
import { useToast } from "../components/Toast";
import {
  afterSave,
  applyDraft,
  emptyForm,
  formMinutes,
  toRequest,
  validate,
  withCustomer,
  withProject,
  type FormErrors,
  type ReportForm,
} from "../lib/report";
import { startDictation, speechSupported, type Dictation } from "../lib/speech";
import { formatMinutes, isoDate } from "../lib/time";

const EMPTY_CATALOG: Catalog = { customers: [], projects: [], activityTypes: [], aiEnabled: false };

export function ReportPage() {
  const { api, config } = useSession();
  const toast = useToast();
  const [catalog, setCatalog] = useState<Catalog>(EMPTY_CATALOG);
  const [catalogError, setCatalogError] = useState<string | null>(null);
  const [form, setForm] = useState<ReportForm>(() => emptyForm());
  const [errors, setErrors] = useState<FormErrors>({});
  const [listening, setListening] = useState(false);
  const [drafting, setDrafting] = useState(false);
  const [hint, setHint] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [picker, setPicker] = useState(false);
  const [today, setToday] = useState<Activity[]>([]);
  const dictation = useRef<Dictation | null>(null);

  const aiEnabled = catalog.aiEnabled || config.aiEnabled;

  const loadCatalog = useCallback(() => {
    setCatalogError(null);
    api.catalog().then(setCatalog, (e: Error) => setCatalogError(e.message));
  }, [api]);

  const loadDay = useCallback(
    (date: string) => api.activities(date, date).then(setToday, () => setToday([])),
    [api],
  );

  useEffect(loadCatalog, [loadCatalog]);
  useEffect(() => {
    loadDay(form.date);
  }, [loadDay, form.date]);
  useEffect(() => () => dictation.current?.stop(), []);

  const set = <K extends keyof ReportForm>(key: K, value: ReportForm[K]) => {
    setForm((f) => ({ ...f, [key]: value }));
    setErrors({});
  };

  // ---------------------------------------------------------------- voice + Ollama

  const toggleDictation = () => {
    if (listening) {
      dictation.current?.stop();
      return;
    }
    const d = startDictation({
      onText: (text) => setForm((f) => ({ ...f, transcript: text })),
      onError: (m) => toast(m, "error"),
      onEnd: () => setListening(false),
    });
    if (d) {
      dictation.current = d;
      setListening(true);
      setHint(null);
    }
  };

  const compile = async () => {
    dictation.current?.stop();
    const text = form.transcript.trim();
    if (text.length < 3) {
      toast("Detta o scrivi prima la descrizione dell'intervento", "error");
      return;
    }
    setDrafting(true);
    setHint(null);
    try {
      const draft = await api.draftReport(text);
      const { form: next, missing } = applyDraft(form, draft, catalog);
      setForm(next);
      setErrors({});
      setHint(
        missing.length
          ? `Compilato dall'assistente; mancano: ${missing.join(", ")}.`
          : "Compilato dall'assistente. Controlla i dati e salva.",
      );
    } catch (e) {
      // Fallback: the text becomes the description, the user completes the rest.
      setForm((f) => ({ ...f, description: f.description || text, fromVoice: true }));
      setHint(`Assistente non disponibile (${(e as Error).message}). Il testo è stato copiato nella descrizione.`);
    } finally {
      setDrafting(false);
    }
  };

  // ---------------------------------------------------------------- save

  const save = async () => {
    const e = validate(form, isoDate());
    setErrors(e);
    if (Object.keys(e).length) return;
    setSaving(true);
    try {
      const res = await api.createActivity(toRequest(form));
      const parts = ["Rapportino salvato"];
      if (form.isTrip && form.participants.length) parts.push(`richiesta di conferma inviata a ${form.participants.length} collega/i`);
      if (res.emailSent) parts.push("conferma inviata via email");
      toast(parts.join(" · "));
      setForm(afterSave(form));
      setHint(null);
      loadDay(form.date);
    } catch (err) {
      toast(`Salvataggio non riuscito: ${(err as Error).message}`, "error");
    } finally {
      setSaving(false);
    }
  };

  const minutes = formMinutes(form);
  const hasTimes = Boolean(form.startTime.trim() && form.endTime.trim());
  const projects = form.customer
    ? catalog.projects.filter((p) => !p.customerId || p.customerId === form.customer!.id)
    : catalog.projects;
  const dayTotal = today.reduce((s, a) => s + a.minutes, 0);

  return (
    <div className="page report-page">
      <header className="page-head">
        <h1>Nuovo rapportino</h1>
      </header>

      <div className="report-grid">
        <section className="report-main">
          <div className="card voice-card">
            <div className="voice-head">
              <div>
                <h2>{aiEnabled ? "Compilazione assistita" : "Dettatura"}</h2>
                <p className="muted">
                  {aiEnabled
                    ? "Detta o scrivi cosa hai fatto: cliente, orari, intervento, materiali, colleghi presenti."
                    : "Detta o scrivi la descrizione dell'intervento."}
                </p>
              </div>
              {speechSupported() && (
                <button
                  type="button"
                  className={`btn round ${listening ? "danger pulse" : "tonal"}`}
                  onClick={toggleDictation}
                  aria-label={listening ? "Ferma dettatura" : "Avvia dettatura"}
                  disabled={drafting}
                >
                  <Icon name={listening ? "stop" : "mic"} />
                </button>
              )}
            </div>
            <textarea
              className="input"
              rows={3}
              placeholder="Es. «Stamattina dalle 8:30 alle 12 da Acme, manutenzione impianto antincendio, sostituito il sensore fumo, ero con Luigi Verdi»"
              value={form.transcript}
              onChange={(e) => set("transcript", e.target.value)}
            />
            {!speechSupported() && (
              <p className="muted small">Suggerimento: usa il tasto 🎤 della tastiera per dettare nel riquadro.</p>
            )}
            <div className="row gap">
              {aiEnabled ? (
                <button type="button" className="btn tonal" onClick={compile} disabled={drafting || listening}>
                  <Icon name="sparkle" size={18} /> {drafting ? "Compilazione…" : "Compila il rapportino"}
                </button>
              ) : (
                <button
                  type="button"
                  className="btn tonal"
                  onClick={() => setForm((f) => ({ ...f, description: f.transcript, fromVoice: true }))}
                  disabled={!form.transcript.trim()}
                >
                  Usa come descrizione
                </button>
              )}
            </div>
            {drafting && <div className="progress" />}
            {hint && <p className="hint">{hint}</p>}
          </div>

          {catalogError && (
            <div className="banner error">
              <span>{catalogError}</span>
              <button className="btn text" onClick={loadCatalog}>
                Riprova
              </button>
            </div>
          )}

          <form
            className="card form"
            onSubmit={(e) => {
              e.preventDefault();
              void save();
            }}
          >
            <div className="grid-4">
              <div className="field">
                <label htmlFor="date">Data</label>
                <input
                  id="date"
                  className="input"
                  type="date"
                  max={isoDate()}
                  value={form.date}
                  onChange={(e) => set("date", e.target.value)}
                  aria-invalid={Boolean(errors.date)}
                />
              </div>
              <div className="field">
                <label htmlFor="start">Inizio</label>
                <input
                  id="start"
                  className="input"
                  type="time"
                  value={form.startTime}
                  onChange={(e) => set("startTime", e.target.value)}
                  aria-invalid={Boolean(errors.time)}
                />
              </div>
              <div className="field">
                <label htmlFor="end">Fine</label>
                <input
                  id="end"
                  className="input"
                  type="time"
                  value={form.endTime}
                  onChange={(e) => set("endTime", e.target.value)}
                  aria-invalid={Boolean(errors.time)}
                />
              </div>
              <div className="field">
                <label htmlFor="duration">Ore</label>
                <input
                  id="duration"
                  className="input"
                  inputMode="decimal"
                  placeholder="3:30"
                  disabled={hasTimes}
                  value={hasTimes ? (minutes ? formatMinutes(minutes) : "") : form.duration}
                  onChange={(e) => set("duration", e.target.value)}
                  aria-invalid={Boolean(errors.time)}
                />
              </div>
            </div>
            {(errors.date || errors.time) && <p className="error-text">{errors.date ?? errors.time}</p>}

            <div className="grid-3">
              <Combobox
                label="Cliente"
                items={catalog.customers}
                value={form.customer}
                onChange={(c) => setForm((f) => withCustomer(f, c))}
                itemLabel={(c) => c.name}
                itemDetail={(c) => c.code}
              />
              <Combobox
                label="Commessa"
                items={projects}
                value={form.project}
                onChange={(p) => setForm((f) => withProject(f, p, catalog))}
                itemLabel={(p) => p.name}
                itemDetail={(p) => [p.code, p.customerName].filter(Boolean).join(" · ")}
              />
              <Combobox
                label="Tipo di attività"
                items={catalog.activityTypes}
                value={form.activityType}
                onChange={(t) => set("activityType", t)}
                itemLabel={(t) => t.name}
              />
            </div>

            <div className="field">
              <label htmlFor="location">Luogo dell'intervento</label>
              <input id="location" className="input" value={form.location} onChange={(e) => set("location", e.target.value)} />
            </div>
            <div className="field">
              <label htmlFor="description">Descrizione intervento</label>
              <textarea
                id="description"
                className="input"
                rows={4}
                value={form.description}
                onChange={(e) => set("description", e.target.value)}
                aria-invalid={Boolean(errors.description)}
              />
              {errors.description && <p className="error-text">{errors.description}</p>}
            </div>
            <div className="field">
              <label htmlFor="materials">Materiali / ricambi utilizzati</label>
              <textarea
                id="materials"
                className="input"
                rows={2}
                value={form.materials}
                onChange={(e) => set("materials", e.target.value)}
              />
            </div>

            <div className="row wrap gap">
              <label className="switch">
                <input type="checkbox" checked={form.billable} onChange={(e) => set("billable", e.target.checked)} />
                <span>Fatturabile</span>
              </label>
              <label className="switch">
                <input
                  type="checkbox"
                  checked={form.isTrip}
                  onChange={(e) =>
                    setForm((f) => ({ ...f, isTrip: e.target.checked, tripDestination: f.tripDestination || f.location }))
                  }
                />
                <span>Trasferta con colleghi</span>
              </label>
            </div>

            {form.isTrip && (
              <div className="trip-box">
                <div className="field">
                  <label htmlFor="destination">Destinazione trasferta</label>
                  <input
                    id="destination"
                    className="input"
                    value={form.tripDestination}
                    onChange={(e) => set("tripDestination", e.target.value)}
                    aria-invalid={Boolean(errors.destination)}
                  />
                  {errors.destination && <p className="error-text">{errors.destination}</p>}
                </div>
                <div className="chips">
                  {form.participants.map((p) => (
                    <button
                      key={p.id}
                      type="button"
                      className="chip"
                      onClick={() => set("participants", form.participants.filter((x) => x.id !== p.id))}
                      aria-label={`Rimuovi ${p.name}`}
                    >
                      {p.name} ✕
                    </button>
                  ))}
                  <button type="button" className="btn outline small" onClick={() => setPicker(true)}>
                    <Icon name="add" size={16} /> Aggiungi colleghi
                  </button>
                </div>
                <p className="muted small">
                  Ogni collega riceverà una richiesta di conferma (email, notifica e sezione Trasferte).
                </p>
              </div>
            )}

            <button className="btn primary block" type="submit" disabled={saving || drafting}>
              {saving ? "Salvataggio…" : "Salva rapportino"}
            </button>
          </form>
        </section>

        <aside className="report-side card">
          <div className="row space">
            <h2>Rapportini del giorno</h2>
            <strong>{formatMinutes(dayTotal)}</strong>
          </div>
          {today.length === 0 && <p className="muted">Nessun rapportino per questa data.</p>}
          <ul className="day-list">
            {today.map((a) => (
              <li key={a.id}>
                <div className="row space">
                  <strong>{a.customerName ?? a.projectName ?? "Attività interna"}</strong>
                  <span>{a.hours}</span>
                </div>
                <small className="muted">
                  {[a.startTime && a.endTime ? `${a.startTime}–${a.endTime}` : null, a.activityTypeName]
                    .filter(Boolean)
                    .join(" · ")}
                </small>
                <p className="clamp">{a.description}</p>
                <div className="row gap-s">
                  {a.tripId && <StatusPill status={a.tripStatus} label={`Trasferta`} />}
                  {a.source === "voice" && <Pill tone="accent">Vocale</Pill>}
                </div>
              </li>
            ))}
          </ul>
        </aside>
      </div>

      {picker && (
        <ColleaguePicker selected={form.participants} onChange={(p) => set("participants", p)} onClose={() => setPicker(false)} />
      )}
    </div>
  );
}
