import assert from "node:assert/strict";
import { test } from "node:test";
import { Repo } from "../src/db/repo.js";
import { dueReminderKeys, localTime, runReminderTick } from "../src/reminders.js";
import { defaultPreferences } from "../src/types.js";
import { testDb } from "./helpers.js";

// Friday 30 Oct 2026, 11:31 UTC = 12:31 in Rome (CET)
const friday = new Date("2026-10-30T11:31:00Z");

test("localTime converts to the user's time zone", () => {
  assert.deepEqual(localTime(friday, "Europe/Rome"), { date: "2026-10-30", minutes: 12 * 60 + 31, weekday: 5 });
});

test("dueReminderKeys honours times, grace window, weekends and opt-out", () => {
  const user = { preferences: defaultPreferences("Europe/Rome") };
  assert.deepEqual(dueReminderKeys(user, friday), [{ key: "2026-10-30 12:30", date: "2026-10-30" }]);
  assert.deepEqual(dueReminderKeys(user, new Date("2026-10-30T11:45:00Z")), []);
  const saturday = new Date("2026-10-31T11:31:00Z");
  assert.deepEqual(dueReminderKeys(user, saturday), []);
  assert.equal(dueReminderKeys({ preferences: { ...user.preferences, weekdaysOnly: false } }, saturday).length, 1);
  assert.equal(dueReminderKeys({ preferences: { ...user.preferences, emailReminders: false } }, friday).length, 1);
  assert.deepEqual(
    dueReminderKeys({ preferences: { ...user.preferences, emailReminders: false, pushReminders: false } }, friday),
    [],
  );
});

test("runReminderTick reminds (email + web push) only users without activities that day, once", async () => {
  const db = await testDb();
  try {
    const repo = new Repo(db);
    const empty = (await repo.ensureUser({ email: "empty@gb.it" }, true, "Europe/Rome"))!;
    const busy = (await repo.ensureUser({ email: "busy@gb.it" }, true, "Europe/Rome"))!;
    const noPush = (await repo.ensureUser({ email: "nopush@gb.it" }, true, "Europe/Rome"))!;
    await repo.savePreferences(noPush.id, { ...noPush.preferences, pushReminders: false, emailReminders: false });
    await repo.createActivity(busy.id, { workDate: "2026-10-30", minutes: 480, description: "x", billable: true, source: "manual" });
    const sent: string[] = [];
    const pushed: number[] = [];
    const mailer = { send: async (to: string) => void sent.push(to) };
    const push = { publicKey: "k", sendToUser: async (id: number) => (pushed.push(id), 1) };

    await runReminderTick(repo, mailer, push, friday);
    await runReminderTick(repo, mailer, push, new Date("2026-10-30T11:33:00Z"));
    assert.deepEqual(sent, [empty.email]);
    assert.deepEqual(pushed, [empty.id]);
    assert.equal(await repo.reminderAlreadySent(busy.id, "2026-10-30 12:30"), true);
  } finally {
    await db.destroy();
  }
});
