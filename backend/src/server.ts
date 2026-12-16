import { createApp } from "./app.js";
import { entraAuth } from "./auth.js";
import { loadConfig, mailEnabled, parseList } from "./config.js";
import { createDb, migrate } from "./db/connection.js";
import { Repo } from "./db/repo.js";
import { ConsoleMailer, GraphMailer } from "./mail.js";
import { OllamaClient } from "./ollama.js";
import { NoPush, WebPushSender } from "./push.js";
import { startReminderScheduler } from "./reminders.js";

const cfg = loadConfig();

const db = createDb(cfg);
if (cfg.DB_AUTO_MIGRATE) await migrate(db);
const repo = new Repo(db);

const mailer = mailEnabled(cfg)
  ? new GraphMailer(cfg.AZURE_TENANT_ID, cfg.GRAPH_CLIENT_ID, cfg.GRAPH_CLIENT_SECRET, cfg.MAIL_SENDER)
  : new ConsoleMailer();

const push =
  cfg.VAPID_PUBLIC_KEY && cfg.VAPID_PRIVATE_KEY
    ? new WebPushSender(repo, cfg.VAPID_PUBLIC_KEY, cfg.VAPID_PRIVATE_KEY, cfg.VAPID_SUBJECT)
    : new NoPush();

const llm = cfg.OLLAMA_BASE_URL ? new OllamaClient(cfg.OLLAMA_BASE_URL, cfg.OLLAMA_MODEL, cfg.OLLAMA_TIMEOUT_MS) : null;

const auth = entraAuth({
  tenantId: cfg.AZURE_TENANT_ID,
  apiClientId: cfg.AZURE_API_CLIENT_ID,
  allowedDomains: parseList(cfg.ALLOWED_EMAIL_DOMAINS),
});

createApp({
  auth,
  repo,
  mailer,
  llm,
  autoProvisionUsers: cfg.AUTO_PROVISION_USERS,
  adminEmails: parseList(cfg.ADMIN_EMAILS),
  trustProxy: cfg.TRUST_PROXY,
  defaultTimeZone: cfg.DEFAULT_TIME_ZONE,
  push,
  web: {
    clientId: cfg.WEB_CLIENT_ID,
    tenantId: cfg.AZURE_TENANT_ID,
    apiScope: `api://${cfg.AZURE_API_CLIENT_ID}/access_as_user`,
    distDir: cfg.WEB_DIST_DIR || undefined,
    corsOrigins: cfg.CORS_ORIGINS.split(",").map((o) => o.trim()).filter(Boolean),
  },
}).listen(cfg.PORT, () => {
  console.info(
    `GB Attività API on :${cfg.PORT} · db=${cfg.DB_CLIENT} · ollama=${llm ? cfg.OLLAMA_MODEL : "off"} · email=${mailEnabled(cfg) ? "on" : "off"} · push=${push.publicKey ? "on" : "off"} · web=${cfg.WEB_DIST_DIR || "off"}`,
  );
});
startReminderScheduler(repo, mailer, push);
