import { existsSync } from "node:fs";
import path from "node:path";
import express, { type NextFunction, type Request, type Response } from "express";
import type { Knex } from "knex";
import { z } from "zod";
import type { Repo } from "./db/repo.js";
import { confirmationEmail, tripInvitationEmail, tripResponseEmail, type Mailer } from "./mail.js";
import { draftReport, OllamaError, type LlmClient } from "./ollama.js";
import type { PushSender } from "./push.js";
import { localTime } from "./reminders.js";
import type { UserRow } from "./types.js";

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      account?: UserRow;
    }
  }
}

export interface AppDeps {
  auth: express.RequestHandler;
  repo: Repo;
  mailer: Mailer;
  /** null when OLLAMA_BASE_URL is not configured. */
  llm: LlmClient | null;
  autoProvisionUsers: boolean;
  defaultTimeZone: string;
  push?: PushSender;
  /** Public settings the web app/PWA reads at startup (GET /config.json). */
  web?: {
    clientId: string;
    tenantId: string;
    apiScope: string;
    /** Built web app to serve on the same origin (SPA fallback to index.html). */
    distDir?: string;
    corsOrigins?: string[];
  };
}

class HttpError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Data nel formato yyyy-MM-dd");
const hhmm = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Orario nel formato HH:mm");
const optionalId = z.number().int().positive().nullish();
const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .nullish()
    .transform((v) => v || null);

const activitySchema = z
  .object({
    workDate: isoDate,
    startTime: hhmm.nullish(),
    endTime: hhmm.nullish(),
    minutes: z.number().int().positive().max(24 * 60).nullish(),
    customerId: optionalId,
    projectId: optionalId,
    activityTypeId: optionalId,
    location: optionalText(300),
    description: z.string().trim().min(1, "Descrizione obbligatoria").max(4000),
    materials: optionalText(2000),
    billable: z.boolean().default(true),
    source: z.enum(["manual", "voice"]).default("manual"),
    trip: z
      .object({
        destination: z.string().trim().min(1).max(300),
        participantIds: z.array(z.number().int().positive()).max(20).default([]),
      })
      .nullish(),
  })
  .transform((a, ctx) => {
    let minutes = a.minutes ?? null;
    if (a.startTime && a.endTime) {
      const [sh, sm] = a.startTime.split(":").map(Number);
      const [eh, em] = a.endTime.split(":").map(Number);
      const diff = eh * 60 + em - (sh * 60 + sm);
      if (diff <= 0) ctx.addIssue({ code: "custom", message: "L'ora di fine deve seguire l'ora di inizio" });
      minutes = diff;
    }
    if (!minutes || minutes <= 0) ctx.addIssue({ code: "custom", message: "Indica la durata o gli orari" });
    return { ...a, minutes: minutes ?? 0 };
  });

const preferencesSchema = z.object({
  reminderTimes: z.array(z.string().regex(/^([01]?\d|2[0-3]):[0-5]\d$/)).max(10),
  weekdaysOnly: z.boolean(),
  emailReminders: z.boolean(),
  emailConfirmations: z.boolean(),
  /** Optional: the Android app does not send it (it uses local notifications). */
  pushReminders: z.boolean().optional(),
  timeZone: z.string().refine((tz) => {
    try {
      new Intl.DateTimeFormat("en-US", { timeZone: tz });
      return true;
    } catch {
      return false;
    }
  }, "Fuso orario non valido"),
});

const leaveSchema = z
  .object({
    leaveType: z.string().trim().min(1).max(50),
    from: isoDate,
    to: isoDate,
    hours: hhmm.nullish(),
    days: z.number().positive().max(366).nullish(),
    reason: optionalText(500),
  })
  .refine((l) => l.from <= l.to, "La data di inizio deve precedere quella di fine");

const rangeSchema = z.object({ from: isoDate, to: isoDate }).refine((r) => r.from <= r.to, "from deve precedere to");

const respondSchema = z.object({
  response: z.enum(["confirm", "reject"]),
  note: optionalText(500),
  /** On confirm, also create the participant's own activity copied from the organizer's one. */
  createActivity: z.boolean().default(true),
});

const pushSubscriptionSchema = z.object({
  endpoint: z.string().url().max(2000),
  keys: z.object({ p256dh: z.string().min(1).max(200), auth: z.string().min(1).max(100) }),
});

export function createApp(deps: AppDeps) {
  const { auth, repo, mailer, llm } = deps;
  const push = deps.push;
  const app = express();
  app.disable("x-powered-by");
  app.use(express.json({ limit: "64kb" }));

  // CORS only for explicitly configured origins (the web app is normally served on the same origin).
  const corsOrigins = new Set(deps.web?.corsOrigins ?? []);
  if (corsOrigins.size) {
    app.use((req, res, next) => {
      const origin = req.header("origin");
      if (origin && corsOrigins.has(origin)) {
        res.setHeader("Access-Control-Allow-Origin", origin);
        res.setHeader("Vary", "Origin");
        res.setHeader("Access-Control-Allow-Headers", "Authorization, Content-Type");
        res.setHeader("Access-Control-Allow-Methods", "GET, POST, PUT, DELETE, OPTIONS");
        if (req.method === "OPTIONS") return res.sendStatus(204);
      }
      next();
    });
  }

  app.get("/config.json", (_req, res) => {
    res.setHeader("Cache-Control", "no-cache");
    res.json({
      msalClientId: deps.web?.clientId ?? "",
      tenantId: deps.web?.tenantId ?? "",
      apiScope: deps.web?.apiScope ?? "",
      aiEnabled: Boolean(llm),
      pushPublicKey: push?.publicKey ?? null,
    });
  });

  app.get("/health", async (_req, res) => {
    await repo.db.raw("select 1 as ok");
    res.json({ ok: true, ai: Boolean(llm) });
  });

  // Microsoft token -> user row (created on first login when allowed)
  app.use("/api", auth, async (req, res, next) => {
    const account = await repo.ensureUser(req.user!, deps.autoProvisionUsers, deps.defaultTimeZone);
    if (!account) {
      return res.status(403).json({ error: `Utente ${req.user!.email} non abilitato. Contatta l'amministratore.` });
    }
    req.account = account;
    next();
  });

  const me = (req: Request) => req.account!;
  const todayFor = (u: UserRow) => localTime(new Date(), u.preferences.timeZone).date;

  /** Best-effort email: failures are logged, never block the request. */
  const sendMail = async (to: string, mail: { subject: string; html: string }) => {
    try {
      await mailer.send(to, mail.subject, mail.html);
      return true;
    } catch (e) {
      console.error(`Email to ${to} failed:`, (e as Error).message);
      return false;
    }
  };

  // ---------------------------------------------------------------- profile

  app.get("/api/me", (req, res) => {
    const u = me(req);
    res.json({ id: u.id, email: u.email, name: u.displayName, preferences: u.preferences });
  });

  app.put("/api/me/preferences", async (req, res) => {
    const prefs = preferencesSchema.parse(req.body);
    const normalized = {
      ...prefs,
      pushReminders: prefs.pushReminders ?? me(req).preferences.pushReminders,
      reminderTimes: [...new Set(prefs.reminderTimes.map((t) => t.padStart(5, "0")))].sort(),
    };
    await repo.savePreferences(me(req).id, normalized);
    res.json(normalized);
  });

  // ---------------------------------------------------------------- web push (PWA)

  app.post("/api/push/subscriptions", async (req, res) => {
    if (!push?.publicKey) throw new HttpError(503, "Notifiche push non configurate sul server");
    const sub = pushSubscriptionSchema.parse(req.body);
    await repo.savePushSubscription(me(req).id, sub, req.header("user-agent"));
    res.status(201).json({ ok: true });
  });

  app.delete("/api/push/subscriptions", async (req, res) => {
    const { endpoint } = z.object({ endpoint: z.string().url() }).parse(req.body);
    await repo.deletePushSubscription(endpoint, me(req).id);
    res.json({ ok: true });
  });

  /** Best-effort push: failures are logged, never block the request. */
  const sendPush = async (userId: number, payload: Parameters<PushSender["sendToUser"]>[1]) => {
    if (!push) return;
    try {
      await push.sendToUser(userId, payload);
    } catch (e) {
      console.error(`Push to user ${userId} failed:`, (e as Error).message);
    }
  };

  // ---------------------------------------------------------------- catalog

  app.get("/api/catalog", async (_req, res) => {
    res.json({ ...(await repo.catalog()), aiEnabled: Boolean(llm) });
  });

  app.get("/api/users", async (req, res) => {
    const q = typeof req.query.q === "string" ? req.query.q : undefined;
    res.json(await repo.listColleagues(me(req).id, q));
  });

  // ---------------------------------------------------------------- AI draft (Ollama)

  app.post("/api/reports/draft", async (req, res) => {
    if (!llm) return res.status(503).json({ error: "Compilazione automatica non configurata (Ollama)" });
    const { transcript } = z.object({ transcript: z.string().trim().min(3).max(5000) }).parse(req.body);
    const user = me(req);
    const [catalog, colleagues] = await Promise.all([repo.catalog(), repo.listColleagues(user.id)]);
    try {
      const draft = await draftReport(llm, transcript, { today: todayFor(user), ...catalog, colleagues });
      res.json(draft);
    } catch (e) {
      if (e instanceof OllamaError) return res.status(502).json({ error: e.message });
      throw e;
    }
  });

  // ---------------------------------------------------------------- activities

  async function validateRefs(a: { customerId?: number | null; projectId?: number | null; activityTypeId?: number | null }) {
    const checks: [string, "customers" | "projects" | "activity_types", number | null | undefined][] = [
      ["Cliente", "customers", a.customerId],
      ["Commessa", "projects", a.projectId],
      ["Tipo attività", "activity_types", a.activityTypeId],
    ];
    for (const [label, table, id] of checks) {
      if (id && !(await repo.exists(table, id))) throw new HttpError(400, `${label} non valido`);
    }
  }

  app.post("/api/activities", async (req, res) => {
    const a = activitySchema.parse(req.body);
    const user = me(req);
    if (a.workDate > todayFor(user)) throw new HttpError(400, "Non è possibile inserire attività future");
    await validateRefs(a);

    let participantIds: number[] = [];
    if (a.trip) {
      participantIds = [...new Set(a.trip.participantIds)].filter((id) => id !== user.id);
      const existing = await repo.existingUserIds(participantIds);
      if (existing.length !== participantIds.length) throw new HttpError(400, "Uno o più colleghi non esistono");
    }

    const { activityId, tripId } = await repo.db.transaction(async (trx: Knex.Transaction) => {
      const tripId = a.trip
        ? await repo.createTrip(
            user.id,
            {
              tripDate: a.workDate,
              destination: a.trip.destination,
              customerId: a.customerId,
              projectId: a.projectId,
              startTime: a.startTime,
              endTime: a.endTime,
              description: a.description,
            },
            participantIds,
            trx,
          )
        : null;
      const activityId = await repo.createActivity(user.id, { ...a, tripId }, trx);
      return { activityId, tripId };
    });

    const activity = (await repo.getActivity(activityId))!;
    let emailSent = false;
    if (user.preferences.emailConfirmations) emailSent = await sendMail(user.email, confirmationEmail(user.displayName, activity));

    if (tripId) {
      const trip = (await repo.getTrip(tripId, user.id))!;
      await Promise.all(
        trip.participants
          .filter((p) => p.role === "participant")
          .flatMap((p) => [
            sendMail(p.email, tripInvitationEmail(p.name, trip)),
            sendPush(p.userId, {
              title: "Conferma trasferta",
              body: `${trip.organizer.name}: ${trip.destination} (${trip.tripDate}). Hai partecipato?`,
              url: "/trasferte",
              tag: `trip-${trip.id}`,
            }),
          ]),
      );
    }
    res.status(201).json({ activity, emailSent, tripId });
  });

  app.get("/api/activities", async (req, res) => {
    const { from, to } = rangeSchema.parse(req.query);
    res.json(await repo.listActivities(me(req).id, from, to));
  });

  // ---------------------------------------------------------------- trips (multi-employee confirmation)

  app.get("/api/trips", async (req, res) => {
    const q = z
      .object({ scope: z.enum(["pending", "all"]).default("all"), from: isoDate.optional(), to: isoDate.optional() })
      .parse(req.query);
    res.json(await repo.listTrips(me(req).id, { pendingForMe: q.scope === "pending", from: q.from, to: q.to }));
  });

  app.get("/api/trips/:id", async (req, res) => {
    const trip = await repo.getTrip(Number(req.params.id), me(req).id);
    if (!trip) throw new HttpError(404, "Trasferta non trovata");
    res.json(trip);
  });

  app.post("/api/trips/:id/respond", async (req, res) => {
    const body = respondSchema.parse(req.body);
    const user = me(req);
    const tripId = Number(req.params.id);
    const trip = await repo.getTrip(tripId, user.id);
    if (!trip) throw new HttpError(404, "Trasferta non trovata");
    if (trip.myRole === "organizer") throw new HttpError(400, "L'organizzatore non deve confermare la propria trasferta");
    if (trip.myStatus !== "pending") throw new HttpError(409, "Hai già risposto a questa trasferta");

    const confirmed = body.response === "confirm";
    // Read outside the transaction: inside it only `trx` may be used.
    const source = confirmed && body.createActivity ? await repo.findTripActivity(tripId, trip.organizer.id) : null;
    await repo.db.transaction(async (trx: Knex.Transaction) => {
      let activityId: number | null = null;
      {
        if (source) {
          activityId = await repo.createActivity(
            user.id,
            {
              workDate: source.workDate,
              startTime: source.startTime,
              endTime: source.endTime,
              minutes: source.minutes,
              customerId: source.customerId,
              projectId: source.projectId,
              activityTypeId: source.activityTypeId,
              location: source.location,
              description: source.description,
              materials: null,
              billable: source.billable,
              source: "trip_confirmation",
              tripId,
            },
            trx,
          );
        }
      }
      await repo.setParticipantStatus(tripId, user.id, confirmed ? "confirmed" : "rejected", body.note, activityId, trx);
      await repo.refreshTripStatus(tripId, trx);
    });

    const updated = (await repo.getTrip(tripId, user.id))!;
    await Promise.all([
      sendMail(trip.organizer.email, tripResponseEmail(updated, user.displayName ?? user.email, confirmed, body.note)),
      sendPush(trip.organizer.id, {
        title: confirmed ? "Trasferta confermata" : "Trasferta rifiutata",
        body: `${user.displayName ?? user.email} ${confirmed ? "ha confermato" : "ha rifiutato"}: ${trip.destination} (${trip.tripDate})`,
        url: "/trasferte",
        tag: `trip-${trip.id}-${user.id}`,
      }),
    ]);
    res.json(updated);
  });

  // ---------------------------------------------------------------- leave

  app.get("/api/leaves", async (req, res) => {
    const { from, to } = rangeSchema.parse(req.query);
    res.json(await repo.listLeaves(me(req).id, from, to));
  });

  app.post("/api/leaves", async (req, res) => {
    const l = leaveSchema.parse(req.body);
    const id = await repo.createLeave(me(req).id, l);
    res.status(201).json({ id });
  });

  // ---------------------------------------------------------------- web app (PWA)

  const dist = deps.web?.distDir;
  if (dist && existsSync(path.join(dist, "index.html"))) {
    app.use(
      express.static(dist, {
        index: false,
        setHeaders: (res, file) => {
          // Hashed assets are immutable; the service worker and the HTML must always be revalidated.
          if (file.includes(`${path.sep}assets${path.sep}`)) res.setHeader("Cache-Control", "public, max-age=31536000, immutable");
          else res.setHeader("Cache-Control", "no-cache");
        },
      }),
    );
    // SPA fallback: every non-API GET returns index.html (client-side routing).
    app.get(/^\/(?!api\/|health$).*/, (_req, res) => {
      res.setHeader("Cache-Control", "no-cache");
      res.sendFile(path.resolve(dist, "index.html"));
    });
  }

  app.use("/api", (_req, res) => {
    res.status(404).json({ error: "Endpoint non trovato" });
  });

  // ---------------------------------------------------------------- errors

  app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
    if (err instanceof z.ZodError) {
      return res.status(400).json({ error: err.issues.map((i) => i.message).join("; ") });
    }
    if (err instanceof HttpError) return res.status(err.status).json({ error: err.message });
    console.error(err);
    res.status(500).json({ error: "Errore interno" });
  });

  return app;
}
