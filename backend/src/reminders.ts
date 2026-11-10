import type { Repo } from "./db/repo.js";
import { reminderEmail, type Mailer } from "./mail.js";
import type { PushSender } from "./push.js";
import type { UserRow } from "./types.js";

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

/** Reminder keys ("yyyy-MM-dd HH:mm") that are due now for this user. */
export function dueReminderKeys(user: Pick<UserRow, "preferences">, now: Date): { key: string; date: string }[] {
  const p = user.preferences;
  if (!p.emailReminders && !p.pushReminders) return [];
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
    if (local.minutes >= at && local.minutes < at + GRACE_MINUTES) due.push({ key: `${local.date} ${t}`, date: local.date });
  }
  return due;
}

/**
 * One scheduler tick: reminds (email and/or Web Push) the employees who have not logged
 * any activity today. The Android app has its own local notifications.
 */
export async function runReminderTick(repo: Repo, mailer: Mailer, push?: PushSender, now = new Date()) {
  for (const user of await repo.allUsers()) {
    for (const { key, date } of dueReminderKeys(user, now)) {
      try {
        if (await repo.reminderAlreadySent(user.id, key)) continue;
        if ((await repo.countActivities(user.id, date)) === 0) {
          if (user.preferences.emailReminders) {
            const mail = reminderEmail(user.displayName, date);
            await mailer.send(user.email, mail.subject, mail.html).catch((e: Error) =>
              console.error(`Reminder email to ${user.email} failed:`, e.message),
            );
          }
          if (user.preferences.pushReminders && push) {
            await push.sendToUser(user.id, {
              title: "Hai compilato i rapportini di oggi?",
              body: "Tocca per inserirli, anche a voce.",
              url: "/",
              tag: "daily-reminder",
            });
          }
        }
        await repo.markReminderSent(user.id, key);
      } catch (e) {
        console.error(`Reminder for ${user.email} failed:`, (e as Error).message);
      }
    }
  }
}

export function startReminderScheduler(repo: Repo, mailer: Mailer, push?: PushSender): () => void {
  let running = false;
  const timer = setInterval(async () => {
    if (running) return;
    running = true;
    try {
      await runReminderTick(repo, mailer, push);
    } catch (e) {
      console.error("Reminder tick failed:", (e as Error).message);
    } finally {
      running = false;
    }
  }, 60_000);
  return () => clearInterval(timer);
}
