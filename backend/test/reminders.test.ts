import assert from "node:assert/strict";
import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { test } from "node:test";
import { dueReminderKeys, localTime, runReminderTick } from "../src/reminders.js";
import { UserStore } from "../src/store.js";
import { defaultPreferences, type TimeLog } from "../src/types.js";
import type { ZohoPeople } from "../src/zoho.js";

// Friday 30 Oct 2026, 11:31 UTC = 12:31 in Rome (CET, after the DST change of 25 Oct)
const friday = new Date("2026-10-30T11:31:00Z");

test("localTime converts to the user's time zone", () => {
  assert.deepEqual(localTime(friday, "Europe/Rome"), { date: "2026-10-30", minutes: 12 * 60 + 31, weekday: 5 });
});

test("dueReminderKeys honours times, grace window, weekends and already-sent keys", () => {
  const user = { email: "a@gb.it", preferences: defaultPreferences("Europe/Rome"), remindersSent: [], submissions: [] };
  assert.deepEqual(dueReminderKeys(user, friday), [{ key: "2026-10-30 12:30", date: "2026-10-30" }]);
  assert.deepEqual(dueReminderKeys({ ...user, remindersSent: ["2026-10-30 12:30"] }, friday), []);
  assert.deepEqual(dueReminderKeys(user, new Date("2026-10-30T11:45:00Z")), []);
  const saturday = new Date("2026-10-31T11:31:00Z");
  assert.deepEqual(dueReminderKeys(user, saturday), []);
  assert.equal(dueReminderKeys({ ...user, preferences: { ...user.preferences, weekdaysOnly: false } }, saturday).length, 1);
  assert.deepEqual(dueReminderKeys({ ...user, preferences: { ...user.preferences, emailReminders: false } }, friday), []);
});

test("runReminderTick emails only users without time logs, once", async () => {
  const store = new UserStore(await mkdtemp(path.join(tmpdir(), "gb-")), "Europe/Rome");
  await store.upsert("empty@gb.it", () => {});
  await store.upsert("busy@gb.it", () => {});
  const sent: string[] = [];
  const zoho = {
    getTimeLogs: async (email: string) =>
      email === "busy@gb.it" ? ([{ id: "1", workDate: "2026-10-30", hours: "08:00", billable: true }] as TimeLog[]) : [],
  } as unknown as ZohoPeople;
  const mailer = { send: async (to: string) => void sent.push(to) };

  await runReminderTick(store, zoho, mailer, friday);
  await runReminderTick(store, zoho, mailer, new Date("2026-10-30T11:33:00Z"));
  assert.deepEqual(sent, ["empty@gb.it"]);
  assert.deepEqual(store.get("busy@gb.it")!.remindersSent, ["2026-10-30 12:30"]);
});
