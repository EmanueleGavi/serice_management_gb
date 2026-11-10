import { createApp } from "./app.js";
import { entraAuth } from "./auth.js";
import { loadConfig, mailEnabled } from "./config.js";
import { createDb, migrate } from "./db/connection.js";
import { Repo } from "./db/repo.js";
import { ConsoleMailer, GraphMailer } from "./mail.js";
import { OllamaClient } from "./ollama.js";
import { startReminderScheduler } from "./reminders.js";

const cfg = loadConfig();

const db = createDb(cfg);
if (cfg.DB_AUTO_MIGRATE) await migrate(db);
const repo = new Repo(db);

const mailer = mailEnabled(cfg)
  ? new GraphMailer(cfg.AZURE_TENANT_ID, cfg.GRAPH_CLIENT_ID, cfg.GRAPH_CLIENT_SECRET, cfg.MAIL_SENDER)
  : new ConsoleMailer();

const llm = cfg.OLLAMA_BASE_URL ? new OllamaClient(cfg.OLLAMA_BASE_URL, cfg.OLLAMA_MODEL, cfg.OLLAMA_TIMEOUT_MS) : null;

const auth = entraAuth({
  tenantId: cfg.AZURE_TENANT_ID,
  apiClientId: cfg.AZURE_API_CLIENT_ID,
  allowedDomains: cfg.ALLOWED_EMAIL_DOMAINS.split(",").map((d) => d.trim().toLowerCase()).filter(Boolean),
});

createApp({
  auth,
  repo,
  mailer,
  llm,
  autoProvisionUsers: cfg.AUTO_PROVISION_USERS,
  defaultTimeZone: cfg.DEFAULT_TIME_ZONE,
}).listen(cfg.PORT, () => {
  console.info(
    `GB Attività API on :${cfg.PORT} · db=${cfg.DB_CLIENT} · ollama=${llm ? cfg.OLLAMA_MODEL : "off"} · email=${mailEnabled(cfg) ? "on" : "off"}`,
  );
});
startReminderScheduler(repo, mailer);
