// Same pattern as the portfolio site's rate-limit.ts, but actually used
// here (the site's version exists but is never called from chat.ts).

export async function checkRateLimit(kv, chatId, maxRequests = 20, windowSeconds = 3600) {
  if (!kv) return { allowed: true };
  const key = `rl:${chatId}`;
  const now = Date.now();
  try {
    const raw = await kv.get(key);
    const record = raw ? JSON.parse(raw) : null;

    if (!record || now > record.resetTime) {
      await kv.put(key, JSON.stringify({ count: 1, resetTime: now + windowSeconds * 1000 }), {
        expirationTtl: windowSeconds,
      });
      return { allowed: true };
    }
    if (record.count >= maxRequests) return { allowed: false };

    record.count += 1;
    await kv.put(key, JSON.stringify(record), { expirationTtl: windowSeconds });
    return { allowed: true };
  } catch (err) {
    console.error("Rate limit KV error:", err);
    return { allowed: true }; // fail open
  }
}
