import type { NextFunction, Request, Response } from "express";
import { createRemoteJWKSet, jwtVerify, type JWTPayload, type JWTVerifyGetKey } from "jose";

export interface AuthUser {
  email: string;
  name?: string;
  oid?: string;
}

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      user?: AuthUser;
    }
  }
}

export interface AuthOptions {
  tenantId: string;
  apiClientId: string;
  allowedDomains: string[];
  /** Injected in tests. */
  keys?: JWTVerifyGetKey;
}

/**
 * Validates the Microsoft Entra ID (v2) access token sent by the app for the scope
 * api://<API client id>/access_as_user, and exposes the employee's corporate email.
 */
export function entraAuth(opts: AuthOptions) {
  const keys =
    opts.keys ??
    createRemoteJWKSet(new URL(`https://login.microsoftonline.com/${opts.tenantId}/discovery/v2.0/keys`));
  const issuer = `https://login.microsoftonline.com/${opts.tenantId}/v2.0`;
  const audience = [opts.apiClientId, `api://${opts.apiClientId}`];

  return async (req: Request, res: Response, next: NextFunction) => {
    const header = req.header("authorization") ?? "";
    const token = /^Bearer (.+)$/i.exec(header)?.[1];
    if (!token) return res.status(401).json({ error: "Token mancante" });
    let payload: JWTPayload;
    try {
      ({ payload } = await jwtVerify(token, keys, { issuer, audience }));
    } catch {
      return res.status(401).json({ error: "Token non valido o scaduto" });
    }
    const scopes = String(payload.scp ?? "").split(" ");
    if (!scopes.includes("access_as_user")) return res.status(403).json({ error: "Scope access_as_user mancante" });

    const email = String(payload.preferred_username ?? payload.upn ?? payload.email ?? "").toLowerCase();
    if (!email.includes("@")) return res.status(403).json({ error: "Email non presente nel token" });
    const domain = email.split("@")[1];
    if (opts.allowedDomains.length && !opts.allowedDomains.includes(domain)) {
      return res.status(403).json({ error: "Dominio email non autorizzato" });
    }
    req.user = { email, name: payload.name as string | undefined, oid: payload.oid as string | undefined };
    next();
  };
}
