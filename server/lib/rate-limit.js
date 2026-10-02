/**
 * In-memory sliding-window rate limit by key (usually IP).
 */
export function createRateLimiter({
  windowMs = 60_000,
  max = 5,
} = {}) {
  /** @type {Map<string, number[]>} */
  const hits = new Map();

  const prune = (key, now) => {
    const list = (hits.get(key) || []).filter((t) => now - t < windowMs);
    hits.set(key, list);
    return list;
  };

  return {
    /**
     * @param {string} key
     * @returns {{ ok: boolean, remaining: number, retryAfterMs: number }}
     */
    check(key) {
      const now = Date.now();
      const list = prune(key, now);
      if (list.length >= max) {
        const oldest = list[0] || now;
        return {
          ok: false,
          remaining: 0,
          retryAfterMs: Math.max(0, windowMs - (now - oldest)),
        };
      }
      list.push(now);
      hits.set(key, list);
      return {
        ok: true,
        remaining: Math.max(0, max - list.length),
        retryAfterMs: 0,
      };
    },
  };
}
