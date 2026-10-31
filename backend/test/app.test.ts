import assert from "node:assert/strict";
import { mkdtemp } from "node:fs/promises";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";
import { after, before, test } from "node:test";
import { exportJWK, generateKeyPair, SignJWT, createLocalJWKSet, type KeyLike } from "jose";
import { createApp } from "../src/app.js";
import { entraAuth } from "../src/auth.js";
import { UserStore } from "../src/store.js";
import type { TimeLogRequest } from "../src/types.js";
import type { ZohoPeople } from "../src/zoho.js";

const TENANT = "tenant-1";
const API = "api-client-1";
let privateKey: KeyLike;
let baseUrl: string;
let server: ReturnType<ReturnType<typeof createApp>["listen"]>;
const added: { email: string; req: TimeLogRequest }[] = [];
const mails: { to: string; subject: string }[] = [];

const zoho: ZohoPeople = {
  findEmployee: async (email) => (email === "mario@gb.it" ? { email, employeeId: "GB-007", name: "Mario Rossi" } : null),
  getJobs: async () => [{ jobId: "42", jobName: "Sviluppo", projectName: "Portale" }],
  addTimeLog: async (email, req) => {
    added.push({ email, req });
    return "tl-1";
  },
  getTimeLogs: async () => [],
  getLeaves: async () => [{ id: "1", leaveType: "Ferie", from: "2026-11-02", to: "2026-11-04", status: "Pending" }],
};

async function token(claims: Record<string, unknown>, opts: { aud?: string; iss?: string } = {}) {
  return new SignJWT({ scp: "access_as_user", ...claims })
    .setProtectedHeader({ alg: "RS256", kid: "k1" })
    .setIssuer(opts.iss ?? `https://login.microsoftonline.com/${TENANT}/v2.0`)
    .setAudience(opts.aud ?? API)
    .setIssuedAt()
    .setExpirationTime("10m")
    .sign(privateKey);
}

async function call(method: string, p: string, tok?: string, body?: unknown) {
  const res = await fetch(baseUrl + p, {
    method,
    headers: { ...(tok ? { Authorization: `Bearer ${tok}` } : {}), "Content-Type": "application/json" },
    body: body ? JSON.stringify(body) : undefined,
  });
  return { status: res.status, body: (await res.json()) as any };
}

before(async () => {
  const pair = await generateKeyPair("RS256");
  privateKey = pair.privateKey;
  const jwk = { ...(await exportJWK(pair.publicKey)), kid: "k1", alg: "RS256" };
  const auth = entraAuth({ tenantId: TENANT, apiClientId: API, allowedDomains: ["gb.it"], keys: createLocalJWKSet({ keys: [jwk] }) });
  const store = new UserStore(await mkdtemp(path.join(tmpdir(), "gb-")), "Europe/Rome");
  const mailer = { send: async (to: string, subject: string) => void mails.push({ to, subject }) };
  server = createApp({ auth, zoho, mailer, store }).listen(0);
  baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

after(() => server.close());

test("rejects missing, foreign or wrong-audience tokens", async () => {
  assert.equal((await call("GET", "/api/jobs")).status, 401);
  assert.equal((await call("GET", "/api/jobs", await token({ preferred_username: "x@gb.it" }, { aud: "other" }))).status, 401);
  assert.equal((await call("GET", "/api/jobs", await token({ preferred_username: "x@evil.com" }))).status, 403);
  assert.equal((await call("GET", "/api/jobs", await token({ preferred_username: "x@gb.it", scp: "other" }))).status, 403);
});

test("profile links the Microsoft account to the Zoho employee", async () => {
  const me = await call("GET", "/api/me", await token({ preferred_username: "Mario@gb.it", name: "Mario" }));
  assert.equal(me.status, 200);
  assert.equal(me.body.email, "mario@gb.it");
  assert.equal(me.body.zohoEmployeeId, "GB-007");
  assert.deepEqual(me.body.preferences.reminderTimes, ["12:30", "17:30"]);

  const unknown = await call("GET", "/api/me", await token({ preferred_username: "nobody@gb.it" }));
  assert.equal(unknown.status, 404);
});

test("time log is sent to Zoho with the token's email and confirmed by email", async () => {
  const tok = await token({ preferred_username: "mario@gb.it" });
  const res = await call("POST", "/api/timelogs", tok, {
    workDate: "2026-10-30",
    jobId: "42",
    hours: "03:30",
    description: "Sviluppo login",
    billable: true,
    source: "voice",
  });
  assert.equal(res.status, 201);
  assert.equal(res.body.id, "tl-1");
  assert.equal(res.body.emailSent, true);
  assert.equal(added.at(-1)!.email, "mario@gb.it");
  assert.equal(mails.at(-1)!.to, "mario@gb.it");
  assert.match(mails.at(-1)!.subject, /03:30/);
});

test("validation errors", async () => {
  const tok = await token({ preferred_username: "mario@gb.it" });
  const bad = await call("POST", "/api/timelogs", tok, { workDate: "30/10/2026", jobId: "42", hours: "25:00", description: "" });
  assert.equal(bad.status, 400);
  const future = await call("POST", "/api/timelogs", tok, { workDate: "2999-01-01", jobId: "42", hours: "01:00", description: "x" });
  assert.equal(future.status, 400);
  const range = await call("GET", "/api/leaves?from=2026-12-01&to=2026-01-01", tok);
  assert.equal(range.status, 400);
});

test("preferences update and leave list", async () => {
  const tok = await token({ preferred_username: "mario@gb.it" });
  const prefs = await call("PUT", "/api/me/preferences", tok, {
    reminderTimes: ["18:00", "09:15", "18:00"],
    weekdaysOnly: true,
    emailReminders: false,
    emailConfirmations: true,
    timeZone: "Europe/Rome",
  });
  assert.equal(prefs.status, 200);
  assert.deepEqual(prefs.body.reminderTimes, ["09:15", "18:00"]);
  const leaves = await call("GET", "/api/leaves?from=2026-01-01&to=2026-12-31", tok);
  assert.equal(leaves.body[0].leaveType, "Ferie");
});
