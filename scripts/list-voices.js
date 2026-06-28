// Lists ElevenLabs voices available to your API key.
// Usage: export ELEVENLABS_API_KEY="..." && npm run list-voices
//
// For free-tier API TTS, use a voice with category "generated" (Voice Design).
// Copy its voice_id into: npx wrangler secret put ELEVENLABS_VOICE_ID

const apiKey = process.env.ELEVENLABS_API_KEY;
if (!apiKey) {
  console.error("Missing ELEVENLABS_API_KEY env var");
  process.exit(1);
}

const res = await fetch("https://api.elevenlabs.io/v1/voices", {
  headers: { "xi-api-key": apiKey },
});
const data = await res.json().catch(() => null);

if (!res.ok) {
  if (res.status === 401 && data?.detail?.status === "missing_permissions") {
    console.error(
      "Your ElevenLabs API key is missing the 'Voices Read' permission.\n\n" +
        "Fix:\n" +
        "  1. Go to https://elevenlabs.io/app/settings/api-keys\n" +
        "  2. Create a new API key with these permissions enabled:\n" +
        "     - Text to Speech\n" +
        "     - Voices Read\n" +
        "  3. Update Cloudflare: npx wrangler secret put ELEVENLABS_API_KEY\n" +
        "  4. Run this script again\n\n" +
        "Or skip this script: copy voice_id from My Voices in the UI and run:\n" +
        "  npx wrangler secret put ELEVENLABS_VOICE_ID"
    );
  } else {
    console.error("Failed to list voices:", res.status, data);
  }
  process.exit(1);
}

const voices = data.voices ?? [];
if (!voices.length) {
  console.log("No voices on this account.");
  process.exit(0);
}

console.log("\nVoices on your account:\n");
for (const v of voices) {
  const okForFreeApi = v.category === "generated" ? "✅ free API" : "❌ paid/library only";
  console.log(`  ${v.name}`);
  console.log(`    voice_id:  ${v.voice_id}`);
  console.log(`    category:  ${v.category}  (${okForFreeApi})`);
  console.log();
}

const usable = voices.filter((v) => v.category === "generated");
if (usable.length) {
  console.log("For free-tier TTS, set one of these:");
  for (const v of usable) {
    console.log(`  npx wrangler secret put ELEVENLABS_VOICE_ID`);
    console.log(`  → paste: ${v.voice_id}  (${v.name})\n`);
  }
} else {
  console.log("No Voice Design voices yet. Create one at:");
  console.log("  https://elevenlabs.io/app/voice-lab  →  Voice Design  →  Save to library");
  console.log("Then run this script again.\n");
}
