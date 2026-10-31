import { createApp } from "./app.js";
import { entraAuth } from "./auth.js";
import { loadConfig, mailEnabled } from "./config.js";
import { ConsoleMailer, GraphMailer } from "./mail.js";
import { startReminderScheduler } from "./reminders.js";
import { UserStore } from "./store.js";
import { ZohoPeopleClient } from "./zoho.js";

const cfg = loadConfig();

const store = new UserStore(cfg.DATA_DIR, cfg.DEFAULT_TIME_ZONE);
await store.load();

const zoho = new ZohoPeopleClient({
  accountsUrl: cfg.ZOHO_ACCOUNTS_URL,
  peopleUrl: cfg.ZOHO_PEOPLE_URL,
  clientId: cfg.ZOHO_CLIENT_ID,
  clientSecret: cfg.ZOHO_CLIENT_SECRET,
  refreshToken: cfg.ZOHO_REFRESH_TOKEN,
});

const mailer = mailEnabled(cfg)
  ? new GraphMailer(cfg.AZURE_TENANT_ID, cfg.GRAPH_CLIENT_ID, cfg.GRAPH_CLIENT_SECRET, cfg.MAIL_SENDER)
  : new ConsoleMailer();

const auth = entraAuth({
  tenantId: cfg.AZURE_TENANT_ID,
  apiClientId: cfg.AZURE_API_CLIENT_ID,
  allowedDomains: cfg.ALLOWED_EMAIL_DOMAINS.split(",").map((d) => d.trim().toLowerCase()).filter(Boolean),
});

createApp({ auth, zoho, mailer, store }).listen(cfg.PORT, () => {
  console.info(`GB Attività API listening on :${cfg.PORT}${mailEnabled(cfg) ? "" : " (email disabled)"}`);
});
startReminderScheduler(store, zoho, mailer);
