import assert from "node:assert/strict";
import { mkdtemp, mkdir, writeFile } from "node:fs/promises";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";
import { after, before, describe, test } from "node:test";
import type { Knex } from "knex";
import { createApp } from "../src/app.js";
import { Repo } from "../src/db/repo.js";
import type { LlmClient } from "../src/ollama.js";
import { testDb, today, tokenFactory } from "./helpers.js";

let db: Knex;
let baseUrl: string;
let server: ReturnType<ReturnType<typeof createApp>["listen"]>;
let token: Awaited<ReturnType<typeof tokenFactory>>["token"];
const mails: { to: string; subject: string }[] = [];
const pushes: { userId: number; title: string; url: string }[] = [];
const push = {
  publicKey: "BPublicVapidKey",
  sendToUser: async (userId: number, p: { title: string; url: string }) => (pushes.push({ userId, ...p }), 1),
};
let llmAnswer: unknown = {};
const llm: LlmClient = { chatJson: async () => llmAnswer };

const mario = () => token({ preferred_username: "mario.rossi@gb.it", name: "Mario Rossi", oid: "o1" });
const luigi = () => token({ preferred_username: "luigi.verdi@gb.it", name: "Luigi Verdi" });
const anna = () => token({ preferred_username: "anna.bianchi@gb.it", name: "Anna Bianchi" });

async function call(method: string, p: string, tok?: string, body?: unknown) {
  const res = await fetch(baseUrl + p, {
    method,
    headers: { ...(tok ? { Authorization: `Bearer ${tok}` } : {}), "Content-Type": "application/json" },
    body: body ? JSON.stringify(body) : undefined,
  });
  return { status: res.status, body: (await res.json()) as any };
}

before(async () => {
  db = await testDb();
  const f = await tokenFactory();
  token = f.token;
  const mailer = { send: async (to: string, subject: string) => void mails.push({ to, subject }) };
  const dist = await mkdtemp(path.join(tmpdir(), "gb-web-"));
  await mkdir(path.join(dist, "assets"));
  await writeFile(path.join(dist, "index.html"), "<!doctype html><title>GB</title>");
  await writeFile(path.join(dist, "assets", "app-123.js"), "console.log(1)");
  server = createApp({
    auth: f.auth,
    repo: new Repo(db),
    mailer,
    llm,
    autoProvisionUsers: true,
    defaultTimeZone: "Europe/Rome",
    push,
    web: { clientId: "web-client", tenantId: "tenant-1", apiScope: "api://api-client-1/access_as_user", distDir: dist },
  }).listen(0);
  baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  // Everybody logs in once (users are created on first Microsoft login)
  for (const t of [mario, luigi, anna]) assert.equal((await call("GET", "/api/me", await t())).status, 200);
});

after(async () => {
  server.close();
  await db.destroy();
});

describe("auth", () => {
  test("rejects missing, wrong-audience, foreign-domain and wrong-scope tokens", async () => {
    assert.equal((await call("GET", "/api/catalog")).status, 401);
    assert.equal((await call("GET", "/api/catalog", await token({ preferred_username: "x@gb.it" }, { aud: "other" }))).status, 401);
    assert.equal((await call("GET", "/api/catalog", await token({ preferred_username: "x@evil.com" }))).status, 403);
    assert.equal((await call("GET", "/api/catalog", await token({ preferred_username: "x@gb.it", scp: "other" }))).status, 403);
  });

  test("first login creates the user with default preferences", async () => {
    const me = await call("GET", "/api/me", await mario());
    assert.equal(me.body.email, "mario.rossi@gb.it");
    assert.equal(me.body.name, "Mario Rossi");
    assert.deepEqual(me.body.preferences.reminderTimes, ["12:30", "17:30"]);
  });

  test("deactivated users are refused", async () => {
    await db("users").insert({ email: "ex@gb.it", is_active: false });
    assert.equal((await call("GET", "/api/me", await token({ preferred_username: "ex@gb.it" }))).status, 403);
  });
});

describe("catalog and activities", () => {
  test("catalog lists customers, projects with customer and default activity types", async () => {
    const c = await call("GET", "/api/catalog", await mario());
    assert.equal(c.body.customers.length, 2);
    assert.equal(c.body.projects[0].customerName, "Acme Industrie");
    assert.ok(c.body.activityTypes.some((t: any) => t.name === "Manutenzione"));
    assert.equal(c.body.aiEnabled, true);
  });

  test("an activity with times is saved, minutes computed and confirmed by email", async () => {
    const res = await call("POST", "/api/activities", await mario(), {
      workDate: today(),
      startTime: "09:00",
      endTime: "12:30",
      customerId: 1,
      projectId: 1,
      activityTypeId: 3,
      location: "Milano",
      description: "Sostituzione centralina",
      materials: "Centralina X200",
      billable: true,
      source: "voice",
    });
    assert.equal(res.status, 201, JSON.stringify(res.body));
    assert.equal(res.body.activity.minutes, 210);
    assert.equal(res.body.activity.hours, "03:30");
    assert.equal(res.body.activity.customerName, "Acme Industrie");
    assert.equal(res.body.emailSent, true);
    assert.match(mails.at(-1)!.subject, /Rapportino registrato/);

    const list = await call("GET", `/api/activities?from=${today()}&to=${today()}`, await mario());
    assert.equal(list.body.length, 1);
    assert.equal(list.body[0].materials, "Centralina X200");
    assert.equal(list.body[0].workDate, today());
  });

  test("validation", async () => {
    const t = await mario();
    const base = { workDate: today(), minutes: 60, description: "x" };
    assert.equal((await call("POST", "/api/activities", t, { ...base, workDate: "2999-01-01" })).status, 400);
    assert.equal((await call("POST", "/api/activities", t, { ...base, minutes: null, startTime: "12:00", endTime: "11:00" })).status, 400);
    assert.equal((await call("POST", "/api/activities", t, { ...base, minutes: null })).status, 400);
    assert.equal((await call("POST", "/api/activities", t, { ...base, customerId: 999 })).status, 400);
    assert.equal((await call("POST", "/api/activities", t, { ...base, trip: { destination: "Roma", participantIds: [999] } })).status, 400);
  });
});

describe("trips confirmed by colleagues", () => {
  let tripId: number;
  const ids: Record<string, number> = {};

  before(async () => {
    for (const u of await db("users").select("id", "email")) ids[u.email.split(".")[0]] = Number(u.id);
  });

  test("organizer saves an activity with a trip; colleagues are invited by email", async () => {
    mails.length = 0;
    const res = await call("POST", "/api/activities", await mario(), {
      workDate: today(),
      minutes: 480,
      customerId: 2,
      description: "Sopralluogo cantiere",
      trip: { destination: "Torino, cantiere Rossi", participantIds: [ids.luigi, ids.anna, ids.mario] },
    });
    assert.equal(res.status, 201, JSON.stringify(res.body));
    tripId = res.body.tripId;
    assert.ok(tripId);
    assert.deepEqual(
      mails.filter((m) => m.subject.startsWith("Conferma trasferta")).map((m) => m.to).sort(),
      ["anna.bianchi@gb.it", "luigi.verdi@gb.it"],
    );
    assert.deepEqual(
      pushes.filter((p) => p.title === "Conferma trasferta").map((p) => p.userId).sort(),
      [ids.luigi, ids.anna].sort(),
    );
    const trip = await call("GET", `/api/trips/${tripId}`, await mario());
    assert.equal(trip.body.status, "pending");
    assert.equal(trip.body.participants.length, 3); // organizer (self is not duplicated) + 2
    assert.equal(trip.body.myRole, "organizer");
  });

  test("participant sees it among pending, confirms and gets a copy of the activity", async () => {
    const pending = await call("GET", "/api/trips?scope=pending", await luigi());
    assert.deepEqual(pending.body.map((t: any) => t.id), [tripId]);

    mails.length = 0;
    const res = await call("POST", `/api/trips/${tripId}/respond`, await luigi(), { response: "confirm" });
    assert.equal(res.status, 200, JSON.stringify(res.body));
    assert.equal(res.body.myStatus, "confirmed");
    assert.equal(res.body.status, "pending"); // anna has not answered yet
    assert.equal(mails[0].to, "mario.rossi@gb.it");

    const acts = await call("GET", `/api/activities?from=${today()}&to=${today()}`, await luigi());
    assert.equal(acts.body.length, 1);
    assert.equal(acts.body[0].source, "trip_confirmation");
    assert.equal(acts.body[0].tripId, tripId);
    assert.equal(acts.body[0].minutes, 480);

    assert.equal((await call("POST", `/api/trips/${tripId}/respond`, await luigi(), { response: "confirm" })).status, 409);
  });

  test("organizer cannot answer; outsiders cannot see the trip", async () => {
    assert.equal((await call("POST", `/api/trips/${tripId}/respond`, await mario(), { response: "confirm" })).status, 400);
    const outsider = token({ preferred_username: "carlo@gb.it" });
    assert.equal((await call("GET", `/api/trips/${tripId}`, await outsider)).status, 404);
  });

  test("a rejection makes the trip partially confirmed and creates no activity", async () => {
    const res = await call("POST", `/api/trips/${tripId}/respond`, await anna(), { response: "reject", note: "Ero in ferie" });
    assert.equal(res.body.status, "partially_confirmed");
    const annaPart = res.body.participants.find((p: any) => p.email === "anna.bianchi@gb.it");
    assert.equal(annaPart.status, "rejected");
    assert.equal(annaPart.note, "Ero in ferie");
    const acts = await call("GET", `/api/activities?from=${today()}&to=${today()}`, await anna());
    assert.equal(acts.body.length, 0);
    const organizerView = await call("GET", "/api/trips", await mario());
    assert.equal(organizerView.body[0].status, "partially_confirmed");
  });

  test("colleague search", async () => {
    const res = await call("GET", "/api/users?q=verdi", await mario());
    assert.deepEqual(res.body.map((u: any) => u.email), ["luigi.verdi@gb.it"]);
  });
});

describe("leave requests", () => {
  test("create and list", async () => {
    const t = await mario();
    assert.equal((await call("POST", "/api/leaves", t, { leaveType: "Ferie", from: "2026-12-24", to: "2026-12-31", days: 4 })).status, 201);
    assert.equal((await call("POST", "/api/leaves", t, { leaveType: "Permesso", from: "2026-12-02", to: "2026-12-02", hours: "02:00" })).status, 201);
    assert.equal((await call("POST", "/api/leaves", t, { leaveType: "Ferie", from: "2026-12-31", to: "2026-12-01" })).status, 400);
    const list = await call("GET", "/api/leaves?from=2026-01-01&to=2026-12-31", t);
    assert.deepEqual(list.body.map((l: any) => [l.leaveType, l.status]), [["Ferie", "pending"], ["Permesso", "pending"]]);
    assert.equal(list.body[0].days, 4);
  });
});

describe("Ollama draft", () => {
  test("ids are validated against the catalog and colleagues resolved", async () => {
    const ids = Object.fromEntries((await db("users").select("id", "email")).map((u) => [u.email, Number(u.id)]));
    llmAnswer = {
      workDate: "2999-01-01", // future: dropped
      startTime: "8.30",
      endTime: "12:00",
      durationMinutes: 999,
      customerId: 2, // overridden by the project's customer
      projectId: 1,
      activityTypeId: 4242, // unknown: dropped
      location: "Milano",
      description: "Verifica impianto antincendio",
      materials: "",
      billable: false,
      isTrip: false,
      participantIds: [ids["luigi.verdi@gb.it"], 777],
    };
    const res = await call("POST", "/api/reports/draft", await mario(), { transcript: "ieri sono andato..." });
    assert.equal(res.status, 200, JSON.stringify(res.body));
    assert.equal(res.body.workDate, null);
    assert.equal(res.body.startTime, "08:30");
    assert.equal(res.body.minutes, 210);
    assert.equal(res.body.customerId, 1);
    assert.equal(res.body.projectId, 1);
    assert.equal(res.body.activityTypeId, null);
    assert.equal(res.body.materials, null);
    assert.equal(res.body.billable, false);
    assert.equal(res.body.isTrip, true);
    assert.deepEqual(res.body.participants.map((p: any) => p.name), ["Luigi Verdi"]);
  });
});

describe("web app and PWA", () => {
  test("public config for MSAL and web push", async () => {
    const res = await call("GET", "/config.json");
    assert.deepEqual(res.body, {
      msalClientId: "web-client",
      tenantId: "tenant-1",
      apiScope: "api://api-client-1/access_as_user",
      aiEnabled: true,
      pushPublicKey: "BPublicVapidKey",
    });
  });

  test("push subscriptions are saved per user and removed", async () => {
    const sub = { endpoint: "https://push.example.com/abc", keys: { p256dh: "p", auth: "a" } };
    assert.equal((await call("POST", "/api/push/subscriptions", await mario(), sub)).status, 201);
    // Same browser, another user after logout: the subscription moves to the new user.
    assert.equal((await call("POST", "/api/push/subscriptions", await luigi(), sub)).status, 201);
    const rows = await db("push_subscriptions").select("user_id");
    assert.equal(rows.length, 1);
    assert.equal((await call("POST", "/api/push/subscriptions", await mario(), { endpoint: "nope" })).status, 400);
    assert.equal((await call("DELETE", "/api/push/subscriptions", await luigi(), { endpoint: sub.endpoint })).status, 200);
    assert.equal((await db("push_subscriptions")).length, 0);
  });

  test("preferences: pushReminders kept when the Android app omits it", async () => {
    const t = await mario();
    const base = { reminderTimes: ["12:30"], weekdaysOnly: true, emailReminders: true, emailConfirmations: true, timeZone: "Europe/Rome" };
    assert.equal((await call("PUT", "/api/me/preferences", t, { ...base, pushReminders: false })).body.pushReminders, false);
    assert.equal((await call("PUT", "/api/me/preferences", t, base)).body.pushReminders, false);
  });

  test("serves the SPA with client-side routing fallback; unknown API paths stay JSON 404", async () => {
    const page = await fetch(`${baseUrl}/trasferte`);
    assert.equal(page.status, 200);
    assert.match(await page.text(), /<title>GB<\/title>/);
    const asset = await fetch(`${baseUrl}/assets/app-123.js`);
    assert.match(asset.headers.get("cache-control") ?? "", /immutable/);
    const api = await call("GET", "/api/nope", await mario());
    assert.equal(api.status, 404);
  });
});
