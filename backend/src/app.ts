import express, { type NextFunction, type Request, type Response } from "express";
import { z } from "zod";
import { confirmationEmail, type Mailer } from "./mail.js";
import type { UserStore } from "./store.js";
import type { ZohoPeople } from "./zoho.js";
import { ZohoError } from "./zoho.js";

export interface AppDeps {
  auth: express.RequestHandler;
  zoho: ZohoPeople;
  mailer: Mailer;
  store: UserStore;
}

const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Data nel formato yyyy-MM-dd");
const hhmm = z.string().regex(/^([01]?\d|2[0-3]):[0-5]\d$/, "Orario nel formato HH:mm");

const timeLogSchema = z.object({
  workDate: isoDate,
  jobId: z.string().min(1),
  hours: z
    .string()
    .regex(/^\d{1,2}:[0-5]\d$/, "Ore nel formato HH:mm")
    .refine((h) => {
      const [hh, mm] = h.split(":").map(Number);
      const total = hh * 60 + mm;
      return total > 0 && total <= 24 * 60;
    }, "Ore tra 00:01 e 24:00"),
  description: z.string().trim().min(1).max(2000),
  billable: z.boolean().default(true),
  source: z.enum(["manual", "voice"]).default("manual"),
});

const preferencesSchema = z.object({
  reminderTimes: z.array(hhmm).max(10),
  weekdaysOnly: z.boolean(),
  emailReminders: z.boolean(),
  emailConfirmations: z.boolean(),
  timeZone: z.string().refine((tz) => {
    try {
      new Intl.DateTimeFormat("en-US", { timeZone: tz });
      return true;
    } catch {
      return false;
    }
  }, "Fuso orario non valido"),
});

const rangeSchema = z.object({ from: isoDate, to: isoDate }).refine((r) => r.from <= r.to, "from deve precedere to");

const today = () => new Date().toISOString().slice(0, 10);

export function createApp({ auth, zoho, mailer, store }: AppDeps) {
  const app = express();
  app.disable("x-powered-by");
  app.use(express.json({ limit: "64kb" }));

  app.get("/health", (_req, res) => {
    res.json({ ok: true });
  });

  app.use("/api", auth);

  /** Ensures the user exists locally and is linked to the Zoho People employee. */
  async function ensureUser(req: Request) {
    const { email, name } = req.user!;
    const existing = store.get(email);
    if (existing?.zohoEmployeeId) return existing;
    const employee = await zoho.findEmployee(email);
    return store.upsert(email, (u) => {
      u.name = employee?.name ?? name ?? u.name;
      u.zohoEmployeeId = employee?.employeeId ?? employee?.recordId ?? u.zohoEmployeeId;
    });
  }

  app.get("/api/me", async (req, res) => {
    const user = await ensureUser(req);
    if (!user.zohoEmployeeId) {
      return res.status(404).json({
        error: `Nessun dipendente Zoho People associato a ${user.email}. Contatta l'amministratore.`,
      });
    }
    res.json({ email: user.email, name: user.name, zohoEmployeeId: user.zohoEmployeeId, preferences: user.preferences });
  });

  app.put("/api/me/preferences", async (req, res) => {
    const prefs = preferencesSchema.parse(req.body);
    const user = await store.upsert(req.user!.email, (u) => {
      u.preferences = { ...prefs, reminderTimes: [...new Set(prefs.reminderTimes)].sort() };
    });
    res.json(user.preferences);
  });

  app.get("/api/jobs", async (req, res) => {
    res.json(await zoho.getJobs(req.user!.email));
  });

  app.post("/api/timelogs", async (req, res) => {
    const body = timeLogSchema.parse(req.body);
    if (body.workDate > today()) return res.status(400).json({ error: "Non è possibile inserire attività future" });

    const email = req.user!.email;
    const id = await zoho.addTimeLog(email, body);
    const user = await store.upsert(email, (u) => {
      u.name ??= req.user!.name;
      u.submissions.push({
        at: new Date().toISOString(),
        workDate: body.workDate,
        jobId: body.jobId,
        hours: body.hours,
        source: body.source,
        zohoId: id,
      });
    });

    let emailSent = false;
    if (user.preferences.emailConfirmations) {
      try {
        const job = (await zoho.getJobs(email).catch(() => [])).find((j) => j.jobId === body.jobId);
        const label = job ? [job.projectName, job.jobName].filter(Boolean).join(" · ") : body.jobId;
        const mail = confirmationEmail(user.name, body, label);
        await mailer.send(email, mail.subject, mail.html);
        emailSent = true;
      } catch (e) {
        console.error(`Confirmation email to ${email} failed:`, (e as Error).message);
      }
    }
    res.status(201).json({ id, message: "Attività registrata su Zoho People", emailSent });
  });

  app.get("/api/timelogs", async (req, res) => {
    const { from, to } = rangeSchema.parse(req.query);
    res.json(await zoho.getTimeLogs(req.user!.email, from, to));
  });

  app.get("/api/leaves", async (req, res) => {
    const { from, to } = rangeSchema.parse(req.query);
    res.json(await zoho.getLeaves(req.user!.email, from, to));
  });

  app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
    if (err instanceof z.ZodError) {
      return res.status(400).json({ error: "Dati non validi", details: err.issues.map((i) => i.message).join("; ") });
    }
    if (err instanceof ZohoError) return res.status(err.status).json({ error: err.message });
    console.error(err);
    res.status(500).json({ error: "Errore interno" });
  });

  return app;
}
