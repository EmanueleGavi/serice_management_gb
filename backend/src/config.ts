import { z } from "zod";

const bool = z
  .union([z.boolean(), z.string()])
  .transform((v) => (typeof v === "boolean" ? v : ["1", "true", "yes", "si", "sì"].includes(v.toLowerCase())));

const schema = z.object({
  PORT: z.coerce.number().default(8080),

  // Microsoft Entra ID (SSO) ---------------------------------------------------
  AZURE_TENANT_ID: z.string().min(1),
  AZURE_API_CLIENT_ID: z.string().min(1),
  ALLOWED_EMAIL_DOMAINS: z.string().default(""),
  /**
   * Create the user on first Microsoft login; when false users must be pre-loaded in the
   * users table (or listed in ADMIN_EMAILS). Off by default: a new employee is enabled
   * deliberately, not by simply signing in. Turning it on requires ALLOWED_EMAIL_DOMAINS.
   */
  AUTO_PROVISION_USERS: bool.default(false),
  /** Comma separated emails promoted to admin at login (bootstraps the first admin). */
  ADMIN_EMAILS: z.string().default(""),
  /** Set true only behind a reverse proxy that sets X-Forwarded-* (enables HSTS detection). */
  TRUST_PROXY: bool.default(false),

  // Email via Microsoft Graph ---------------------------------------------------
  GRAPH_CLIENT_ID: z.string().default(""),
  GRAPH_CLIENT_SECRET: z.string().default(""),
  MAIL_SENDER: z.string().default(""),

  // Database ------------------------------------------------------------------
  DB_CLIENT: z.enum(["mssql", "mysql"]).default("mssql"),
  DB_HOST: z.string().default("localhost"),
  DB_PORT: z.coerce.number().optional(),
  DB_USER: z.string().default(""),
  DB_PASSWORD: z.string().default(""),
  DB_NAME: z.string().default("gb_attivita"),
  /** SQL Server: encrypt the connection (required by Azure SQL). */
  DB_ENCRYPT: bool.default(true),
  /** SQL Server: accept self-signed certificates (on-premise servers). */
  DB_TRUST_SERVER_CERTIFICATE: bool.default(false),
  DB_POOL_MAX: z.coerce.number().default(10),
  /** Run schema migrations at startup. Set false when the DBA manages the schema with docs/sql/*.sql. */
  DB_AUTO_MIGRATE: bool.default(true),

  // Ollama --------------------------------------------------------------------
  OLLAMA_BASE_URL: z.string().default(""),
  OLLAMA_MODEL: z.string().default("llama3.1:8b"),
  OLLAMA_TIMEOUT_MS: z.coerce.number().default(60_000),

  // Web app / PWA ---------------------------------------------------------------
  /** Client id of the "GB Attività Web" app registration (SPA platform). */
  WEB_CLIENT_ID: z.string().default(""),
  /** Folder with the built web app (web/dist); served by the API on the same origin. */
  WEB_DIST_DIR: z.string().default(""),
  /** Extra origins allowed to call the API (only when the web app is hosted elsewhere). */
  CORS_ORIGINS: z.string().default(""),
  /** Web Push keys (npm run vapid-keys). Without them the PWA receives no push notifications. */
  VAPID_PUBLIC_KEY: z.string().default(""),
  VAPID_PRIVATE_KEY: z.string().default(""),
  VAPID_SUBJECT: z.string().default("mailto:it@example.com"),

  DEFAULT_TIME_ZONE: z.string().default("Europe/Rome"),
}).superRefine((cfg, ctx) => {
  if (cfg.AUTO_PROVISION_USERS && !cfg.ALLOWED_EMAIL_DOMAINS.trim()) {
    ctx.addIssue({
      code: "custom",
      path: ["ALLOWED_EMAIL_DOMAINS"],
      message: "required when AUTO_PROVISION_USERS=true (otherwise anyone in the tenant could sign in)",
    });
  }
  for (const email of cfg.ADMIN_EMAILS.split(",").map((e) => e.trim()).filter(Boolean)) {
    if (!/^[^@\s]+@[^@\s]+$/.test(email)) {
      ctx.addIssue({ code: "custom", path: ["ADMIN_EMAILS"], message: `invalid email: ${email}` });
    }
  }
});

export type Config = z.infer<typeof schema>;

export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  const parsed = schema.safeParse(env);
  if (!parsed.success) {
    const missing = parsed.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("\n  ");
    throw new Error(`Invalid configuration:\n  ${missing}`);
  }
  return parsed.data;
}

/** Splits a comma separated env list (domains, admin emails) into trimmed lowercase values. */
export const parseList = (v: string) => v.split(",").map((s) => s.trim().toLowerCase()).filter(Boolean);

export function mailEnabled(cfg: Config): boolean {
  return Boolean(cfg.GRAPH_CLIENT_ID && cfg.GRAPH_CLIENT_SECRET && cfg.MAIL_SENDER);
}
