// Knowledge lives in two places:
//   1. knowledge.txt, bundled at deploy time — the baseline/fallback.
//   2. BOT_KV under the key "knowledge:current" — an optional live override.
// If you've never set an override, you get the bundled file. Once you set
// one (via /knowledge command or the update script), edits take effect
// immediately with zero redeploy.

const KV_KEY = "knowledge:current";

export async function loadKnowledge(kv, bundledFallback) {
  if (!kv) return bundledFallback;
  try {
    const override = await kv.get(KV_KEY);
    return override ?? bundledFallback;
  } catch (err) {
    console.error("Failed to load knowledge override from KV:", err);
    return bundledFallback;
  }
}

export async function setKnowledge(kv, text) {
  await kv.put(KV_KEY, text);
}

export async function resetKnowledge(kv) {
  await kv.delete(KV_KEY);
}
