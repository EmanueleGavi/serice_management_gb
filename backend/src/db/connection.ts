import knex, { type Knex } from "knex";
import type { Config } from "../config.js";
import { migrationSource } from "./migrations.js";

export function createDb(cfg: Config): Knex {
  if (cfg.DB_CLIENT === "mysql") {
    return knex({
      client: "mysql2",
      connection: {
        host: cfg.DB_HOST,
        port: cfg.DB_PORT ?? 3306,
        user: cfg.DB_USER,
        password: cfg.DB_PASSWORD,
        database: cfg.DB_NAME,
        // Return DATE columns as 'yyyy-MM-dd' strings: no time-zone shifts.
        typeCast: (field: { type: string; string(): string | null }, next: () => unknown) =>
          field.type === "DATE" ? field.string() : next(),
        charset: "utf8mb4",
        // DATETIME values are written and read as UTC.
        timezone: "Z",
      },
      pool: {
        min: 0,
        max: cfg.DB_POOL_MAX,
        afterCreate: (conn: { query: (sql: string, cb: (err: Error | null) => void) => void }, done: (err: Error | null, conn: unknown) => void) =>
          conn.query("SET time_zone = '+00:00'", (err) => done(err, conn)),
      },
    });
  }
  return knex({
    client: "mssql",
    connection: {
      server: cfg.DB_HOST,
      port: cfg.DB_PORT ?? 1433,
      user: cfg.DB_USER,
      password: cfg.DB_PASSWORD,
      database: cfg.DB_NAME,
      options: {
        encrypt: cfg.DB_ENCRYPT,
        trustServerCertificate: cfg.DB_TRUST_SERVER_CERTIFICATE,
        useUTC: true,
      },
    },
    pool: { min: 0, max: cfg.DB_POOL_MAX },
  });
}

export async function migrate(db: Knex): Promise<void> {
  await db.migrate.latest({ migrationSource, tableName: "schema_migrations" });
}
