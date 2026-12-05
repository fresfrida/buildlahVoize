import { NextFunction, Request, Response } from "express";

interface Bucket {
  count: number;
  resetAt: number;
}

const WINDOW_MS = 60_000;
const MAX_REQUESTS = 60;
const GLOBAL_MAX_REQUESTS = 300;
const MAX_BUCKETS = 5000;

const TOO_MANY_REQUESTS = { error: "Too many requests. Please wait a moment and try again." };

export function createRateLimiter() {
  const buckets = new Map<string, Bucket>();
  // One counter across all callers on this instance, so many IPs together cannot exceed it.
  const global: Bucket = { count: 0, resetAt: 0 };

  const timer = setInterval(() => {
    const now = Date.now();
    for (const [ip, bucket] of buckets) {
      if (bucket.resetAt <= now) buckets.delete(ip);
    }
  }, WINDOW_MS);
  timer.unref();

  return (req: Request, res: Response, next: NextFunction): void => {
    if (req.path === "/health") {
      next();
      return;
    }

    const now = Date.now();
    if (global.resetAt <= now) {
      global.count = 0;
      global.resetAt = now + WINDOW_MS;
    }
    if (global.count >= GLOBAL_MAX_REQUESTS) {
      const retryAfterSec = Math.max(1, Math.ceil((global.resetAt - now) / 1000));
      res.setHeader("Retry-After", String(retryAfterSec));
      res.status(429).json(TOO_MANY_REQUESTS);
      return;
    }
    global.count += 1;

    const ip = req.ip || req.socket.remoteAddress || "unknown";
    const existing = buckets.get(ip);

    if (!existing || existing.resetAt <= now) {
      if (!existing && buckets.size >= MAX_BUCKETS) {
        const oldestKey = buckets.keys().next().value;
        if (oldestKey !== undefined) buckets.delete(oldestKey);
      }
      buckets.set(ip, { count: 1, resetAt: now + WINDOW_MS });
      next();
      return;
    }

    if (existing.count >= MAX_REQUESTS) {
      const retryAfterSec = Math.max(1, Math.ceil((existing.resetAt - now) / 1000));
      res.setHeader("Retry-After", String(retryAfterSec));
      res.status(429).json(TOO_MANY_REQUESTS);
      return;
    }

    existing.count += 1;
    next();
  };
}
