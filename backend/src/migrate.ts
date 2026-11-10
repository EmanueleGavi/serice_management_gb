/** `npm run migrate`: creates/updates the database schema and exits. */
import { loadConfig } from "./config.js";
import { createDb, migrate } from "./db/connection.js";

const db = createDb(loadConfig());
try {
  await migrate(db);
  console.info("Database schema up to date");
} finally {
  await db.destroy();
}
