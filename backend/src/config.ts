import { z } from "zod";

const schema = z.object({
  PORT: z.coerce.number().default(8080),
  AZURE_TENANT_ID: z.string().min(1),
  AZURE_API_CLIENT_ID: z.string().min(1),
  ALLOWED_EMAIL_DOMAINS: z.string().default(""),
  GRAPH_CLIENT_ID: z.string().default(""),
  GRAPH_CLIENT_SECRET: z.string().default(""),
  MAIL_SENDER: z.string().default(""),
  ZOHO_ACCOUNTS_URL: z.string().url().default("https://accounts.zoho.eu"),
  ZOHO_PEOPLE_URL: z.string().url().default("https://people.zoho.eu"),
  ZOHO_CLIENT_ID: z.string().min(1),
  ZOHO_CLIENT_SECRET: z.string().min(1),
  ZOHO_REFRESH_TOKEN: z.string().min(1),
  DEFAULT_TIME_ZONE: z.string().default("Europe/Rome"),
  DATA_DIR: z.string().default("./data"),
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

export function mailEnabled(cfg: Config): boolean {
  return Boolean(cfg.GRAPH_CLIENT_ID && cfg.GRAPH_CLIENT_SECRET && cfg.MAIL_SENDER);
}
