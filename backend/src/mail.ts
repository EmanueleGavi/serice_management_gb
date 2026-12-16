import type { Activity, Trip } from "./types.js";

export interface Mailer {
  send(to: string, subject: string, html: string): Promise<void>;
}

/** Sends email from MAIL_SENDER through Microsoft Graph (application permission Mail.Send). */
export class GraphMailer implements Mailer {
  private token?: { value: string; expiresAt: number };

  constructor(
    private readonly tenantId: string,
    private readonly clientId: string,
    private readonly clientSecret: string,
    private readonly sender: string,
    private readonly fetchImpl: typeof fetch = fetch,
  ) {}

  private async accessToken(): Promise<string> {
    if (this.token && this.token.expiresAt > Date.now() + 60_000) return this.token.value;
    const res = await this.fetchImpl(`https://login.microsoftonline.com/${this.tenantId}/oauth2/v2.0/token`, {
      method: "POST",
      body: new URLSearchParams({
        client_id: this.clientId,
        client_secret: this.clientSecret,
        scope: "https://graph.microsoft.com/.default",
        grant_type: "client_credentials",
      }),
    });
    const body = (await res.json()) as { access_token?: string; expires_in?: number; error_description?: string };
    if (!res.ok || !body.access_token) throw new Error(`Graph token: ${body.error_description ?? res.status}`);
    this.token = { value: body.access_token, expiresAt: Date.now() + (body.expires_in ?? 3600) * 1000 };
    return this.token.value;
  }

  async send(to: string, subject: string, html: string): Promise<void> {
    const res = await this.fetchImpl(
      `https://graph.microsoft.com/v1.0/users/${encodeURIComponent(this.sender)}/sendMail`,
      {
        method: "POST",
        headers: { Authorization: `Bearer ${await this.accessToken()}`, "Content-Type": "application/json" },
        body: JSON.stringify({
          message: {
            subject,
            body: { contentType: "HTML", content: html },
            toRecipients: [{ emailAddress: { address: to } }],
          },
          saveToSentItems: false,
        }),
      },
    );
    if (!res.ok) throw new Error(`Graph sendMail: ${res.status} ${await res.text()}`);
  }
}

/** Used when Graph is not configured: logs instead of sending. */
export class ConsoleMailer implements Mailer {
  async send(to: string, subject: string): Promise<void> {
    console.info(`[mail disabled] to=${to} subject="${subject}"`);
  }
}

const esc = (s: string) =>
  s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

const layout = (title: string, body: string) => `
<div style="font-family:Segoe UI,Arial,sans-serif;max-width:560px;color:#1b1b1b">
  <h2 style="color:#1F5FAD;margin-bottom:8px">${esc(title)}</h2>
  ${body}
  <p style="color:#6b6b6b;font-size:12px;margin-top:24px">Messaggio automatico inviato dall'app GB Attività.</p>
</div>`;

const table = (rows: [string, string | null | undefined][]) =>
  `<table>${rows
    .filter(([, v]) => v)
    .map(
      ([k, v]) =>
        `<tr><td style="padding:4px 12px 4px 0;color:#6b6b6b;vertical-align:top">${k}</td><td style="padding:4px 0">${esc(v!)}</td></tr>`,
    )
    .join("")}</table>`;

export const italianDate = (iso: string) =>
  new Date(`${iso}T12:00:00Z`).toLocaleDateString("it-IT", {
    weekday: "long",
    day: "numeric",
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  });

export function confirmationEmail(name: string | null, a: Activity) {
  return {
    subject: `Rapportino registrato – ${a.workDate} (${a.hours})`,
    html: layout(
      "Rapportino registrato",
      `<p>Ciao ${esc(name ?? "")}, il rapportino è stato salvato correttamente.</p>${table([
        ["Data", italianDate(a.workDate)],
        ["Orario", a.startTime && a.endTime ? `${a.startTime} – ${a.endTime}` : null],
        ["Ore", a.hours],
        ["Cliente", a.customerName],
        ["Commessa", a.projectName],
        ["Tipo", a.activityTypeName],
        ["Luogo", a.location],
        ["Descrizione", a.description],
        ["Materiali", a.materials],
        ["Fatturabile", a.billable ? "Sì" : "No"],
        ["Inserimento", a.source === "voice" ? "Vocale" : a.source === "trip_confirmation" ? "Conferma trasferta" : "Manuale"],
      ])}`,
    ),
  };
}

export function reminderEmail(name: string | null, date: string) {
  return {
    subject: "Promemoria: inserisci le attività di oggi",
    html: layout(
      "Hai inserito le attività di oggi?",
      `<p>Ciao ${esc(name ?? "")}, non risultano rapportini registrati per ${esc(italianDate(date))}.</p>
       <p>Apri l'app <b>GB Attività</b> per inserirli in pochi secondi, anche a voce.</p>`,
    ),
  };
}

function tripTable(trip: Trip) {
  return table([
    ["Data", italianDate(trip.tripDate)],
    ["Orario", trip.startTime && trip.endTime ? `${trip.startTime} – ${trip.endTime}` : null],
    ["Destinazione", trip.destination],
    ["Cliente", trip.customerName],
    ["Commessa", trip.projectName],
    ["Organizzata da", trip.organizer.name],
    ["Partecipanti", trip.participants.map((p) => p.name).join(", ")],
    ["Attività", trip.description],
  ]);
}

export function tripInvitationEmail(participantName: string, trip: Trip) {
  return {
    subject: `Conferma trasferta del ${trip.tripDate} – ${trip.destination}`,
    html: layout(
      "Conferma la tua partecipazione alla trasferta",
      `<p>Ciao ${esc(participantName)}, ${esc(trip.organizer.name)} ha indicato che hai partecipato a questa trasferta.</p>
       ${tripTable(trip)}
       <p>Apri l'app <b>GB Attività</b>, sezione <b>Trasferte</b>, per confermare o rifiutare.</p>`,
    ),
  };
}

export function tripResponseEmail(trip: Trip, responderName: string, confirmed: boolean, note: string | null) {
  const verb = confirmed ? "ha confermato" : "ha rifiutato";
  return {
    subject: `${responderName} ${verb} la trasferta del ${trip.tripDate}`,
    html: layout(
      `Trasferta ${confirmed ? "confermata" : "rifiutata"}`,
      `<p>${esc(responderName)} ${verb} la partecipazione alla trasferta.${note ? ` Nota: <i>${esc(note)}</i>` : ""}</p>
       ${tripTable(trip)}`,
    ),
  };
}

export function tripCancelledEmail(participantName: string, trip: Trip) {
  return {
    subject: `Trasferta annullata – ${trip.tripDate} – ${trip.destination}`,
    html: layout(
      "Trasferta annullata",
      `<p>Ciao ${esc(participantName)}, ${esc(trip.organizer.name)} ha annullato questa trasferta.
       Se avevi già confermato, il rapportino copiato tra i tuoi è stato rimosso.</p>
       ${tripTable(trip)}`,
    ),
  };
}

export function leaveDecisionEmail(
  name: string,
  leave: { leaveType: string; from: string; to: string; hours?: string | null; days?: number | null },
  approved: boolean,
  note: string | null,
) {
  return {
    subject: `${leave.leaveType} ${approved ? "approvate" : "rifiutate"} – ${leave.from} / ${leave.to}`,
    html: layout(
      approved ? "Richiesta approvata" : "Richiesta rifiutata",
      `<p>Ciao ${esc(name)}, la tua richiesta è stata <b>${approved ? "approvata" : "rifiutata"}</b>.${note ? ` Nota: <i>${esc(note)}</i>` : ""}</p>${table([
        ["Tipo", leave.leaveType],
        ["Dal", italianDate(leave.from)],
        ["Al", italianDate(leave.to)],
        ["Giorni", leave.days ? String(leave.days) : null],
        ["Ore", leave.hours],
      ])}`,
    ),
  };
}
