// A small in-memory rate limiter for the public Verify endpoints.
// Fixed windows per key. Good enough for a single demo server, not for production.

interface Bucket {
  windowStart: number;
  count: number;
}

const LIMITER_KEY = Symbol.for("burhan.demo.rate-limit");
type GlobalWithLimiter = typeof globalThis & {
  [LIMITER_KEY]?: Map<string, Bucket>;
};

function buckets(): Map<string, Bucket> {
  const holder = globalThis as GlobalWithLimiter;
  if (!holder[LIMITER_KEY]) holder[LIMITER_KEY] = new Map();
  return holder[LIMITER_KEY] as Map<string, Bucket>;
}

export interface RateLimitResult {
  allowed: boolean;
  remaining: number;
  retryAfterSeconds: number;
}

export function takeRateLimit(
  scope: string,
  key: string,
  limit: number,
  windowMs: number,
  now: Date = new Date(),
): RateLimitResult {
  const map = buckets();
  const id = `${scope}:${key}`;
  const time = now.getTime();
  const bucket = map.get(id);
  if (!bucket || time - bucket.windowStart >= windowMs) {
    map.set(id, { windowStart: time, count: 1 });
    return { allowed: true, remaining: limit - 1, retryAfterSeconds: 0 };
  }
  if (bucket.count >= limit) {
    return {
      allowed: false,
      remaining: 0,
      retryAfterSeconds: Math.ceil(
        (bucket.windowStart + windowMs - time) / 1000,
      ),
    };
  }
  bucket.count += 1;
  return {
    allowed: true,
    remaining: limit - bucket.count,
    retryAfterSeconds: 0,
  };
}

export function clearRateLimits(): void {
  buckets().clear();
}

// The caller's address as the proxy reports it. Local requests share one key.
export function clientKey(request: Request): string {
  const forwarded = request.headers.get("x-forwarded-for");
  const first = forwarded?.split(",")[0]?.trim();
  return first || request.headers.get("x-real-ip") || "local";
}
