// NEW: text-to-speech via ElevenLabs free tier. Isolated in its own file so
// swapping providers later (e.g. to Gemini TTS once it's affordable/needed)
// only touches this file.
//
// ElevenLabs' "eleven_multilingual_v2" model handles Persian and English
// well in one model — no need to pick a different voice per language.
//
// TWO THINGS TO KNOW ABOUT THE FREE TIER (verified against ElevenLabs'
// current docs/pricing — re-check before relying on this long-term, terms
// change):
//   1. Free tier = ~10,000 characters/month. We cap each reply to keep this
//      stretching as far as possible (see CHAR_CAP below).
//   2. Free tier output is NOT licensed for commercial use and requires
//      ElevenLabs attribution — only Starter ($5/mo) and above unlock
//      commercial rights. Since this bot represents your paid freelance
//      business, this is worth knowing now rather than discovering later.
//      If that matters to you, the $5/mo Starter tier removes the
//      restriction; nothing in this file needs to change either way.
//
// Output format: we request low-bitrate Opus (Telegram's native voice-note
// codec) so telegram.js can send it directly with zero transcoding. Higher
// Opus bitrates and PCM/WAV at 44.1kHz are paid-tier-gated, but the lower
// bitrate used here (64kbps) has not been reported as gated. If your
// account ever rejects it, this falls back to MP3 automatically — Telegram
// will then deliver it as a file attachment instead of a native voice
// bubble (still playable, just a different UI element).

const ELEVENLABS_API = "https://api.elevenlabs.io/v1/text-to-speech";
const ELEVENLABS_VOICES_API = "https://api.elevenlabs.io/v1/voices";
const CHAR_CAP = 500; // keeps each reply's quota cost predictable

/**
 * Free-tier ElevenLabs API only allows "generated" voices (Voice Design).
 * Premade/library voices return 402 paid_plan_required.
 * Set ELEVENLABS_VOICE_ID to the voice's voice_id from GET /v1/voices — not
 * a generation UUID from the Voice Design preview screen.
 */
async function fetchVoices(apiKey) {
  try {
    const res = await fetch(ELEVENLABS_VOICES_API, {
      headers: { "xi-api-key": apiKey },
    });
    if (!res.ok) {
      console.error("ElevenLabs voices list non-OK", res.status, await res.text().catch(() => ""));
      return null;
    }
    const data = await res.json();
    return data.voices ?? [];
  } catch (err) {
    console.error("ElevenLabs voices list failed", err);
    return null;
  }
}

async function resolveVoiceId(apiKey, configuredVoiceId) {
  const trimmed = configuredVoiceId?.trim();
  // If explicitly configured, use directly — avoids needing voices_read scope.
  if (trimmed) return trimmed;

  const voices = await fetchVoices(apiKey);
  if (!voices?.length) return null;

  const generated = voices.find((v) => v.category === "generated");
  if (generated?.voice_id) {
    console.error(`Using Voice Design voice "${generated.name}" (${generated.voice_id})`);
    return generated.voice_id;
  }

  console.error(
    "No Voice Design voice on account — create one at elevenlabs.io/app/voice-lab, " +
      "copy its voice_id from My Voices, then: npx wrangler secret put ELEVENLABS_VOICE_ID"
  );
  return null;
}

/**
 * @param {string} apiKey - ElevenLabs API key
 * @param {string} text - text to speak (capped at CHAR_CAP to protect quota)
 * @param {string|null|undefined} voiceId - optional Voice Design voice_id
 * @returns {Promise<{ buffer: ArrayBuffer, format: 'ogg'|'mp3' } | null>}
 */
export async function textToSpeech(apiKey, text, voiceId) {
  if (!apiKey || !text) return null;

  const resolvedVoiceId = await resolveVoiceId(apiKey, voiceId);
  if (!resolvedVoiceId) return null;

  const capped = text.length > CHAR_CAP ? text.slice(0, CHAR_CAP) + "…" : text;

  // MP3 first — ElevenLabs' documented default, most reliable across tiers.
  // Telegram delivers MP3 via sendAudio (playable, but not a native voice bubble).
  const mp3Result = await requestSpeech(apiKey, resolvedVoiceId, capped, "mp3_44100_128");
  if (mp3Result) return { buffer: mp3Result, format: "mp3" };

  // Opus second — native Telegram voice-note format when the account supports it.
  const opusResult = await requestSpeech(apiKey, resolvedVoiceId, capped, "opus_48000_64");
  if (opusResult) return { buffer: opusResult, format: "ogg" };

  return null;
}

async function requestSpeech(apiKey, voiceId, text, outputFormat) {
  try {
    const res = await fetch(`${ELEVENLABS_API}/${voiceId}?output_format=${outputFormat}`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "xi-api-key": apiKey,
      },
      body: JSON.stringify({
        text,
        model_id: "eleven_multilingual_v2",
        voice_settings: { stability: 0.5, similarity_boost: 0.75 },
      }),
    });
    if (!res.ok) {
      console.error("ElevenLabs TTS non-OK", outputFormat, res.status, await res.text().catch(() => ""));
      return null;
    }
    return await res.arrayBuffer();
  } catch (err) {
    console.error("ElevenLabs TTS request failed", outputFormat, err);
    return null;
  }
}
