import { reminderEmail, type Mailer } from "./mail.js";
import type { UserRecord, UserStore } from "./store.js";
import type { ZohoPeople } from "./zoho.js";

export interface LocalTime {
  date: string; // yyyy-MM-dd
  minutes: number; // minutes since midnight
  weekday: number; // 1 = Monday ... 7 = Sunday
}

const WEEKDAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

export function localTime(now: Date, timeZone: string): LocalTime {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat("en-US", {
      timeZone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      weekday: "short",
      hourCycle: "h23",
    })
      .formatToParts(now)
      .map((p) => [p.type, p.value]),
  );
  return {
    date: `${parts.year}-${parts.month}-${parts.day}`,
    minutes: Number(parts.hour) * 60 + Number(parts.minute),
    weekday: WEEKDAYS.indexOf(parts.weekday) + 1,
  };
}

function parseHHmm(v: string): number | null {
  const m = /^(\d{1,2}):(\d{2})$/.exec(v.trim());
  if (!m) return null;
  const h = Number(m[1]);
  const min = Number(m[2]);
  return h < 24 && min < 60 ? h * 60 + min : null;
}

/** Window after the configured time in which a missed tick still sends the reminder. */
const GRACE_MINUTES = 10;

/** Reminder keys ("yyyy-MM-dd HH:mm") that are due now and not yet sent for this user. */
export function dueReminderKeys(user: UserRecord, now: Date): { key: string; date: string }[] {
  const p = user.preferences;
  if (!p.emailReminders) return [];
  let local: LocalTime;
  try {
    local = localTime(now, p.timeZone);
  } catch {
    return [];
  }
  if (p.weekdaysOnly && local.weekday >= 6) return [];
  const due: { key: string; date: string }[] = [];
  for (const t of p.reminderTimes) {
    const at = parseHHmm(t);
    if (at === null) continue;
    if (local.minutes >= at && local.minutes < at + GRACE_MINUTES) {
      const key = `${local.date} ${t}`;
      if (!user.remindersSent.includes(key)) due.push({ key, date: local.date });
    }
  }
  return due;
}

/**
 * One scheduler tick: for each due reminder, emails the employee only if no activity
 * has been logged on Zoho People today.
 */
export async function runReminderTick(store: UserStore, zoho: ZohoPeople, mailer: Mailer, now = new Date()) {
  for (const user of store.all()) {
    for (const { key, date } of dueReminderKeys(user, now)) {
      try {
        const logs = await zoho.getTimeLogs(user.email, date, date);
        if (logs.length === 0) {
          const mail = reminderEmail(user.name, date);
          await mailer.send(user.email, mail.subject, mail.html);
        }
        await store.upsert(user.email, (u) => u.remindersSent.push(key));
      } catch (e) {
        console.error(`Reminder for ${user.email} failed:`, (e as Error).message);
      }
    }
  }
}

export function startReminderScheduler(store: UserStore, zoho: ZohoPeople, mailer: Mailer): () => void {
  let running = false;
  const timer = setInterval(async () => {
    if (running) return;
    running = true;
    try {
      await runReminderTick(store, zoho, mailer);
    } finally {
      running = false;
    }
  }, 60_000);
  return () => clearInterval(timer);
}
