import { useCallback, useEffect, useState } from "react";
import type { Trip } from "../api/types";
import { useSession } from "../auth/AuthContext";
import { Modal } from "../components/Modal";
import { StatusPill } from "../components/StatusPill";
import { useToast } from "../components/Toast";
import { capitalize, formatLong } from "../lib/time";

export function TripsPage() {
  const { api } = useSession();
  const toast = useToast();
  const [trips, setTrips] = useState<Trip[] | null>(null);
  const [confirming, setConfirming] = useState<Trip | null>(null);
  const [cancelling, setCancelling] = useState<Trip | null>(null);
  const [rejecting, setRejecting] = useState<Trip | null>(null);
  const [createActivity, setCreateActivity] = useState(true);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);

  const load = useCallback(() => {
    api.trips().then(setTrips, (e: Error) => {
      setTrips([]);
      toast(e.message, "error");
    });
  }, [api, toast]);
  useEffect(load, [load]);

  const respond = async (trip: Trip, confirm: boolean) => {
    setBusy(true);
    try {
      const updated = await api.respondToTrip(trip.id, confirm ? "confirm" : "reject", confirm ? null : note || null, confirm && createActivity);
      setTrips((t) => t?.map((x) => (x.id === updated.id ? updated : x)) ?? null);
      toast(confirm ? `Partecipazione confermata${createActivity ? ": rapportino aggiunto ai tuoi" : ""}` : "Partecipazione rifiutata");
      setConfirming(null);
      setRejecting(null);
      setNote("");
    } catch (e) {
      toast((e as Error).message, "error");
    } finally {
      setBusy(false);
    }
  };

  const cancel = async (trip: Trip) => {
    setBusy(true);
    try {
      const updated = await api.cancelTrip(trip.id);
      setTrips((t) => t?.map((x) => (x.id === updated.id ? updated : x)) ?? null);
      toast("Trasferta annullata: i colleghi sono stati avvisati");
      setCancelling(null);
    } catch (e) {
      toast((e as Error).message, "error");
    } finally {
      setBusy(false);
    }
  };

  if (!trips) return <div className="page"><div className="progress" /></div>;

  const toConfirm = trips.filter((t) => t.myRole === "participant" && t.myStatus === "pending" && t.status !== "cancelled");
  const others = trips.filter((t) => !toConfirm.includes(t));

  return (
    <div className="page">
      <header className="page-head row space">
        <h1>Trasferte</h1>
        <button className="btn text" onClick={load}>
          Aggiorna
        </button>
      </header>

      <h2 className="section-title">Da confermare</h2>
      {toConfirm.length === 0 && <p className="muted">Nessuna trasferta in attesa della tua conferma.</p>}
      <div className="cards">
        {toConfirm.map((t) => (
          <TripCard key={t.id} trip={t} highlight>
            <div className="row gap">
              <button className="btn primary" onClick={() => setConfirming(t)}>
                Ho partecipato
              </button>
              <button className="btn outline" onClick={() => setRejecting(t)}>
                Non c'ero
              </button>
            </div>
          </TripCard>
        ))}
      </div>

      <h2 className="section-title">Tutte le trasferte</h2>
      {others.length === 0 && <p className="muted">Nessuna trasferta.</p>}
      <div className="cards">
        {others.map((t) => (
          <TripCard key={t.id} trip={t}>
            {t.myRole === "organizer" && t.status !== "cancelled" && (
              <div className="row gap">
                <button className="btn outline small danger-text" onClick={() => setCancelling(t)}>
                  Annulla trasferta
                </button>
              </div>
            )}
          </TripCard>
        ))}
      </div>

      {confirming && (
        <Modal
          title="Conferma trasferta"
          onClose={() => setConfirming(null)}
          footer={
            <>
              <button className="btn text" onClick={() => setConfirming(null)}>
                Annulla
              </button>
              <button className="btn primary" disabled={busy} onClick={() => respond(confirming, true)}>
                Conferma
              </button>
            </>
          }
        >
          <p>
            Confermi di aver partecipato alla trasferta del <b>{formatLong(confirming.tripDate)}</b> a{" "}
            <b>{confirming.destination}</b>?
          </p>
          <label className="switch">
            <input type="checkbox" checked={createActivity} onChange={(e) => setCreateActivity(e.target.checked)} />
            <span>Aggiungi il rapportino anche tra i miei</span>
          </label>
        </Modal>
      )}

      {cancelling && (
        <Modal
          title="Annulla trasferta"
          onClose={() => setCancelling(null)}
          footer={
            <>
              <button className="btn text" onClick={() => setCancelling(null)}>
                Indietro
              </button>
              <button className="btn danger" disabled={busy} onClick={() => cancel(cancelling)}>
                Annulla trasferta
              </button>
            </>
          }
        >
          <p>
            Annullare la trasferta del <b>{formatLong(cancelling.tripDate)}</b> a <b>{cancelling.destination}</b>?
          </p>
          <p className="muted">
            I colleghi verranno avvisati e i rapportini copiati a chi aveva già confermato saranno rimossi. Il tuo
            rapportino resta.
          </p>
        </Modal>
      )}

      {rejecting && (
        <Modal
          title="Rifiuta trasferta"
          onClose={() => setRejecting(null)}
          footer={
            <>
              <button className="btn text" onClick={() => setRejecting(null)}>
                Annulla
              </button>
              <button className="btn danger" disabled={busy} onClick={() => respond(rejecting, false)}>
                Rifiuta
              </button>
            </>
          }
        >
          <div className="field">
            <label htmlFor="note">Motivo (facoltativo)</label>
            <input id="note" className="input" value={note} onChange={(e) => setNote(e.target.value)} />
          </div>
        </Modal>
      )}
    </div>
  );
}

function TripCard({ trip, highlight, children }: { trip: Trip; highlight?: boolean; children?: React.ReactNode }) {
  const time = trip.startTime && trip.endTime ? ` · ${trip.startTime}–${trip.endTime}` : "";
  return (
    <article className={`card trip ${highlight ? "highlight" : ""}`}>
      <div className="row space">
        <h3>{trip.destination}</h3>
        <StatusPill status={trip.status} />
      </div>
      <p>
        {capitalize(formatLong(trip.tripDate))}
        {time}
      </p>
      {(trip.customerName || trip.projectName) && (
        <p className="muted">{[trip.customerName, trip.projectName].filter(Boolean).join(" · ")}</p>
      )}
      <p className="muted small">{trip.myRole === "organizer" ? "Organizzata da te" : `Organizzata da ${trip.organizer.name}`}</p>
      {trip.description && <p className="clamp">{trip.description}</p>}
      <ul className="participants">
        {trip.participants
          .filter((p) => p.role === "participant")
          .map((p) => (
            <li key={p.userId}>
              <span>{p.name}</span>
              <StatusPill status={p.status} />
              {p.note && <small className="muted">“{p.note}”</small>}
            </li>
          ))}
      </ul>
      {children}
    </article>
  );
}
