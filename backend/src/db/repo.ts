import { createHash } from "node:crypto";
import type { Knex } from "knex";
import {
  defaultPreferences,
  formatMinutes,
  type Activity,
  type ActivityType,
  type AdminLeaveRecord,
  type AdminUser,
  type Colleague,
  type Customer,
  type LeaveRecord,
  type ParticipantStatus,
  type Preferences,
  type Project,
  type Trip,
  type TripParticipant,
  type TripStatus,
  type UserRole,
  type UserRow,
} from "../types.js";

type Row = Record<string, any>;

/** DATE columns come back as Date (SQL Server), string (MySQL with dateStrings, SQLite). */
export function isoDate(v: unknown): string {
  if (v instanceof Date) return v.toISOString().slice(0, 10);
  return String(v ?? "").slice(0, 10);
}

export function isoTimestamp(v: unknown): string {
  if (v instanceof Date) return v.toISOString();
  if (v === null || v === undefined) return "";
  const s = String(v);
  // SQLite CURRENT_TIMESTAMP: "yyyy-MM-dd HH:mm:ss" in UTC
  return /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}$/.test(s) ? `${s.replace(" ", "T")}Z` : s;
}

const bool = (v: unknown) => v === true || v === 1 || v === "1";

/** Id of an inserted row across drivers: [5] (MySQL), [{ id: 5 }] (SQL Server, SQLite). */
function insertedId(result: unknown[]): number {
  const first = result[0] as unknown;
  return Number(typeof first === "object" && first !== null ? (first as Row).id : first);
}

export interface NewActivity {
  workDate: string;
  startTime?: string | null;
  endTime?: string | null;
  minutes: number;
  customerId?: number | null;
  projectId?: number | null;
  activityTypeId?: number | null;
  location?: string | null;
  description: string;
  materials?: string | null;
  billable: boolean;
  source: string;
  tripId?: number | null;
}

export interface NewTrip {
  tripDate: string;
  destination: string;
  customerId?: number | null;
  projectId?: number | null;
  startTime?: string | null;
  endTime?: string | null;
  description?: string | null;
}

export interface NewLeave {
  leaveType: string;
  from: string;
  to: string;
  hours?: string | null;
  days?: number | null;
  reason?: string | null;
}

export class Repo {
  constructor(readonly db: Knex) {}

  // ------------------------------------------------------------------ users

  private toUser(r: Row): UserRow {
    const defaults = defaultPreferences("Europe/Rome");
    return {
      id: Number(r.id),
      email: r.email,
      displayName: r.display_name ?? null,
      role: r.role === "admin" ? "admin" : "employee",
      preferences:
        r.reminder_times === undefined || r.reminder_times === null
          ? defaults
          : {
              reminderTimes: String(r.reminder_times).split(",").map((s) => s.trim()).filter(Boolean),
              weekdaysOnly: bool(r.weekdays_only),
              emailReminders: bool(r.email_reminders),
              emailConfirmations: bool(r.email_confirmations),
              pushReminders: r.push_reminders === undefined || r.push_reminders === null ? true : bool(r.push_reminders),
              timeZone: r.time_zone ?? defaults.timeZone,
            },
    };
  }

  private usersQuery(db: Knex | Knex.Transaction = this.db) {
    return db("users as u")
      .leftJoin("user_preferences as p", "p.user_id", "u.id")
      .select(
        "u.id",
        "u.email",
        "u.display_name",
        "u.role",
        "p.reminder_times",
        "p.weekdays_only",
        "p.email_reminders",
        "p.email_confirmations",
        "p.push_reminders",
        "p.time_zone",
      )
      .where("u.is_active", true);
  }

  async findUserByEmail(email: string): Promise<UserRow | null> {
    const r = await this.usersQuery().where("u.email", email.toLowerCase()).first();
    return r ? this.toUser(r) : null;
  }

  async getUser(id: number): Promise<UserRow | null> {
    const r = await this.usersQuery().where("u.id", id).first();
    return r ? this.toUser(r) : null;
  }

  /**
   * Called on every authenticated request: finds the user by the Microsoft email and
   * creates it (with default preferences) on first login when auto-provisioning is on.
   */
  async ensureUser(
    login: { email: string; name?: string; oid?: string },
    autoProvision: boolean,
    defaultTimeZone: string,
    adminEmails: string[] = [],
  ): Promise<UserRow | null> {
    const email = login.email.toLowerCase();
    // ADMIN_EMAILS bootstraps the first admin: listed users are created even when
    // auto-provisioning is off, and promoted to admin at every login.
    const isBootstrapAdmin = adminEmails.includes(email);
    const existing = await this.db("users").where({ email }).first();
    if (existing) {
      if (!bool(existing.is_active)) return null;
      await this.db("users")
        .where({ id: existing.id })
        .update({
          last_login_at: this.db.fn.now(),
          display_name: existing.display_name ?? login.name ?? null,
          entra_oid: existing.entra_oid ?? login.oid ?? null,
          ...(isBootstrapAdmin && existing.role !== "admin" ? { role: "admin" } : {}),
        });
    } else {
      if (!autoProvision && !isBootstrapAdmin) return null;
      const prefs = defaultPreferences(defaultTimeZone);
      await this.db.transaction(async (trx) => {
        const id = insertedId(
          await trx("users")
            .insert({
              email,
              display_name: login.name ?? null,
              entra_oid: login.oid ?? null,
              role: isBootstrapAdmin ? "admin" : "employee",
              last_login_at: trx.fn.now(),
            })
            .returning("id"),
        );
        await trx("user_preferences").insert(this.prefsRow(id, prefs));
      });
    }
    return this.findUserByEmail(email);
  }

  private prefsRow(userId: number, p: Preferences) {
    return {
      user_id: userId,
      reminder_times: p.reminderTimes.join(","),
      weekdays_only: p.weekdaysOnly,
      email_reminders: p.emailReminders,
      email_confirmations: p.emailConfirmations,
      push_reminders: p.pushReminders,
      time_zone: p.timeZone,
    };
  }

  async savePreferences(userId: number, prefs: Preferences): Promise<void> {
    const row = this.prefsRow(userId, prefs);
    const updated = await this.db("user_preferences").where({ user_id: userId }).update(row);
    if (!updated) await this.db("user_preferences").insert(row);
  }

  async allUsers(): Promise<UserRow[]> {
    return (await this.usersQuery()).map((r) => this.toUser(r));
  }

  async listColleagues(excludeUserId: number, search?: string): Promise<Colleague[]> {
    const q = this.db("users").select("id", "email", "display_name").where("is_active", true).whereNot("id", excludeUserId);
    if (search?.trim()) {
      const like = `%${search.trim().toLowerCase()}%`;
      q.andWhere((w) => w.whereRaw("LOWER(display_name) LIKE ?", [like]).orWhereRaw("LOWER(email) LIKE ?", [like]));
    }
    const rows = await q.orderBy("display_name").limit(500);
    return rows.map((r: Row) => ({ id: Number(r.id), name: r.display_name ?? r.email, email: r.email }));
  }

  async existingUserIds(ids: number[]): Promise<number[]> {
    if (!ids.length) return [];
    const rows = await this.db("users").select("id").whereIn("id", ids).where("is_active", true);
    return rows.map((r: Row) => Number(r.id));
  }

  // ------------------------------------------------------------------ catalog

  async catalog(): Promise<{ customers: Customer[]; projects: Project[]; activityTypes: ActivityType[] }> {
    const [customers, projects, types] = await Promise.all([
      this.db("customers").select("id", "name", "code").where("is_active", true).orderBy("name"),
      this.db("projects as p")
        .leftJoin("customers as c", "c.id", "p.customer_id")
        .select("p.id", "p.name", "p.code", "p.customer_id", "c.name as customer_name")
        .where("p.is_active", true)
        .orderBy("p.name"),
      this.db("activity_types").select("id", "name").where("is_active", true).orderBy("sort_order").orderBy("name"),
    ]);
    return {
      customers: customers.map((r: Row) => ({ id: Number(r.id), name: r.name, code: r.code ?? null })),
      projects: projects.map((r: Row) => ({
        id: Number(r.id),
        name: r.name,
        code: r.code ?? null,
        customerId: r.customer_id === null ? null : Number(r.customer_id),
        customerName: r.customer_name ?? null,
      })),
      activityTypes: types.map((r: Row) => ({ id: Number(r.id), name: r.name })),
    };
  }

  // ------------------------------------------------------------------ activities

  async createActivity(userId: number, a: NewActivity, trx: Knex | Knex.Transaction = this.db): Promise<number> {
    return insertedId(
      await trx("activities")
        .insert({
          user_id: userId,
          work_date: a.workDate,
          start_time: a.startTime ?? null,
          end_time: a.endTime ?? null,
          minutes: a.minutes,
          customer_id: a.customerId ?? null,
          project_id: a.projectId ?? null,
          activity_type_id: a.activityTypeId ?? null,
          location: a.location ?? null,
          description: a.description,
          materials: a.materials ?? null,
          billable: a.billable,
          source: a.source,
          trip_id: a.tripId ?? null,
        })
        .returning("id"),
    );
  }

  private activitiesQuery() {
    return this.db("activities as a")
      .leftJoin("customers as c", "c.id", "a.customer_id")
      .leftJoin("projects as p", "p.id", "a.project_id")
      .leftJoin("activity_types as t", "t.id", "a.activity_type_id")
      .leftJoin("trips as tr", "tr.id", "a.trip_id")
      .select(
        "a.*",
        "c.name as customer_name",
        "p.name as project_name",
        "t.name as activity_type_name",
        "tr.status as trip_status",
      );
  }

  private toActivity(r: Row): Activity {
    return {
      id: Number(r.id),
      userId: Number(r.user_id),
      workDate: isoDate(r.work_date),
      startTime: r.start_time ?? null,
      endTime: r.end_time ?? null,
      minutes: Number(r.minutes),
      hours: formatMinutes(Number(r.minutes)),
      customerId: r.customer_id === null ? null : Number(r.customer_id),
      customerName: r.customer_name ?? null,
      projectId: r.project_id === null ? null : Number(r.project_id),
      projectName: r.project_name ?? null,
      activityTypeId: r.activity_type_id === null ? null : Number(r.activity_type_id),
      activityTypeName: r.activity_type_name ?? null,
      location: r.location ?? null,
      description: r.description,
      materials: r.materials ?? null,
      billable: bool(r.billable),
      source: r.source,
      tripId: r.trip_id === null ? null : Number(r.trip_id),
      tripStatus: (r.trip_status ?? null) as TripStatus | null,
      createdAt: isoTimestamp(r.created_at),
    };
  }

  async getActivity(id: number): Promise<Activity | null> {
    const r = await this.activitiesQuery().where("a.id", id).first();
    return r ? this.toActivity(r) : null;
  }

  async listActivities(userId: number, from: string, to: string): Promise<Activity[]> {
    const rows = await this.activitiesQuery()
      .where("a.user_id", userId)
      .whereBetween("a.work_date", [from, to])
      .orderBy("a.work_date", "desc")
      .orderBy("a.start_time", "desc")
      .orderBy("a.id", "desc");
    return rows.map((r: Row) => this.toActivity(r));
  }

  async countActivities(userId: number, date: string): Promise<number> {
    const r = await this.db("activities").where({ user_id: userId, work_date: date }).count({ n: "*" }).first();
    return Number(r?.n ?? 0);
  }


  /** Updates one of the user's own activities. Returns false when it is not theirs. */
  async updateActivity(
    id: number,
    userId: number,
    a: NewActivity,
    trx: Knex | Knex.Transaction = this.db,
  ): Promise<boolean> {
    const updated = await trx("activities")
      .where({ id, user_id: userId })
      .update({
        work_date: a.workDate,
        start_time: a.startTime ?? null,
        end_time: a.endTime ?? null,
        minutes: a.minutes,
        customer_id: a.customerId ?? null,
        project_id: a.projectId ?? null,
        activity_type_id: a.activityTypeId ?? null,
        location: a.location ?? null,
        description: a.description,
        materials: a.materials ?? null,
        billable: a.billable,
        trip_id: a.tripId ?? null,
        updated_at: trx.fn.now(),
      });
    return updated > 0;
  }

  /** Deletes one of the user's own activities. Returns false when it is not theirs. */
  async deleteActivity(id: number, userId: number, trx: Knex | Knex.Transaction = this.db): Promise<boolean> {
    return (await trx("activities").where({ id, user_id: userId }).delete()) > 0;
  }

  /** Keeps the trip in sync when the organizer edits the activity saved with it. */
  async updateTripFromActivity(
    tripId: number,
    trip: NewTrip,
    trx: Knex | Knex.Transaction = this.db,
  ): Promise<void> {
    await trx("trips")
      .where({ id: tripId })
      .update({
        trip_date: trip.tripDate,
        destination: trip.destination,
        customer_id: trip.customerId ?? null,
        project_id: trip.projectId ?? null,
        start_time: trip.startTime ?? null,
        end_time: trip.endTime ?? null,
        description: trip.description ?? null,
        updated_at: trx.fn.now(),
      });
  }

  /**
   * Cancels a trip: the organizer's own activity stays as a normal report,
   * while the copies created for participants who had confirmed are removed.
   */
  async cancelTrip(tripId: number, trx: Knex | Knex.Transaction = this.db): Promise<void> {
    await trx("activities").where({ trip_id: tripId, source: "trip_confirmation" }).delete();
    await trx("trip_participants").where({ trip_id: tripId }).update({ activity_id: null });
    await trx("trips").where({ id: tripId }).update({ status: "cancelled", updated_at: trx.fn.now() });
  }

  /** Keeps participants' confirmed copies in sync when the organizer edits the report. */
  async syncTripCopies(tripId: number, a: NewActivity, trx: Knex | Knex.Transaction = this.db): Promise<void> {
    await trx("activities")
      .where({ trip_id: tripId, source: "trip_confirmation" })
      .update({
        work_date: a.workDate,
        start_time: a.startTime ?? null,
        end_time: a.endTime ?? null,
        minutes: a.minutes,
        customer_id: a.customerId ?? null,
        project_id: a.projectId ?? null,
        activity_type_id: a.activityTypeId ?? null,
        location: a.location ?? null,
        description: a.description,
        billable: a.billable,
        updated_at: trx.fn.now(),
      });
  }

  /** Unlinks a participant's copied activity before they delete it themselves. */
  async unlinkParticipantActivity(activityId: number, trx: Knex | Knex.Transaction = this.db): Promise<void> {
    await trx("trip_participants").where({ activity_id: activityId }).update({ activity_id: null });
  }

  // ------------------------------------------------------------------ trips

  async createTrip(
    organizerId: number,
    trip: NewTrip,
    participantIds: number[],
    trx: Knex | Knex.Transaction = this.db,
  ): Promise<number> {
    const tripId = insertedId(
      await trx("trips")
        .insert({
          organizer_id: organizerId,
          trip_date: trip.tripDate,
          destination: trip.destination,
          customer_id: trip.customerId ?? null,
          project_id: trip.projectId ?? null,
          start_time: trip.startTime ?? null,
          end_time: trip.endTime ?? null,
          description: trip.description ?? null,
          status: participantIds.length ? "pending" : "confirmed",
        })
        .returning("id"),
    );
    await trx("trip_participants").insert([
      { trip_id: tripId, user_id: organizerId, role: "organizer", status: "confirmed", responded_at: trx.fn.now() },
      ...participantIds.map((userId) => ({ trip_id: tripId, user_id: userId, role: "participant", status: "pending" })),
    ]);
    return tripId;
  }

  async getTrip(tripId: number, viewerId: number): Promise<Trip | null> {
    const trips = await this.loadTrips(this.db("trips as tr").where("tr.id", tripId), viewerId);
    return trips[0] ?? null;
  }

  /** Trips where the user is organizer or participant, optionally only those awaiting their answer. */
  async listTrips(userId: number, opts: { pendingForMe?: boolean; from?: string; to?: string } = {}): Promise<Trip[]> {
    const q = this.db("trips as tr").whereIn(
      "tr.id",
      this.db("trip_participants")
        .select("trip_id")
        .where("user_id", userId)
        .modify((w) => {
          if (opts.pendingForMe) w.where("status", "pending");
        }),
    );
    if (opts.from) q.where("tr.trip_date", ">=", opts.from);
    if (opts.to) q.where("tr.trip_date", "<=", opts.to);
    return this.loadTrips(q.orderBy("tr.trip_date", "desc").orderBy("tr.id", "desc").limit(200), userId);
  }

  private async loadTrips(base: Knex.QueryBuilder, viewerId: number): Promise<Trip[]> {
    const rows: Row[] = await base
      .clone()
      .leftJoin("customers as c", "c.id", "tr.customer_id")
      .leftJoin("projects as p", "p.id", "tr.project_id")
      .join("users as o", "o.id", "tr.organizer_id")
      .select("tr.*", "c.name as customer_name", "p.name as project_name", "o.email as o_email", "o.display_name as o_name");
    if (!rows.length) return [];
    const parts: Row[] = await this.db("trip_participants as tp")
      .join("users as u", "u.id", "tp.user_id")
      .select("tp.*", "u.email", "u.display_name")
      .whereIn(
        "tp.trip_id",
        rows.map((r) => r.id),
      )
      .orderBy("tp.role", "desc")
      .orderBy("u.display_name");
    return rows.flatMap((r) => {
      const participants: TripParticipant[] = parts
        .filter((p) => Number(p.trip_id) === Number(r.id))
        .map((p) => ({
          userId: Number(p.user_id),
          name: p.display_name ?? p.email,
          email: p.email,
          role: p.role,
          status: p.status,
          respondedAt: p.responded_at ? isoTimestamp(p.responded_at) : null,
          note: p.note ?? null,
        }));
      const me = participants.find((p) => p.userId === viewerId);
      if (!me) return [];
      return [
        {
          id: Number(r.id),
          tripDate: isoDate(r.trip_date),
          destination: r.destination,
          customerName: r.customer_name ?? null,
          projectName: r.project_name ?? null,
          startTime: r.start_time ?? null,
          endTime: r.end_time ?? null,
          description: r.description ?? null,
          status: r.status,
          organizer: { id: Number(r.organizer_id), name: r.o_name ?? r.o_email, email: r.o_email },
          participants,
          myStatus: me.status,
          myRole: me.role,
        },
      ];
    });
  }

  async setParticipantStatus(
    tripId: number,
    userId: number,
    status: ParticipantStatus,
    note: string | null,
    activityId: number | null,
    trx: Knex | Knex.Transaction = this.db,
  ): Promise<void> {
    await trx("trip_participants")
      .where({ trip_id: tripId, user_id: userId })
      .update({ status, note, responded_at: trx.fn.now(), activity_id: activityId });
  }

  /** pending while someone has not answered; confirmed when everyone confirmed; otherwise partially confirmed. */
  async refreshTripStatus(tripId: number, trx: Knex | Knex.Transaction = this.db): Promise<TripStatus> {
    const parts: Row[] = await trx("trip_participants").select("status").where({ trip_id: tripId });
    const statuses = parts.map((p) => p.status as ParticipantStatus);
    const status: TripStatus = statuses.includes("pending")
      ? "pending"
      : statuses.every((s) => s === "confirmed")
        ? "confirmed"
        : "partially_confirmed";
    await trx("trips").where({ id: tripId }).update({ status, updated_at: trx.fn.now() });
    return status;
  }

  /** The activity the organizer saved together with the trip (copied for participants who confirm). */
  async findTripActivity(tripId: number, userId: number): Promise<Activity | null> {
    const r = await this.activitiesQuery().where({ "a.trip_id": tripId, "a.user_id": userId }).first();
    return r ? this.toActivity(r) : null;
  }

  async exists(table: "customers" | "projects" | "activity_types", id: number): Promise<boolean> {
    return Boolean(await this.db(table).where({ id, is_active: true }).first());
  }

  // ------------------------------------------------------------------ leave

  async createLeave(userId: number, l: NewLeave): Promise<number> {
    return insertedId(
      await this.db("leave_requests")
        .insert({
          user_id: userId,
          leave_type: l.leaveType,
          start_date: l.from,
          end_date: l.to,
          hours: l.hours ?? null,
          days: l.days ?? null,
          reason: l.reason ?? null,
        })
        .returning("id"),
    );
  }

  async listLeaves(userId: number, from: string, to: string): Promise<LeaveRecord[]> {
    const rows: Row[] = await this.db("leave_requests")
      .where("user_id", userId)
      .where("end_date", ">=", from)
      .where("start_date", "<=", to)
      .orderBy("start_date", "desc");
    return rows.map((r) => ({
      id: Number(r.id),
      leaveType: r.leave_type,
      from: isoDate(r.start_date),
      to: isoDate(r.end_date),
      hours: r.hours ?? null,
      days: r.days === null || r.days === undefined ? null : Number(r.days),
      status: r.status,
      reason: r.reason ?? null,
      createdAt: isoTimestamp(r.created_at),
      decidedAt: r.decided_at ? isoTimestamp(r.decided_at) : null,
      decisionNote: r.decision_note ?? null,
    }));
  }


  // ------------------------------------------------------------------ back office (admin)

  /** Every leave request (optionally one status), newest first, with the employee. */
  async listAdminLeaves(status?: string): Promise<AdminLeaveRecord[]> {
    const q = this.db("leave_requests as l")
      .join("users as u", "u.id", "l.user_id")
      .select("l.*", "u.email as user_email", "u.display_name as user_name")
      .orderBy("l.start_date", "desc")
      .orderBy("l.id", "desc")
      .limit(500);
    if (status && status !== "all") q.where("l.status", status);
    const rows: Row[] = await q;
    return rows.map((r) => ({
      id: Number(r.id),
      leaveType: r.leave_type,
      from: isoDate(r.start_date),
      to: isoDate(r.end_date),
      hours: r.hours ?? null,
      days: r.days === null || r.days === undefined ? null : Number(r.days),
      status: r.status,
      reason: r.reason ?? null,
      createdAt: isoTimestamp(r.created_at),
      decidedAt: r.decided_at ? isoTimestamp(r.decided_at) : null,
      decisionNote: r.decision_note ?? null,
      userId: Number(r.user_id),
      userName: r.user_name ?? r.user_email,
      userEmail: r.user_email,
    }));
  }

  async getLeave(id: number): Promise<AdminLeaveRecord | null> {
    const r: Row | undefined = await this.db("leave_requests as l")
      .join("users as u", "u.id", "l.user_id")
      .select("l.*", "u.email as user_email", "u.display_name as user_name")
      .where("l.id", id)
      .first();
    if (!r) return null;
    return {
      id: Number(r.id),
      leaveType: r.leave_type,
      from: isoDate(r.start_date),
      to: isoDate(r.end_date),
      hours: r.hours ?? null,
      days: r.days === null || r.days === undefined ? null : Number(r.days),
      status: r.status,
      reason: r.reason ?? null,
      createdAt: isoTimestamp(r.created_at),
      decidedAt: r.decided_at ? isoTimestamp(r.decided_at) : null,
      decisionNote: r.decision_note ?? null,
      userId: Number(r.user_id),
      userName: r.user_name ?? r.user_email,
      userEmail: r.user_email,
    };
  }

  /** Approves or rejects a pending request. Returns false when it was already decided. */
  async decideLeave(id: number, adminId: number, status: "approved" | "rejected", note: string | null): Promise<boolean> {
    const updated = await this.db("leave_requests")
      .where({ id, status: "pending" })
      .update({ status, decided_by: adminId, decided_at: this.db.fn.now(), decision_note: note });
    return updated > 0;
  }

  /** Full catalog for the back office, inactive rows included. */
  async catalogAdmin(): Promise<{ customers: Customer[]; projects: Project[]; activityTypes: ActivityType[] }> {
    const [customers, projects, types] = await Promise.all([
      this.db("customers").select("id", "name", "code", "is_active").orderBy("name"),
      this.db("projects as p")
        .leftJoin("customers as c", "c.id", "p.customer_id")
        .select("p.id", "p.name", "p.code", "p.customer_id", "p.is_active", "c.name as customer_name")
        .orderBy("p.name"),
      this.db("activity_types").select("id", "name", "sort_order", "is_active").orderBy("sort_order").orderBy("name"),
    ]);
    return {
      customers: customers.map((r: Row) => ({ id: Number(r.id), name: r.name, code: r.code ?? null, isActive: bool(r.is_active) })),
      projects: projects.map((r: Row) => ({
        id: Number(r.id),
        name: r.name,
        code: r.code ?? null,
        customerId: r.customer_id === null ? null : Number(r.customer_id),
        customerName: r.customer_name ?? null,
        isActive: bool(r.is_active),
      })),
      activityTypes: types.map((r: Row) => ({
        id: Number(r.id),
        name: r.name,
        sortOrder: Number(r.sort_order ?? 0),
        isActive: bool(r.is_active),
      })),
    };
  }

  async saveCustomer(input: { id?: number; name: string; code?: string | null; isActive: boolean }): Promise<number> {
    const row = { name: input.name, code: input.code ?? null, is_active: input.isActive };
    if (input.id) {
      await this.db("customers").where({ id: input.id }).update(row);
      return input.id;
    }
    return insertedId(await this.db("customers").insert(row).returning("id"));
  }

  async saveProject(input: {
    id?: number;
    name: string;
    code?: string | null;
    customerId?: number | null;
    isActive: boolean;
  }): Promise<number> {
    const row = { name: input.name, code: input.code ?? null, customer_id: input.customerId ?? null, is_active: input.isActive };
    if (input.id) {
      await this.db("projects").where({ id: input.id }).update(row);
      return input.id;
    }
    return insertedId(await this.db("projects").insert(row).returning("id"));
  }

  async saveActivityType(input: { id?: number; name: string; sortOrder: number; isActive: boolean }): Promise<number> {
    const row = { name: input.name, sort_order: input.sortOrder, is_active: input.isActive };
    if (input.id) {
      await this.db("activity_types").where({ id: input.id }).update(row);
      return input.id;
    }
    return insertedId(await this.db("activity_types").insert(row).returning("id"));
  }

  /** True when another activity type already uses this name (the column is unique). */
  async activityTypeNameTaken(name: string, excludeId?: number): Promise<boolean> {
    const q = this.db("activity_types").whereRaw("LOWER(name) = ?", [name.toLowerCase()]);
    if (excludeId) q.whereNot("id", excludeId);
    return Boolean(await q.first());
  }

  async rowExists(table: "customers" | "projects" | "activity_types" | "users", id: number): Promise<boolean> {
    return Boolean(await this.db(table).where({ id }).first());
  }

  async listAdminUsers(): Promise<AdminUser[]> {
    const rows: Row[] = await this.db("users")
      .select("id", "email", "display_name", "role", "is_active", "last_login_at")
      .orderBy("display_name")
      .orderBy("email");
    return rows.map((r) => ({
      id: Number(r.id),
      email: r.email,
      name: r.display_name ?? null,
      role: r.role === "admin" ? "admin" : "employee",
      isActive: bool(r.is_active),
      lastLoginAt: r.last_login_at ? isoTimestamp(r.last_login_at) : null,
    }));
  }

  async countActiveAdmins(): Promise<number> {
    const r = await this.db("users").where({ role: "admin", is_active: true }).count({ n: "*" }).first();
    return Number(r?.n ?? 0);
  }

  async updateAdminUser(id: number, input: { role: UserRole; isActive: boolean; name?: string | null }): Promise<boolean> {
    const updated = await this.db("users")
      .where({ id })
      .update({ role: input.role, is_active: input.isActive, display_name: input.name ?? null });
    return updated > 0;
  }

  // ------------------------------------------------------------------ web push

  async savePushSubscription(
    userId: number,
    sub: { endpoint: string; keys: { p256dh: string; auth: string } },
    userAgent?: string,
  ): Promise<void> {
    const endpoint_hash = createHash("sha256").update(sub.endpoint).digest("hex");
    const row = {
      user_id: userId,
      endpoint: sub.endpoint,
      endpoint_hash,
      p256dh: sub.keys.p256dh,
      auth: sub.keys.auth,
      user_agent: userAgent?.slice(0, 300) ?? null,
    };
    // The same browser may be re-subscribed by another user after a logout: the endpoint is the key.
    const updated = await this.db("push_subscriptions").where({ endpoint_hash }).update(row);
    if (!updated) await this.db("push_subscriptions").insert(row);
  }

  async deletePushSubscription(endpoint: string, userId?: number): Promise<void> {
    const q = this.db("push_subscriptions").where({ endpoint_hash: createHash("sha256").update(endpoint).digest("hex") });
    if (userId !== undefined) q.andWhere({ user_id: userId });
    await q.delete();
  }

  async pushSubscriptions(userId: number): Promise<{ endpoint: string; keys: { p256dh: string; auth: string } }[]> {
    const rows: Row[] = await this.db("push_subscriptions").where({ user_id: userId });
    return rows.map((r) => ({ endpoint: r.endpoint, keys: { p256dh: r.p256dh, auth: r.auth } }));
  }

  // ------------------------------------------------------------------ reminders

  async reminderAlreadySent(userId: number, key: string): Promise<boolean> {
    return Boolean(await this.db("reminder_log").where({ user_id: userId, reminder_key: key }).first());
  }

  async markReminderSent(userId: number, key: string): Promise<void> {
    try {
      await this.db("reminder_log").insert({ user_id: userId, reminder_key: key });
    } catch {
      // unique violation: another instance already recorded it
    }
  }
}
