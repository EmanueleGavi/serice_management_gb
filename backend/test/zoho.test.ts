import assert from "node:assert/strict";
import { test } from "node:test";
import { normalizeLeave, normalizeTimeLog, toIsoDate, toZohoDate, ZohoError, ZohoPeopleClient } from "../src/zoho.js";

test("date conversions", () => {
  assert.equal(toZohoDate("2026-10-05"), "05-Oct-2026");
  assert.equal(toIsoDate("05-Oct-2026"), "2026-10-05");
  assert.equal(toIsoDate("2026-10-05"), "2026-10-05");
  assert.equal(toIsoDate("5/10/2026"), "2026-10-05");
});

test("normalizeTimeLog maps Zoho fields", () => {
  const log = normalizeTimeLog({
    timelogId: "123",
    workDate: "2026-10-30",
    jobName: "Sviluppo",
    projectName: "Portale",
    hoursInMins: 210,
    description: "login",
    billingStatus: "Non Billable",
    approvalStatus: "Approved",
  });
  assert.deepEqual(log, {
    id: "123",
    workDate: "2026-10-30",
    jobName: "Sviluppo",
    projectName: "Portale",
    hours: "03:30",
    description: "login",
    billable: false,
    approvalStatus: "Approved",
  });
});

test("normalizeLeave tolerates different payloads", () => {
  const leave = normalizeLeave("9", {
    LeaveType: "Ferie",
    From: "02-Nov-2026",
    To: "04-Nov-2026",
    Days: "3",
    ApprovalStatus: "Pending",
  });
  assert.equal(leave.id, "9");
  assert.equal(leave.from, "2026-11-02");
  assert.equal(leave.to, "2026-11-04");
  assert.equal(leave.days, 3);
  assert.equal(leave.status, "Pending");
});

function fakeFetch(handler: (url: URL, init?: RequestInit) => unknown) {
  const calls: URL[] = [];
  const impl = (async (input: string | URL, init?: RequestInit) => {
    const url = new URL(String(input));
    calls.push(url);
    if (url.pathname === "/oauth/v2/token") {
      return new Response(JSON.stringify({ access_token: "tok", expires_in: 3600 }));
    }
    return new Response(JSON.stringify(handler(url, init)));
  }) as typeof fetch;
  return { impl, calls };
}

const cfg = {
  accountsUrl: "https://accounts.zoho.eu",
  peopleUrl: "https://people.zoho.eu",
  clientId: "id",
  clientSecret: "secret",
  refreshToken: "refresh",
};

test("addTimeLog sends the expected parameters and caches the OAuth token", async () => {
  const { impl, calls } = fakeFetch(() => ({ response: { status: 0, result: [{ timeLogId: "555" }] } }));
  const client = new ZohoPeopleClient(cfg, impl);
  const req = { workDate: "2026-10-30", jobId: "42", hours: "02:30", description: "x", billable: false, source: "voice" as const };
  assert.equal(await client.addTimeLog("mario@gb.it", req), "555");
  await client.addTimeLog("mario@gb.it", req);
  const add = calls.find((c) => c.pathname.endsWith("/addtimelog"))!;
  assert.equal(add.searchParams.get("user"), "mario@gb.it");
  assert.equal(add.searchParams.get("hours"), "02:30");
  assert.equal(add.searchParams.get("billingStatus"), "Non Billable");
  assert.equal(calls.filter((c) => c.pathname === "/oauth/v2/token").length, 1);
});

test("Zoho errors are surfaced, 'no records' becomes an empty list", async () => {
  const errClient = new ZohoPeopleClient(
    cfg,
    fakeFetch(() => ({ response: { status: 1, errors: { code: 7012, message: "Invalid job" } } })).impl,
  );
  await assert.rejects(
    errClient.addTimeLog("a@b.it", { workDate: "2026-10-30", jobId: "1", hours: "01:00", description: "x", billable: true, source: "manual" }),
    (e: unknown) => e instanceof ZohoError && /Invalid job/.test(e.message),
  );
  const emptyClient = new ZohoPeopleClient(
    cfg,
    fakeFetch(() => ({ response: { status: 1, errors: { code: 7024, message: "No records found" } } })).impl,
  );
  assert.deepEqual(await emptyClient.getTimeLogs("a@b.it", "2026-10-01", "2026-10-31"), []);
});

test("findEmployee reads the employee form", async () => {
  const client = new ZohoPeopleClient(
    cfg,
    fakeFetch(() => ({
      response: { status: 0, result: [{ "1000": [{ EmployeeID: "GB-007", FirstName: "Mario", LastName: "Rossi", EmailID: "mario@gb.it" }] }] },
    })).impl,
  );
  assert.deepEqual(await client.findEmployee("mario@gb.it"), {
    recordId: "1000",
    employeeId: "GB-007",
    name: "Mario Rossi",
    email: "mario@gb.it",
  });
});
