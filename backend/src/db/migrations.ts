import type { Knex } from "knex";

/**
 * Schema migrations. Written with the Knex schema builder so the same code creates the
 * tables on SQL Server, MySQL/MariaDB and SQLite (used by the tests).
 *
 * Note for SQL Server: foreign keys use NO ACTION (except trip_participants -> trips)
 * to avoid "multiple cascade paths" errors.
 */
interface Migration {
  name: string;
  up(knex: Knex): Promise<void>;
  down(knex: Knex): Promise<void>;
}

const DEFAULT_ACTIVITY_TYPES = [
  "Intervento tecnico",
  "Installazione",
  "Manutenzione",
  "Assistenza remota",
  "Collaudo",
  "Formazione",
  "Riunione",
  "Attività interna",
];

const migrations: Migration[] = [
  {
    name: "001_initial_schema",
    async up(knex) {
      await knex.schema.createTable("users", (t) => {
        t.increments("id").primary();
        t.string("email", 320).notNullable().unique();
        t.string("display_name", 200);
        t.string("entra_oid", 64);
        t.boolean("is_active").notNullable().defaultTo(true);
        t.datetime("created_at").notNullable().defaultTo(knex.fn.now());
        t.datetime("last_login_at");
      });

      await knex.schema.createTable("user_preferences", (t) => {
        t.integer("user_id").unsigned().primary().references("id").inTable("users");
        t.string("reminder_times", 100).notNullable().defaultTo("12:30,17:30");
        t.boolean("weekdays_only").notNullable().defaultTo(true);
        t.boolean("email_reminders").notNullable().defaultTo(true);
        t.boolean("email_confirmations").notNullable().defaultTo(true);
        t.string("time_zone", 64).notNullable().defaultTo("Europe/Rome");
      });

      await knex.schema.createTable("customers", (t) => {
        t.increments("id").primary();
        t.string("name", 200).notNullable();
        t.string("code", 50);
        t.boolean("is_active").notNullable().defaultTo(true);
      });

      await knex.schema.createTable("projects", (t) => {
        t.increments("id").primary();
        t.integer("customer_id").unsigned().references("id").inTable("customers");
        t.string("name", 200).notNullable();
        t.string("code", 50);
        t.boolean("is_active").notNullable().defaultTo(true);
      });

      await knex.schema.createTable("activity_types", (t) => {
        t.increments("id").primary();
        t.string("name", 100).notNullable().unique();
        t.integer("sort_order").notNullable().defaultTo(0);
        t.boolean("is_active").notNullable().defaultTo(true);
      });

      await knex.schema.createTable("trips", (t) => {
        t.increments("id").primary();
        t.integer("organizer_id").unsigned().notNullable().references("id").inTable("users");
        t.date("trip_date").notNullable();
        t.string("destination", 300).notNullable();
        t.integer("customer_id").unsigned().references("id").inTable("customers");
        t.integer("project_id").unsigned().references("id").inTable("projects");
        t.string("start_time", 5);
        t.string("end_time", 5);
        t.text("description");
        t.string("status", 30).notNullable().defaultTo("pending");
        t.datetime("created_at").notNullable().defaultTo(knex.fn.now());
        t.datetime("updated_at").notNullable().defaultTo(knex.fn.now());
      });

      await knex.schema.createTable("activities", (t) => {
        t.increments("id").primary();
        t.integer("user_id").unsigned().notNullable().references("id").inTable("users");
        t.date("work_date").notNullable();
        t.string("start_time", 5);
        t.string("end_time", 5);
        t.integer("minutes").notNullable();
        t.integer("customer_id").unsigned().references("id").inTable("customers");
        t.integer("project_id").unsigned().references("id").inTable("projects");
        t.integer("activity_type_id").unsigned().references("id").inTable("activity_types");
        t.string("location", 300);
        t.text("description").notNullable();
        t.text("materials");
        t.boolean("billable").notNullable().defaultTo(true);
        t.string("source", 30).notNullable().defaultTo("manual");
        t.integer("trip_id").unsigned().references("id").inTable("trips");
        t.datetime("created_at").notNullable().defaultTo(knex.fn.now());
        t.datetime("updated_at").notNullable().defaultTo(knex.fn.now());
        t.index(["user_id", "work_date"], "ix_activities_user_date");
      });

      await knex.schema.createTable("trip_participants", (t) => {
        t.increments("id").primary();
        t.integer("trip_id").unsigned().notNullable().references("id").inTable("trips").onDelete("CASCADE");
        t.integer("user_id").unsigned().notNullable().references("id").inTable("users");
        t.string("role", 20).notNullable().defaultTo("participant");
        t.string("status", 20).notNullable().defaultTo("pending");
        t.datetime("responded_at");
        t.string("note", 500);
        /** Activity created for the participant when confirming. */
        t.integer("activity_id").unsigned();
        t.unique(["trip_id", "user_id"], { indexName: "ux_trip_participants" });
        t.index(["user_id", "status"], "ix_trip_participants_user");
      });

      await knex.schema.createTable("leave_requests", (t) => {
        t.increments("id").primary();
        t.integer("user_id").unsigned().notNullable().references("id").inTable("users");
        t.string("leave_type", 50).notNullable();
        t.date("start_date").notNullable();
        t.date("end_date").notNullable();
        t.string("hours", 5);
        t.decimal("days", 5, 2);
        t.string("status", 20).notNullable().defaultTo("pending");
        t.string("reason", 500);
        t.datetime("created_at").notNullable().defaultTo(knex.fn.now());
        t.index(["user_id", "start_date"], "ix_leave_user_date");
      });

      await knex.schema.createTable("reminder_log", (t) => {
        t.increments("id").primary();
        t.integer("user_id").unsigned().notNullable().references("id").inTable("users");
        t.string("reminder_key", 30).notNullable();
        t.datetime("sent_at").notNullable().defaultTo(knex.fn.now());
        t.unique(["user_id", "reminder_key"], { indexName: "ux_reminder_log" });
      });

      await knex("activity_types").insert(DEFAULT_ACTIVITY_TYPES.map((name, i) => ({ name, sort_order: i })));
    },
    async down(knex) {
      for (const table of [
        "reminder_log",
        "leave_requests",
        "trip_participants",
        "activities",
        "trips",
        "activity_types",
        "projects",
        "customers",
        "user_preferences",
        "users",
      ]) {
        await knex.schema.dropTableIfExists(table);
      }
    },
  },
  {
    name: "002_web_push",
    async up(knex) {
      // Web Push subscriptions of the PWA (iOS 16.4+, desktop browsers).
      await knex.schema.createTable("push_subscriptions", (t) => {
        t.increments("id").primary();
        t.integer("user_id").unsigned().notNullable().references("id").inTable("users");
        t.text("endpoint").notNullable();
        /** sha256 of the endpoint: endpoints are long URLs, too long for a unique index on SQL Server. */
        t.string("endpoint_hash", 64).notNullable().unique();
        t.string("p256dh", 200).notNullable();
        t.string("auth", 100).notNullable();
        t.string("user_agent", 300);
        t.datetime("created_at").notNullable().defaultTo(knex.fn.now());
        t.index(["user_id"], "ix_push_subscriptions_user");
      });
      await knex.schema.alterTable("user_preferences", (t) => {
        t.boolean("push_reminders").notNullable().defaultTo(true);
      });
    },
    async down(knex) {
      await knex.schema.alterTable("user_preferences", (t) => t.dropColumn("push_reminders"));
      await knex.schema.dropTableIfExists("push_subscriptions");
    },
  },
  {
    name: "003_backoffice",
    async up(knex) {
      // Back office: admins approve leave requests and manage the catalog and users.
      await knex.schema.alterTable("users", (t) => {
        t.string("role", 20).notNullable().defaultTo("employee");
      });
      await knex.schema.alterTable("leave_requests", (t) => {
        t.integer("decided_by").unsigned().references("id").inTable("users");
        t.datetime("decided_at");
        t.string("decision_note", 500);
      });
    },
    async down(knex) {
      await knex.schema.alterTable("leave_requests", (t) => t.dropColumn("decision_note"));
      await knex.schema.alterTable("leave_requests", (t) => t.dropColumn("decided_at"));
      await knex.schema.alterTable("leave_requests", (t) => t.dropColumn("decided_by"));
      await knex.schema.alterTable("users", (t) => t.dropColumn("role"));
    },
  },
];

export const migrationSource: Knex.MigrationSource<Migration> = {
  getMigrations: async () => migrations,
  getMigrationName: (m) => m.name,
  getMigration: async (m) => m,
};
