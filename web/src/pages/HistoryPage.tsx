import { useCallback, useEffect, useMemo, useState } from "react";
import type { Activity, LeaveRecord } from "../api/types";
import { useSession } from "../auth/AuthContext";
import { Icon } from "../components/Icon";
import { Modal } from "../components/Modal";
import { Pill, StatusPill } from "../components/StatusPill";
import { useToast } from "../components/Toast";
import { addDays, capitalize, formatMinutes, formatShort, isoDate, parseDuration, workingDays } from "../lib/time";

export function HistoryPage() {
  const [tab, setTab] = useState<"activities" | "leaves">("activities");
  return (
    <div className="page">
      <header className="page-head">
        <h1>Riepilogo</h1>
      </header>
      <div className="tabs" role="tablist">
        <button role="tab" aria-selected={tab === "activities"} onClick={() => setTab("activities")}>
          Rapportini
        </button>
        <button role="tab" aria-selected={tab === "leaves"} onClick={() => setTab("leaves")}>
          Ferie e permessi
        </button>
      </div>
      {tab === "activities" ? <Activities /> : <Leaves />}
    </div>
  );
}

function csvEscape(v: unknown): string {
  const s = v === null || v === undefined ? "" : String(v);
  return /[;"\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

/** CSV with ";" separator and BOM: opens correctly in Excel with Italian locale. */
export function activitiesCsv(list: Activity[]): string {
  const head = ["Data", "Inizio", "Fine", "Ore", "Cliente", "Commessa", "Tipo", "Luogo", "Descrizione", "Materiali", "Fatturabile", "Trasferta"];
  const rows = list.map((a) => [
    a.workDate,
    a.startTime,
    a.endTime,
    a.hours,
    a.customerName,
    a.projectName,
    a.activityTypeName,
    a.location,
    a.description,
    a.materials,
    a.billable ? "Sì" : "No",
    a.tripId ? a.tripStatus : "",
  ]);
  return "﻿" + [head, ...rows].map((r) => r.map(csvEscape).join(";")).join("\r\n");
}

function Activities() {
  const { api } = useSession();
  const toast = useToast();
  const [from, setFrom] = useState(() => addDays(isoDate(), -29));
  const [to, setTo] = useState(() => isoDate());
  const [list, setList] = useState<Activity[] | null>(null);

  useEffect(() => {
    if (!from || !to || from > to) return;
    setList(null);
    api.activities(from, to).then(setList, (e: Error) => {
      setList([]);
      toast(e.message, "error");
    });
  }, [api, from, to, toast]);

  const byDay = useMemo(() => {
    const m = new Map<string, Activity[]>();
    (list ?? []).forEach((a) => m.set(a.workDate, [...(m.get(a.workDate) ?? []), a]));
    return [...m.entries()];
  }, [list]);
  const total = (list ?? []).reduce((s, a) => s + a.minutes, 0);

  const exportCsv = () => {
    const blob = new Blob([activitiesCsv(list ?? [])], { type: "text/csv;charset=utf-8" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `rapportini_${from}_${to}.csv`;
    a.click();
    URL.revokeObjectURL(a.href);
  };

  const preset = (days: number) => {
    setTo(isoDate());
    setFrom(addDays(isoDate(), -(days - 1)));
  };

  return (
    <>
      <div className="toolbar">
        <div className="row gap wrap">
          {[7, 30, 90].map((d) => (
            <button key={d} className="chip" onClick={() => preset(d)}>
              {d} gg
            </button>
          ))}
          <label className="inline-field">
            Dal <input className="input" type="date" value={from} max={to} onChange={(e) => setFrom(e.target.value)} />
          </label>
          <label className="inline-field">
            al <input className="input" type="date" value={to} min={from} onChange={(e) => setTo(e.target.value)} />
          </label>
        </div>
        <button className="btn outline small" onClick={exportCsv} disabled={!list?.length}>
          <Icon name="download" size={16} /> Esporta CSV
        </button>
      </div>

      {!list ? (
        <div className="progress" />
      ) : list.length === 0 ? (
        <p className="muted">Nessun rapportino nel periodo.</p>
      ) : (
        <>
          <p className="summary">
            Totale: <b>{formatMinutes(total)}</b> ore · {list.length} rapportini
          </p>

          {/* Desktop: table */}
          <table className="table desktop-only">
            <thead>
              <tr>
                <th>Data</th>
                <th>Orario</th>
                <th>Ore</th>
                <th>Cliente / commessa</th>
                <th>Tipo</th>
                <th>Descrizione</th>
                <th></th>
              </tr>
            </thead>
            <tbody>
              {list.map((a) => (
                <tr key={a.id}>
                  <td className="nowrap">{capitalize(formatShort(a.workDate))}</td>
                  <td className="nowrap">{a.startTime && a.endTime ? `${a.startTime}–${a.endTime}` : "—"}</td>
                  <td className="num">{a.hours}</td>
                  <td>
                    {a.customerName ?? "—"}
                    {a.projectName && <small className="block muted">{a.projectName}</small>}
                  </td>
                  <td>{a.activityTypeName ?? "—"}</td>
                  <td className="desc">
                    {a.description}
                    {a.materials && <small className="block muted">Materiali: {a.materials}</small>}
                  </td>
                  <td className="tags">
                    {a.tripId && <StatusPill status={a.tripStatus} label="Trasferta" />}
                    {!a.billable && <Pill>Non fatt.</Pill>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>

          {/* Mobile: cards grouped by day */}
          <div className="mobile-only">
            {byDay.map(([day, items]) => (
              <section key={day}>
                <div className="row space day-head">
                  <h3>{capitalize(formatShort(day))}</h3>
                  <strong>{formatMinutes(items.reduce((s, a) => s + a.minutes, 0))}</strong>
                </div>
                {items.map((a) => (
                  <article key={a.id} className="card compact">
                    <div className="row space">
                      <strong>{a.customerName ?? a.projectName ?? "Attività interna"}</strong>
                      <span>{a.hours}</span>
                    </div>
                    <small className="muted">
                      {[a.startTime && a.endTime ? `${a.startTime}–${a.endTime}` : null, a.projectName, a.activityTypeName]
                        .filter(Boolean)
                        .join(" · ")}
                    </small>
                    <p className="clamp">{a.description}</p>
                    <div className="row gap-s">
                      {a.tripId && <StatusPill status={a.tripStatus} label="Trasferta" />}
                      {a.source === "voice" && <Pill tone="accent">Vocale</Pill>}
                      {!a.billable && <Pill>Non fatturabile</Pill>}
                    </div>
                  </article>
                ))}
              </section>
            ))}
          </div>
        </>
      )}
    </>
  );
}

const LEAVE_TYPES = ["Ferie", "Permesso", "ROL", "Malattia"];

function Leaves() {
  const { api } = useSession();
  const toast = useToast();
  const [list, setList] = useState<LeaveRecord[] | null>(null);
  const [open, setOpen] = useState(false);

  const load = useCallback(() => {
    const year = new Date().getFullYear();
    api.leaves(`${year}-01-01`, `${year + 1}-12-31`).then(setList, (e: Error) => {
      setList([]);
      toast(e.message, "error");
    });
  }, [api, toast]);
  useEffect(load, [load]);

  return (
    <>
      <div className="toolbar">
        <span className="muted">Anno in corso e richieste future</span>
        <button className="btn primary small" onClick={() => setOpen(true)}>
          <Icon name="add" size={16} /> Nuova richiesta
        </button>
      </div>
      {!list ? (
        <div className="progress" />
      ) : list.length === 0 ? (
        <p className="muted">Nessuna richiesta di ferie o permesso.</p>
      ) : (
        <div className="cards">
          {list.map((l) => (
            <article key={l.id} className="card compact">
              <div className="row space">
                <strong>{l.leaveType}</strong>
                <StatusPill status={l.status} />
              </div>
              <p>
                {l.from === l.to ? capitalize(formatShort(l.from)) : `${capitalize(formatShort(l.from))} → ${formatShort(l.to)}`}
                {l.hours ? ` · ${l.hours} ore` : l.days ? ` · ${l.days} ${l.days === 1 ? "giorno" : "giorni"}` : ""}
              </p>
              {l.reason && <small className="muted">{l.reason}</small>}
            </article>
          ))}
        </div>
      )}
      {open && (
        <LeaveDialog
          onClose={() => setOpen(false)}
          onSaved={() => {
            setOpen(false);
            toast("Richiesta inviata");
            load();
          }}
        />
      )}
    </>
  );
}

function LeaveDialog({ onClose, onSaved }: { onClose: () => void; onSaved: () => void }) {
  const { api } = useSession();
  const [type, setType] = useState(LEAVE_TYPES[0]);
  const [from, setFrom] = useState(isoDate());
  const [to, setTo] = useState(isoDate());
  const [hours, setHours] = useState("");
  const [reason, setReason] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const submit = async () => {
    const h = hours.trim() ? parseDuration(hours) : null;
    if (!from || !to || to < from) return setError("Controlla le date");
    if (hours.trim() && h === null) return setError("Ore non valide (es. 2:00)");
    setSaving(true);
    try {
      await api.createLeave({
        leaveType: type,
        from,
        to,
        hours: h !== null ? formatMinutes(h) : null,
        days: h === null ? workingDays(from, to) : null,
        reason: reason.trim() || null,
      });
      onSaved();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      title="Richiesta ferie / permesso"
      onClose={onClose}
      footer={
        <>
          <button className="btn text" onClick={onClose}>
            Annulla
          </button>
          <button className="btn primary" disabled={saving} onClick={submit}>
            Invia
          </button>
        </>
      }
    >
      <div className="chips">
        {LEAVE_TYPES.map((t) => (
          <button key={t} type="button" className={`chip ${type === t ? "selected" : ""}`} onClick={() => setType(t)}>
            {t}
          </button>
        ))}
      </div>
      <div className="grid-2">
        <div className="field">
          <label htmlFor="lfrom">Dal</label>
          <input id="lfrom" className="input" type="date" value={from} onChange={(e) => setFrom(e.target.value)} />
        </div>
        <div className="field">
          <label htmlFor="lto">Al</label>
          <input id="lto" className="input" type="date" value={to} min={from} onChange={(e) => setTo(e.target.value)} />
        </div>
      </div>
      <div className="field">
        <label htmlFor="lhours">Ore (solo per permessi, es. 2:00)</label>
        <input id="lhours" className="input" inputMode="decimal" value={hours} onChange={(e) => setHours(e.target.value)} />
      </div>
      <div className="field">
        <label htmlFor="lreason">Motivo (facoltativo)</label>
        <input id="lreason" className="input" value={reason} onChange={(e) => setReason(e.target.value)} />
      </div>
      {error && <p className="error-text">{error}</p>}
    </Modal>
  );
}
