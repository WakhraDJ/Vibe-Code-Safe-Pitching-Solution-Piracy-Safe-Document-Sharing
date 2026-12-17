// Sliding-window rate limiter as a SQLite-backed Durable Object.
// One object per key (an IP, a link or a session), so counts are exact, not sampled.

import { DurableObject } from 'cloudflare:workers';

export class RateLimiter extends DurableObject {
  async hit(limit, windowMs) {
    const now = Date.now();
    const hits = ((await this.ctx.storage.get('hits')) || []).filter((t) => t > now - windowMs);
    const blockedUntil = (await this.ctx.storage.get('blockedUntil')) || 0;
    if (blockedUntil > now) return { ok: false, retryAfter: Math.ceil((blockedUntil - now) / 1000) };
    hits.push(now);
    await this.ctx.storage.put('hits', hits);
    if (hits.length > limit) {
      // Over the limit: block for twice the window, then start fresh.
      const until = now + windowMs * 2;
      await this.ctx.storage.put('blockedUntil', until);
      return { ok: false, retryAfter: Math.ceil((windowMs * 2) / 1000) };
    }
    return { ok: true, remaining: limit - hits.length };
  }
}

export async function limit(env, key, max, windowMs) {
  const stub = env.LIMITER.get(env.LIMITER.idFromName(key));
  return stub.hit(max, windowMs);
}
