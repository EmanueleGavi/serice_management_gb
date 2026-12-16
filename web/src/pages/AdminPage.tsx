import { useCallback, useEffect, useState } from "react";
import { ApiError } from "../api/client";
import type { AdminCatalog, AdminLeaveRecord, AdminUser } from "../api/types";
import { useSession } from "../auth/AuthContext";
import { Icon } from "../components/Icon";
import { Modal } from "../components/Modal";
import { Pill, StatusPill } from "../components/StatusPill";
import { useToast } from "../components/Toast";
import { capitalize, formatShort } from "../lib/time";

/** Back office for admins: leave approvals, catalog and users. Employees get a 403 from the API. */
export function AdminPage() {
  const { api } = useSession();
  const [tab, setTab] = useState<"leaves" | "catalog" | "users">("leaves");
  const [forbidden, setForbidden] = useState(false);

  useEffect(() => {
    api.profile().then(
      (p) => setForbidden(p.role !== "admin"),
      (e: Error) => setForbidden(e instanceof ApiError && e.status === 403),
    );
  }, [api]);

  if (forbidden) {
    return (
      <div className="page">
        <header className="page-head">
          <h1>Amministrazione</h1>
        </header>
        <p className="muted">Questa sezione è riservata agli amministratori.</p>
      </div>
    );
  }

  return (
    <div className="page">
      <header className="page-head">
        <h1>Amministrazione</h1>
      </header>
      <div className="tabs" role="tablist">
        <button role="tab" aria-selected={tab === "leaves"} onClick={() => setTab("leaves")}>
          Ferie e permessi
        </button>
        <button role="tab" aria-selected={tab === "catalog"} onClick={() => setTab("catalog")}>
          Catalogo
        </button>
        <button role="tab" aria-selected={tab === "users"} onClick={() => setTab("users")}>
          Utenti
        </button>
      </div>
      {tab === "leaves" ? <AdminLeaves /> : tab === "catalog" ? <AdminCatalogTab /> : <AdminUsers />}
    </div>
  );
}

// ------------------------------------------------------------------ leave approvals

const LEAVE_FILTERS = [
  { value: "pending", label: "In attesa" },
  { value: "approved", label: "Approvate" },
  { value: "rejected", label: "Rifiutate" },
  { value: "all", label: "Tutte" },
];

function AdminLeaves() {
  const { api } = useSession();
  const toast = useToast();
  const [status, setStatus] = useState("pending");
  const [list, setList] = useState<AdminLeaveRecord[] | null>(null);
  const [deciding, setDeciding] = useState<{ leave: AdminLeaveRecord; approve: boolean } | null>(null);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);

  const load = useCallback(() => {
    setList(null);
    api.adminLeaves(status).then(setList, (e: Error) => {
      setList([]);
      toast(e.message, "error");
    });
  }, [api, status, toast]);
  useEffect(load, [load]);

  const decide = async () => {
    if (!deciding) return;
    setBusy(true);
    try {
      await api.decideLeave(deciding.leave.id, deciding.approve ? "approve" : "reject", note.trim() || null);
      toast(deciding.approve ? "Richiesta approvata" : "Richiesta rifiutata");
      setDeciding(null);
      setNote("");
      load();
    } catch (e) {
      toast((e as Error).message, "error");
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <div className="chips">
        {LEAVE_FILTERS.map((f) => (
          <button key={f.value} className={`chip ${status === f.value ? "selected" : ""}`} onClick={() => setStatus(f.value)}>
            {f.label}
          </button>
        ))}
      </div>
      {!list ? (
        <div className="progress" />
      ) : list.length === 0 ? (
        <p className="muted">Nessuna richiesta.</p>
      ) : (
        <div className="cards">
          {list.map((l) => (
            <article key={l.id} className="card compact">
              <div className="row space">
                <strong>
                  {l.userName} · {l.leaveType}
                </strong>
                <StatusPill status={l.status} />
              </div>
              <p>
                {l.from === l.to ? capitalize(formatShort(l.from)) : `${capitalize(formatShort(l.from))} → ${formatShort(l.to)}`}
                {l.hours ? ` · ${l.hours} ore` : l.days ? ` · ${l.days} ${l.days === 1 ? "giorno" : "giorni"}` : ""}
              </p>
              {l.reason && <small className="muted">{l.reason}</small>}
              {l.decisionNote && <small className="block muted">Nota: {l.decisionNote}</small>}
              {l.status === "pending" && (
                <div className="row gap">
                  <button className="btn primary small" onClick={() => setDeciding({ leave: l, approve: true })}>
                    Approva
                  </button>
                  <button className="btn outline small" onClick={() => setDeciding({ leave: l, approve: false })}>
                    Rifiuta
                  </button>
                </div>
              )}
            </article>
          ))}
        </div>
      )}
      {deciding && (
        <Modal
          title={deciding.approve ? "Approva richiesta" : "Rifiuta richiesta"}
          onClose={() => setDeciding(null)}
          footer={
            <>
              <button className="btn text" onClick={() => setDeciding(null)}>
                Annulla
              </button>
              <button className={`btn ${deciding.approve ? "primary" : "danger"}`} disabled={busy} onClick={decide}>
                {deciding.approve ? "Approva" : "Rifiuta"}
              </button>
            </>
          }
        >
          <p>
            {deciding.leave.userName} · {deciding.leave.leaveType} · {formatShort(deciding.leave.from)} →{" "}
            {formatShort(deciding.leave.to)}
          </p>
          <div className="field">
            <label htmlFor="decision-note">Nota per il dipendente (facoltativa)</label>
            <input id="decision-note" className="input" value={note} onChange={(e) => setNote(e.target.value)} />
          </div>
        </Modal>
      )}
    </>
  );
}

// ------------------------------------------------------------------ catalog

type CatalogKind = "customer" | "project" | "activityType";
interface CatalogForm {
  kind: CatalogKind;
  id: number | null;
  name: string;
  code: string;
  customerId: number | null;
  sortOrder: number;
  isActive: boolean;
}

function AdminCatalogTab() {
  const { api } = useSession();
  const toast = useToast();
  const [catalog, setCatalog] = useState<AdminCatalog | null>(null);
  const [form, setForm] = useState<CatalogForm | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(() => {
    api.adminCatalog().then(setCatalog, (e: Error) => toast(e.message, "error"));
  }, [api, toast]);
  useEffect(load, [load]);

  const save = async () => {
    if (!form || !form.name.trim()) return;
    setBusy(true);
    try {
      if (form.kind === "customer") {
        await api.saveCustomer(form.id, { name: form.name.trim(), code: form.code.trim() || null, isActive: form.isActive });
      } else if (form.kind === "project") {
        await api.saveProject(form.id, {
          name: form.name.trim(),
          code: form.code.trim() || null,
          customerId: form.customerId,
          isActive: form.isActive,
        });
      } else {
        await api.saveActivityType(form.id, { name: form.name.trim(), sortOrder: form.sortOrder, isActive: form.isActive });
      }
      toast("Catalogo aggiornato");
      setForm(null);
      load();
    } catch (e) {
      toast((e as Error).message, "error");
    } finally {
      setBusy(false);
    }
  };

  if (!catalog) return <div className="progress" />;

  const section = (
    title: string,
    kind: CatalogKind,
    rows: { id: number; label: string; detail?: string | null; isActive?: boolean; open: () => void }[],
  ) => (
    <>
      <div className="row space">
        <h2 className="section-title">{title}</h2>
        <button
          className="btn outline small"
          onClick={() => setForm({ kind, id: null, name: "", code: "", customerId: null, sortOrder: 0, isActive: true })}
        >
          <Icon name="add" size={16} /> Nuovo
        </button>
      </div>
      <div className="cards">
        {rows.map((r) => (
          <article key={r.id} className="card compact">
            <div className="row space">
              <strong>{r.label}</strong>
              <span className="row gap-s">
                {r.isActive === false && <Pill>Disattivato</Pill>}
                <button className="btn text small" onClick={r.open}>
                  Modifica
                </button>
              </span>
            </div>
            {r.detail && <small className="muted">{r.detail}</small>}
          </article>
        ))}
        {rows.length === 0 && <p className="muted">Nessuna voce.</p>}
      </div>
    </>
  );

  return (
    <>
      {section(
        "Clienti",
        "customer",
        catalog.customers.map((c) => ({
          id: c.id,
          label: c.name,
          detail: c.code,
          isActive: c.isActive,
          open: () =>
            setForm({ kind: "customer", id: c.id, name: c.name, code: c.code ?? "", customerId: null, sortOrder: 0, isActive: c.isActive !== false }),
        })),
      )}
      {section(
        "Commesse",
        "project",
        catalog.projects.map((p) => ({
          id: p.id,
          label: p.name,
          detail: [p.customerName, p.code].filter(Boolean).join(" · "),
          isActive: p.isActive,
          open: () =>
            setForm({
              kind: "project",
              id: p.id,
              name: p.name,
              code: p.code ?? "",
              customerId: p.customerId ?? null,
              sortOrder: 0,
              isActive: p.isActive !== false,
            }),
        })),
      )}
      {section(
        "Tipi di attività",
        "activityType",
        catalog.activityTypes.map((t) => ({
          id: t.id,
          label: t.name,
          detail: `Ordine ${t.sortOrder ?? 0}`,
          isActive: t.isActive,
          open: () =>
            setForm({ kind: "activityType", id: t.id, name: t.name, code: "", customerId: null, sortOrder: t.sortOrder ?? 0, isActive: t.isActive !== false }),
        })),
      )}

      {form && (
        <Modal
          title={`${form.id ? "Modifica" : "Nuovo"} ${form.kind === "customer" ? "cliente" : form.kind === "project" ? "commessa" : "tipo di attività"}`}
          onClose={() => setForm(null)}
          footer={
            <>
              <button className="btn text" onClick={() => setForm(null)}>
                Annulla
              </button>
              <button className="btn primary" disabled={busy || !form.name.trim()} onClick={save}>
                Salva
              </button>
            </>
          }
        >
          <div className="field">
            <label htmlFor="cat-name">Nome</label>
            <input id="cat-name" className="input" value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
          </div>
          {form.kind !== "activityType" && (
            <div className="field">
              <label htmlFor="cat-code">Codice (facoltativo)</label>
              <input id="cat-code" className="input" value={form.code} onChange={(e) => setForm({ ...form, code: e.target.value })} />
            </div>
          )}
          {form.kind === "project" && (
            <div className="field">
              <label htmlFor="cat-customer">Cliente</label>
              <select
                id="cat-customer"
                className="input"
                value={form.customerId ?? ""}
                onChange={(e) => setForm({ ...form, customerId: e.target.value ? Number(e.target.value) : null })}
              >
                <option value="">— Nessuno —</option>
                {catalog.customers.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            </div>
          )}
          {form.kind === "activityType" && (
            <div className="field">
              <label htmlFor="cat-sort">Ordine di visualizzazione</label>
              <input
                id="cat-sort"
                className="input"
                type="number"
                min={0}
                value={form.sortOrder}
                onChange={(e) => setForm({ ...form, sortOrder: Number(e.target.value) || 0 })}
              />
            </div>
          )}
          <label className="switch">
            <input type="checkbox" checked={form.isActive} onChange={(e) => setForm({ ...form, isActive: e.target.checked })} />
            <span>Attivo (visibile nei rapportini)</span>
          </label>
        </Modal>
      )}
    </>
  );
}

// ------------------------------------------------------------------ users

function AdminUsers() {
  const { api } = useSession();
  const toast = useToast();
  const [users, setUsers] = useState<AdminUser[] | null>(null);
  const [busyId, setBusyId] = useState<number | null>(null);

  const load = useCallback(() => {
    api.adminUsers().then(setUsers, (e: Error) => {
      setUsers([]);
      toast(e.message, "error");
    });
  }, [api, toast]);
  useEffect(load, [load]);

  const update = async (u: AdminUser, patch: Partial<AdminUser>) => {
    const next = { ...u, ...patch };
    setBusyId(u.id);
    try {
      await api.saveAdminUser(u.id, { role: next.role, isActive: next.isActive, name: next.name });
      setUsers((list) => list?.map((x) => (x.id === u.id ? next : x)) ?? null);
      toast("Utente aggiornato");
    } catch (e) {
      toast((e as Error).message, "error");
      load();
    } finally {
      setBusyId(null);
    }
  };

  if (!users) return <div className="progress" />;
  return (
    <>
      <p className="muted">
        Con la creazione automatica disattivata, un nuovo dipendente va inserito nella tabella utenti (o promosso da qui
        dopo il primo accesso se è attivo). Disattivare un utente gli impedisce l'accesso.
      </p>
      <div className="cards">
        {users.map((u) => (
          <article key={u.id} className="card compact">
            <div className="row space">
              <strong>{u.name ?? u.email}</strong>
              {u.role === "admin" && <Pill tone="accent">Admin</Pill>}
              {!u.isActive && <Pill>Disattivato</Pill>}
            </div>
            <small className="muted">{u.email}</small>
            <div className="row gap wrap">
              <label className="inline-field">
                Ruolo
                <select
                  className="input w-auto"
                  value={u.role}
                  disabled={busyId === u.id}
                  onChange={(e) => update(u, { role: e.target.value as AdminUser["role"] })}
                >
                  <option value="employee">Dipendente</option>
                  <option value="admin">Amministratore</option>
                </select>
              </label>
              <label className="switch">
                <input
                  type="checkbox"
                  checked={u.isActive}
                  disabled={busyId === u.id}
                  onChange={(e) => update(u, { isActive: e.target.checked })}
                />
                <span>Attivo</span>
              </label>
            </div>
          </article>
        ))}
      </div>
    </>
  );
}
