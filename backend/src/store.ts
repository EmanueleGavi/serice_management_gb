import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import path from "node:path";
import { defaultPreferences, type Preferences } from "./types.js";

export interface Submission {
  at: string;
  workDate: string;
  jobId: string;
  hours: string;
  source: "manual" | "voice";
  zohoId: string;
}

export interface UserRecord {
  email: string;
  name?: string;
  zohoEmployeeId?: string;
  preferences: Preferences;
  /** Keys "yyyy-MM-dd HH:mm" of reminder emails already sent (last few days only). */
  remindersSent: string[];
  submissions: Submission[];
}

/**
 * Small JSON-file store for user preferences and an audit log of submissions.
 * Enough for a company-sized user base; swap for a database if needed.
 */
export class UserStore {
  private users = new Map<string, UserRecord>();
  private writing: Promise<void> = Promise.resolve();
  private readonly file: string;

  constructor(
    dataDir: string,
    private readonly defaultTimeZone: string,
  ) {
    this.file = path.join(dataDir, "users.json");
  }

  async load(): Promise<void> {
    try {
      const raw = JSON.parse(await readFile(this.file, "utf8")) as UserRecord[];
      this.users = new Map(raw.map((u) => [u.email, u]));
    } catch (e) {
      if ((e as NodeJS.ErrnoException).code !== "ENOENT") throw e;
    }
  }

  all(): UserRecord[] {
    return [...this.users.values()];
  }

  get(email: string): UserRecord | undefined {
    return this.users.get(email.toLowerCase());
  }

  async upsert(email: string, patch: (u: UserRecord) => void): Promise<UserRecord> {
    const key = email.toLowerCase();
    const user =
      this.users.get(key) ??
      ({ email: key, preferences: defaultPreferences(this.defaultTimeZone), remindersSent: [], submissions: [] } as UserRecord);
    patch(user);
    user.submissions = user.submissions.slice(-500);
    user.remindersSent = user.remindersSent.slice(-50);
    this.users.set(key, user);
    await this.persist();
    return user;
  }

  private persist(): Promise<void> {
    // Serialise writes and use write+rename so the file is never left half written.
    this.writing = this.writing.then(async () => {
      await mkdir(path.dirname(this.file), { recursive: true });
      const tmp = `${this.file}.tmp`;
      await writeFile(tmp, JSON.stringify(this.all(), null, 2));
      await rename(tmp, this.file);
    });
    return this.writing;
  }
}
