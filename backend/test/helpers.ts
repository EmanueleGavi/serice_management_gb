import knex, { type Knex } from "knex";
import { exportJWK, generateKeyPair, SignJWT, createLocalJWKSet, type KeyLike } from "jose";
import { entraAuth } from "../src/auth.js";
import { migrate } from "../src/db/connection.js";

export const TENANT = "tenant-1";
export const API = "api-client-1";

/** In-memory SQLite with the same migrations used on SQL Server / MySQL. */
export async function testDb(): Promise<Knex> {
  const db = knex({
    client: "better-sqlite3",
    connection: { filename: ":memory:" },
    useNullAsDefault: true,
    pool: { min: 1, max: 1 },
  });
  await migrate(db);
  const [acme] = await db("customers").insert({ name: "Acme Industrie", code: "ACM" }).returning("id");
  await db("customers").insert({ name: "Rossi Costruzioni", code: "RSC" });
  await db("projects").insert({ name: "Impianto antincendio", code: "P-001", customer_id: acme.id });
  return db;
}

export async function tokenFactory() {
  const pair = await generateKeyPair("RS256");
  const jwk = { ...(await exportJWK(pair.publicKey)), kid: "k1", alg: "RS256" };
  const privateKey: KeyLike = pair.privateKey;
  const auth = entraAuth({ tenantId: TENANT, apiClientId: API, allowedDomains: ["gb.it"], keys: createLocalJWKSet({ keys: [jwk] }) });
  const token = (claims: Record<string, unknown>, opts: { aud?: string } = {}) =>
    new SignJWT({ scp: "access_as_user", ...claims })
      .setProtectedHeader({ alg: "RS256", kid: "k1" })
      .setIssuer(`https://login.microsoftonline.com/${TENANT}/v2.0`)
      .setAudience(opts.aud ?? API)
      .setIssuedAt()
      .setExpirationTime("10m")
      .sign(privateKey);
  return { auth, token };
}

export const today = () => new Date().toLocaleDateString("en-CA", { timeZone: "Europe/Rome" });
