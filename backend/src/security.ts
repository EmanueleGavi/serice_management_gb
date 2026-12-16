import type { NextFunction, Request, Response } from "express";

/**
 * Security headers for the API and the web app/PWA served on the same origin.
 * The CSP allows Microsoft Entra ID (login redirects/popups and token calls)
 * and the service worker, and nothing else.
 */
export function securityHeaders(opts: { trustProxy?: boolean } = {}) {
  return (req: Request, res: Response, next: NextFunction) => {
    res.setHeader(
      "Content-Security-Policy",
      [
        "default-src 'self'",
        "script-src 'self'",
        "style-src 'self' 'unsafe-inline'",
        "img-src 'self' data: blob:",
        "font-src 'self' data:",
        "connect-src 'self' https://login.microsoftonline.com https://graph.microsoft.com",
        "frame-src https://login.microsoftonline.com",
        "worker-src 'self'",
        "manifest-src 'self'",
        "object-src 'none'",
        "base-uri 'self'",
        "form-action 'self'",
        "frame-ancestors 'none'",
      ].join("; "),
    );
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("X-Frame-Options", "DENY");
    res.setHeader("Referrer-Policy", "same-origin");
    // Microphone stays available to the app itself: the web rapportino can be dictated.
    res.setHeader("Permissions-Policy", "camera=(), geolocation=(), microphone=(self)");
    res.setHeader("Cross-Origin-Opener-Policy", "same-origin-allow-popups");
    res.setHeader("Cross-Origin-Resource-Policy", "same-origin");
    const forwardedProto = opts.trustProxy ? req.header("x-forwarded-proto") : undefined;
    if (req.secure || forwardedProto === "https") {
      res.setHeader("Strict-Transport-Security", "max-age=31536000; includeSubDomains");
    }
    next();
  };
}

export interface RateLimitOptions {
  /** Maximum requests per key in the window. */
  max: number;
  windowMs: number;
  /** Bucket key; defaults to the client IP. */
  key?: (req: Request) => string;
  message?: string;
}

/**
 * Fixed-window rate limiter kept in memory. That is enough for the single
 * backend instance this app runs as; with several replicas each one counts
 * separately, so the effective limit is multiplied by the replica count.
 */
export function rateLimit(opts: RateLimitOptions) {
  const buckets = new Map<string, { count: number; resetAt: number }>();
  return (req: Request, res: Response, next: NextFunction) => {
    const now = Date.now();
    if (buckets.size > 10_000) {
      for (const [k, b] of buckets) if (b.resetAt <= now) buckets.delete(k);
    }
    const key = opts.key ? opts.key(req) : (req.ip ?? "unknown");
    let bucket = buckets.get(key);
    if (!bucket || bucket.resetAt <= now) {
      bucket = { count: 0, resetAt: now + opts.windowMs };
      buckets.set(key, bucket);
    }
    bucket.count += 1;
    const retryAfter = Math.max(1, Math.ceil((bucket.resetAt - now) / 1000));
    res.setHeader("RateLimit-Limit", String(opts.max));
    res.setHeader("RateLimit-Remaining", String(Math.max(0, opts.max - bucket.count)));
    res.setHeader("RateLimit-Reset", String(retryAfter));
    if (bucket.count > opts.max) {
      res.setHeader("Retry-After", String(retryAfter));
      return res.status(429).json({ error: opts.message ?? "Troppe richieste: riprova tra poco" });
    }
    next();
  };
}
