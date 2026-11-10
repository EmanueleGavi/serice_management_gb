import { z } from "zod";
import type { ActivityType, Colleague, Customer, Project } from "./types.js";

export class OllamaError extends Error {}

export interface LlmClient {
  /** Returns the JSON object produced by the model, constrained by `schema`. */
  chatJson(system: string, user: string, schema: object): Promise<unknown>;
}

/**
 * Minimal client for the Ollama REST API (`POST {baseUrl}/api/chat`) using structured outputs:
 * the JSON schema is passed in `format`, so the model answers with a JSON object.
 */
export class OllamaClient implements LlmClient {
  private readonly baseUrl: string;

  constructor(
    baseUrl: string,
    private readonly model: string,
    private readonly timeoutMs = 60_000,
    private readonly fetchImpl: typeof fetch = fetch,
  ) {
    this.baseUrl = baseUrl.replace(/\/+$/, "");
  }

  async chatJson(system: string, user: string, schema: object): Promise<unknown> {
    let res: Response;
    try {
      res = await this.fetchImpl(`${this.baseUrl}/api/chat`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        signal: AbortSignal.timeout(this.timeoutMs),
        body: JSON.stringify({
          model: this.model,
          stream: false,
          format: schema,
          options: { temperature: 0 },
          messages: [
            { role: "system", content: system },
            { role: "user", content: user },
          ],
        }),
      });
    } catch (e) {
      throw new OllamaError(`Ollama non raggiungibile: ${(e as Error).message}`);
    }
    if (!res.ok) throw new OllamaError(`Ollama: HTTP ${res.status} ${await res.text().catch(() => "")}`.trim());
    const body = (await res.json()) as { message?: { content?: string } };
    const content = body.message?.content ?? "";
    try {
      return JSON.parse(content);
    } catch {
      throw new OllamaError("Ollama: risposta non in formato JSON");
    }
  }
}

// ------------------------------------------------------------------ report assistant

/** JSON schema sent to Ollama (structured output). */
export const reportSchema = {
  type: "object",
  properties: {
    workDate: { type: ["string", "null"], description: "Data dell'attività in formato YYYY-MM-DD" },
    startTime: { type: ["string", "null"], description: "Ora di inizio HH:mm" },
    endTime: { type: ["string", "null"], description: "Ora di fine HH:mm" },
    durationMinutes: { type: ["integer", "null"], description: "Durata in minuti se non ci sono orari" },
    customerId: { type: ["integer", "null"] },
    projectId: { type: ["integer", "null"] },
    activityTypeId: { type: ["integer", "null"] },
    location: { type: ["string", "null"], description: "Luogo/indirizzo dell'intervento" },
    description: { type: "string", description: "Descrizione tecnica dell'attività svolta, in italiano" },
    materials: { type: ["string", "null"], description: "Materiali/ricambi utilizzati" },
    billable: { type: ["boolean", "null"] },
    isTrip: { type: "boolean", description: "true se si tratta di una trasferta" },
    tripDestination: { type: ["string", "null"] },
    participantIds: { type: "array", items: { type: "integer" }, description: "Colleghi presenti in trasferta" },
  },
  required: ["description", "isTrip", "participantIds"],
} as const;

const hhmm = z
  .string()
  .regex(/^([01]?\d|2[0-3])[:.][0-5]\d$/)
  .transform((s) => s.replace(".", ":").padStart(5, "0"));

const llmOutput = z.object({
  workDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullish().catch(null),
  startTime: hhmm.nullish().catch(null),
  endTime: hhmm.nullish().catch(null),
  durationMinutes: z.number().int().positive().max(24 * 60).nullish().catch(null),
  customerId: z.number().int().nullish().catch(null),
  projectId: z.number().int().nullish().catch(null),
  activityTypeId: z.number().int().nullish().catch(null),
  location: z.string().nullish().catch(null),
  description: z.string().catch(""),
  materials: z.string().nullish().catch(null),
  billable: z.boolean().nullish().catch(null),
  isTrip: z.boolean().catch(false),
  tripDestination: z.string().nullish().catch(null),
  participantIds: z.array(z.number().int()).catch([]),
});

/** Draft of a technical report proposed to the user, who checks it before saving. */
export interface ReportDraft {
  workDate: string | null;
  startTime: string | null;
  endTime: string | null;
  minutes: number | null;
  customerId: number | null;
  projectId: number | null;
  activityTypeId: number | null;
  location: string | null;
  description: string;
  materials: string | null;
  billable: boolean | null;
  isTrip: boolean;
  tripDestination: string | null;
  participants: Colleague[];
  engine: "ollama";
}

export interface DraftContext {
  today: string;
  customers: Customer[];
  projects: Project[];
  activityTypes: ActivityType[];
  colleagues: Colleague[];
}

const MAX_ITEMS = 300;

function list<T>(items: T[], line: (t: T) => string): string {
  return items.slice(0, MAX_ITEMS).map(line).join("\n") || "(nessuno)";
}

export function buildPrompt(ctx: DraftContext): string {
  const weekday = new Date(`${ctx.today}T12:00:00Z`).toLocaleDateString("it-IT", { weekday: "long", timeZone: "UTC" });
  return `Sei l'assistente che compila i rapportini tecnici di un'azienda di servizi italiana.
Ricevi la trascrizione di un messaggio vocale di un tecnico ed estrai i dati del rapportino.

Oggi è ${weekday} ${ctx.today}. Converti le date relative ("ieri", "lunedì scorso") in YYYY-MM-DD; se la data non è indicata usa null.
Regole:
- Usa SOLO gli id presenti negli elenchi qui sotto; se non sei sicuro usa null. Non inventare id.
- Se il tecnico indica gli orari ("dalle 9 alle 12:30") compila startTime/endTime, altrimenti durationMinutes ("3 ore e mezza" = 210).
- description: descrizione tecnica chiara e completa di cosa è stato fatto, in italiano, senza ripetere data, ore e cliente.
- materials: materiali o ricambi utilizzati, se citati.
- billable: false solo se dice "non fatturabile"/"in garanzia"; null se non lo dice.
- isTrip: true se parla di trasferta o di essere andato dal cliente con colleghi; participantIds: id dei colleghi presenti (mai l'utente stesso).

CLIENTI (id: nome):
${list(ctx.customers, (c) => `${c.id}: ${c.name}${c.code ? ` [${c.code}]` : ""}`)}

COMMESSE/PROGETTI (id: nome - cliente):
${list(ctx.projects, (p) => `${p.id}: ${p.name}${p.customerName ? ` - ${p.customerName}` : ""}`)}

TIPI DI ATTIVITÀ (id: nome):
${list(ctx.activityTypes, (t) => `${t.id}: ${t.name}`)}

COLLEGHI (id: nome):
${list(ctx.colleagues, (c) => `${c.id}: ${c.name}`)}

Rispondi solo con il JSON richiesto.`;
}

function minutesBetween(start: string, end: string): number | null {
  const [sh, sm] = start.split(":").map(Number);
  const [eh, em] = end.split(":").map(Number);
  const diff = eh * 60 + em - (sh * 60 + sm);
  return diff > 0 ? diff : null;
}

/** Asks Ollama for a draft and validates every value against the database catalog. */
export async function draftReport(llm: LlmClient, transcript: string, ctx: DraftContext): Promise<ReportDraft> {
  const raw = await llm.chatJson(buildPrompt(ctx), transcript, reportSchema);
  const out = llmOutput.parse(raw ?? {});

  const customerIds = new Set(ctx.customers.map((c) => c.id));
  const typeIds = new Set(ctx.activityTypes.map((t) => t.id));
  const project = ctx.projects.find((p) => p.id === out.projectId) ?? null;
  const colleagues = new Map(ctx.colleagues.map((c) => [c.id, c]));

  let customerId = out.customerId !== null && out.customerId !== undefined && customerIds.has(out.customerId) ? out.customerId : null;
  // The project determines the customer when they disagree.
  if (project?.customerId) customerId = project.customerId;

  const startTime = out.startTime ?? null;
  const endTime = out.endTime ?? null;
  const fromTimes = startTime && endTime ? minutesBetween(startTime, endTime) : null;
  const workDate = out.workDate && out.workDate <= ctx.today ? out.workDate : null;

  const participants = [...new Set(out.participantIds)].flatMap((id) => (colleagues.has(id) ? [colleagues.get(id)!] : []));

  return {
    workDate,
    startTime,
    endTime,
    minutes: fromTimes ?? out.durationMinutes ?? null,
    customerId,
    projectId: project?.id ?? null,
    activityTypeId: out.activityTypeId !== null && out.activityTypeId !== undefined && typeIds.has(out.activityTypeId) ? out.activityTypeId : null,
    location: out.location?.trim() || null,
    description: out.description.trim(),
    materials: out.materials?.trim() || null,
    billable: out.billable ?? null,
    isTrip: out.isTrip || participants.length > 0,
    tripDestination: out.tripDestination?.trim() || out.location?.trim() || null,
    participants,
    engine: "ollama",
  };
}
