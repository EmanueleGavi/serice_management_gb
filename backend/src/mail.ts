import type { TimeLogRequest } from "./types.js";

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

const italianDate = (iso: string) =>
  new Date(`${iso}T12:00:00Z`).toLocaleDateString("it-IT", { weekday: "long", day: "numeric", month: "long", year: "numeric" });

export function confirmationEmail(name: string | undefined, req: TimeLogRequest, jobLabel: string) {
  const rows: [string, string][] = [
    ["Data", italianDate(req.workDate)],
    ["Progetto / attività", jobLabel],
    ["Ore", req.hours],
    ["Fatturabile", req.billable ? "Sì" : "No"],
    ["Descrizione", req.description],
    ["Inserimento", req.source === "voice" ? "Vocale" : "Manuale"],
  ];
  const table = rows
    .map(([k, v]) => `<tr><td style="padding:4px 12px 4px 0;color:#6b6b6b">${k}</td><td style="padding:4px 0">${esc(v)}</td></tr>`)
    .join("");
  return {
    subject: `Attività registrata su Zoho People – ${req.workDate} (${req.hours})`,
    html: layout(
      "Attività registrata",
      `<p>Ciao ${esc(name ?? "")}, l'attività è stata inviata correttamente su Zoho People.</p><table>${table}</table>`,
    ),
  };
}

export function reminderEmail(name: string | undefined, date: string) {
  return {
    subject: "Promemoria: inserisci le attività di oggi su Zoho People",
    html: layout(
      "Hai inserito le attività di oggi?",
      `<p>Ciao ${esc(name ?? "")}, non risultano attività registrate su Zoho People per ${esc(italianDate(date))}.</p>
       <p>Apri l'app <b>GB Attività</b> per inserirle in pochi secondi, anche a voce.</p>`,
    ),
  };
}

