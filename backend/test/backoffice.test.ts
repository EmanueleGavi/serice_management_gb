import assert from "node:assert/strict";
import type { AddressInfo } from "node:net";
import { after, before, describe, test } from "node:test";
import type { Knex } from "knex";
import { createApp } from "../src/app.js";
import { loadConfig } from "../src/config.js";
import { Repo } from "../src/db/repo.js";
import type { LlmClient } from "../src/ollama.js";
import { testDb, today, tokenFactory } from "./helpers.js";

let db: Knex;
let baseUrl: string;
let server: ReturnType<ReturnType<typeof createApp>["listen"]>;
let token: Awaited<ReturnType<typeof tokenFactory>>["token"];
const mails: { to: string; subject: string }[] = [];
const llm: LlmClient = { chatJson: async () => ({ description: "Bozza" }) };

const admin = () => token({ preferred_username: "admin@gb.it", name: "Admin" });
const mario = () => token({ preferred_username: "mario.rossi@gb.it", name: "Mario Rossi" });
const luigi = () => token({ preferred_username: "luigi.verdi@gb.it", name: "Luigi Verdi" });

async function call(method: string, p: string, tok?: string, body?: unknown) {
  const res = await fetch(baseUrl + p, {
    method,
    headers: { ...(tok ? { Authorization: `Bearer ${tok}` } : {}), "Content-Type": "application/json" },
    body: body ? JSON.stringify(body) : undefined,
  });
  return { status: res.status, headers: res.headers, body: (await res.json()) as any };
}

const ids: Record<string, number> = {};

before(async () => {
  db = await testDb();
  const f = await tokenFactory();
  token = f.token;
  server = createApp({
    auth: f.auth,
    repo: new Repo(db),
    mailer: { send: async (to: string, subject: string) => void mails.push({ to, subject }) },
    llm,
    autoProvisionUsers: true,
    adminEmails: ["admin@gb.it"],
    rateLimits: { draftMax: 2 },
    defaultTimeZone: "Europe/Rome",
  }).listen(0);
  baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  for (const t of [admin, mario, luigi]) assert.equal((await call("GET", "/api/me", await t())).status, 200);
  for (const u of await db("users").select("id", "email")) ids[u.email.split("@")[0].split(".")[0]] = Number(u.id);
});

after(async () => {
  server.close();
  await db.destroy();
});

describe("hardening", () => {
  test("security headers on API and public responses", async () => {
    const res = await call("GET", "/health");
    assert.match(res.headers.get("content-security-policy") ?? "", /default-src 'self'/);
    assert.match(res.headers.get("content-security-policy") ?? "", /frame-ancestors 'none'/);
    assert.equal(res.headers.get("x-content-type-options"), "nosniff");
    assert.equal(res.headers.get("x-frame-options"), "DENY");
    assert.equal(res.headers.get("referrer-policy"), "same-origin");
  });

  test("config: auto-provisioning is off by default and requires allowed domains", () => {
    const base = { AZURE_TENANT_ID: "t", AZURE_API_CLIENT_ID: "a" };
    assert.equal(loadConfig(base as NodeJS.ProcessEnv).AUTO_PROVISION_USERS, false);
    assert.throws(() => loadConfig({ ...base, AUTO_PROVISION_USERS: "true" } as NodeJS.ProcessEnv), /ALLOWED_EMAIL_DOMAINS/);
    assert.equal(
      loadConfig({ ...base, AUTO_PROVISION_USERS: "true", ALLOWED_EMAIL_DOMAINS: "gb.it" } as NodeJS.ProcessEnv)
        .AUTO_PROVISION_USERS,
      true,
    );
    assert.throws(() => loadConfig({ ...base, ADMIN_EMAILS: "not-an-email" } as NodeJS.ProcessEnv), /ADMIN_EMAILS/);
  });

  test("ADMIN_EMAILS bootstraps an admin even with auto-provisioning off", async () => {
    const repo = new Repo(db);
    const boss = await repo.ensureUser({ email: "boss@gb.it", name: "Boss" }, false, "Europe/Rome", ["boss@gb.it"]);
    assert.equal(boss?.role, "admin");
    assert.equal(await repo.ensureUser({ email: "sconosciuto@gb.it" }, false, "Europe/Rome", ["boss@gb.it"]), null);
  });

  test("the Ollama draft endpoint is rate limited per user", async () => {
    const t = await luigi();
    const body = { transcript: "stamattina manutenzione da Acme" };
    assert.equal((await call("POST", "/api/reports/draft", t, body)).status, 200);
    assert.equal((await call("POST", "/api/reports/draft", t, body)).status, 200);
    const third = await call("POST", "/api/reports/draft", t, body);
    assert.equal(third.status, 429);
    assert.ok(Number(third.headers.get("retry-after")) > 0);
    // Another user has their own bucket.
    assert.equal((await call("POST", "/api/reports/draft", await mario(), body)).status, 200);
  });
});

describe("roles", () => {
  test("/api/me exposes the role; ADMIN_EMAILS user is admin", async () => {
    assert.equal((await call("GET", "/api/me", await admin())).body.role, "admin");
    assert.equal((await call("GET", "/api/me", await mario())).body.role, "employee");
  });

  test("employees cannot reach the back office", async () => {
    const t = await mario();
    for (const p of ["/api/admin/leaves", "/api/admin/catalog", "/api/admin/users"]) {
      assert.equal((await call("GET", p, t)).status, 403, p);
    }
    assert.equal((await call("POST", "/api/admin/customers", t, { name: "X" })).status, 403);
  });
});

describe("edit and delete own activities", () => {
  let activityId: number;

  test("create, edit, and nobody else can touch it", async () => {
    const created = await call("POST", "/api/activities", await mario(), {
      workDate: today(),
      minutes: 60,
      description: "Prima versione",
    });
    activityId = created.body.activity.id;

    const edited = await call("PUT", `/api/activities/${activityId}`, await mario(), {
      workDate: today(),
      startTime: "09:00",
      endTime: "11:00",
      customerId: 1,
      description: "Versione corretta",
      billable: false,
    });
    assert.equal(edited.status, 200, JSON.stringify(edited.body));
    assert.equal(edited.body.activity.description, "Versione corretta");
    assert.equal(edited.body.activity.minutes, 120);
    assert.equal(edited.body.activity.billable, false);

    const body = { workDate: today(), minutes: 30, description: "Non tuo" };
    assert.equal((await call("PUT", `/api/activities/${activityId}`, await luigi(), body)).status, 404);
    assert.equal((await call("DELETE", `/api/activities/${activityId}`, await luigi())).status, 404);
    assert.equal(
      (await call("PUT", `/api/activities/${activityId}`, await mario(), { ...body, workDate: "2999-01-01" })).status,
      400,
    );
  });

  test("delete removes it", async () => {
    assert.equal((await call("DELETE", `/api/activities/${activityId}`, await mario())).status, 200);
    const list = await call("GET", `/api/activities?from=${today()}&to=${today()}`, await mario());
    assert.equal(list.body.some((a: any) => a.id === activityId), false);
  });
});

describe("trip cancellation", () => {
  test("only the organizer cancels; confirmed copies are removed and participants notified", async () => {
    const created = await call("POST", "/api/activities", await mario(), {
      workDate: today(),
      minutes: 240,
      description: "Trasferta da annullare",
      trip: { destination: "Bologna", participantIds: [ids.luigi] },
    });
    const tripId = created.body.tripId;
    assert.equal((await call("POST", `/api/trips/${tripId}/respond`, await luigi(), { response: "confirm" })).status, 200);
    let luigiActs = await call("GET", `/api/activities?from=${today()}&to=${today()}`, await luigi());
    assert.equal(luigiActs.body.some((a: any) => a.tripId === tripId), true);

    assert.equal((await call("POST", `/api/trips/${tripId}/cancel`, await luigi())).status, 403);
    mails.length = 0;
    const cancelled = await call("POST", `/api/trips/${tripId}/cancel`, await mario());
    assert.equal(cancelled.status, 200, JSON.stringify(cancelled.body));
    assert.equal(cancelled.body.status, "cancelled");
    assert.ok(mails.some((m) => m.to === "luigi.verdi@gb.it" && /annullata/i.test(m.subject)));

    luigiActs = await call("GET", `/api/activities?from=${today()}&to=${today()}`, await luigi());
    assert.equal(luigiActs.body.some((a: any) => a.tripId === tripId), false);
    // The organizer's own report survives as a normal activity.
    const marioActs = await call("GET", `/api/activities?from=${today()}&to=${today()}`, await mario());
    assert.equal(marioActs.body.some((a: any) => a.id === created.body.activity.id), true);

    assert.equal((await call("POST", `/api/trips/${tripId}/cancel`, await mario())).status, 409);
    assert.equal((await call("POST", `/api/trips/${tripId}/respond`, await luigi(), { response: "confirm" })).status, 409);
  });

  test("deleting the organizer's report cancels the trip", async () => {
    const created = await call("POST", "/api/activities", await mario(), {
      workDate: today(),
      minutes: 120,
      description: "Altra trasferta",
      trip: { destination: "Genova", participantIds: [ids.luigi] },
    });
    const res = await call("DELETE", `/api/activities/${created.body.activity.id}`, await mario());
    assert.equal(res.body.tripCancelled, true);
    const trip = await call("GET", `/api/trips/${created.body.tripId}`, await mario());
    assert.equal(trip.body.status, "cancelled");
  });
});

describe("admin back office", () => {
  test("leave approval flow with notification", async () => {
    await call("POST", "/api/leaves", await mario(), { leaveType: "Ferie", from: "2027-01-04", to: "2027-01-08", days: 5 });
    const pending = await call("GET", "/api/admin/leaves", await admin());
    const leave = pending.body.find((l: any) => l.userEmail === "mario.rossi@gb.it");
    assert.ok(leave, JSON.stringify(pending.body));

    mails.length = 0;
    const decided = await call("POST", `/api/admin/leaves/${leave.id}/decision`, await admin(), {
      decision: "approve",
      note: "Buone ferie",
    });
    assert.equal(decided.status, 200, JSON.stringify(decided.body));
    assert.equal(decided.body.status, "approved");
    assert.ok(mails.some((m) => m.to === "mario.rossi@gb.it" && /approvate/i.test(m.subject)));
    assert.equal(
      (await call("POST", `/api/admin/leaves/${leave.id}/decision`, await admin(), { decision: "reject" })).status,
      409,
    );

    const mine = await call("GET", "/api/leaves?from=2027-01-01&to=2027-01-31", await mario());
    assert.equal(mine.body[0].status, "approved");
    assert.equal(mine.body[0].decisionNote, "Buone ferie");
  });

  test("catalog CRUD with soft deactivation", async () => {
    const t = await admin();
    const customer = await call("POST", "/api/admin/customers", t, { name: "Nuovo Cliente", code: "NC" });
    assert.equal(customer.status, 201);
    const project = await call("POST", "/api/admin/projects", t, {
      name: "Nuova commessa",
      customerId: customer.body.id,
    });
    assert.equal(project.status, 201);
    assert.equal((await call("POST", "/api/admin/projects", t, { name: "X", customerId: 999 })).status, 400);

    const type = await call("POST", "/api/admin/activity-types", t, { name: "Sopralluogo", sortOrder: 50 });
    assert.equal(type.status, 201);
    assert.equal((await call("POST", "/api/admin/activity-types", t, { name: "sopralluogo" })).status, 409);

    // Deactivate the customer: gone from the public catalog, still in the admin one.
    assert.equal(
      (await call("PUT", `/api/admin/customers/${customer.body.id}`, t, { name: "Nuovo Cliente", code: "NC", isActive: false }))
        .status,
      200,
    );
    const pub = await call("GET", "/api/catalog", await mario());
    assert.equal(pub.body.customers.some((c: any) => c.id === customer.body.id), false);
    const adm = await call("GET", "/api/admin/catalog", t);
    assert.equal(adm.body.customers.find((c: any) => c.id === customer.body.id).isActive, false);
  });

  test("user management: promotion works, self-demotion is refused", async () => {
    const t = await admin();
    const users = await call("GET", "/api/admin/users", t);
    const luigiRow = users.body.find((u: any) => u.email === "luigi.verdi@gb.it");
    assert.equal(luigiRow.role, "employee");

    assert.equal(
      (await call("PUT", `/api/admin/users/${luigiRow.id}`, t, { role: "admin", isActive: true, name: "Luigi Verdi" })).status,
      200,
    );
    assert.equal((await call("GET", "/api/me", await luigi())).body.role, "admin");

    const me = (await call("GET", "/api/me", t)).body;
    assert.equal(
      (await call("PUT", `/api/admin/users/${me.id}`, t, { role: "employee", isActive: true })).status,
      400,
    );
    // Demote Luigi back so later tests keep a single admin.
    assert.equal(
      (await call("PUT", `/api/admin/users/${luigiRow.id}`, t, { role: "employee", isActive: true, name: "Luigi Verdi" }))
        .status,
      200,
    );
  });
});
