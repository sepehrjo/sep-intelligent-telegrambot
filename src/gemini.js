// Raw fetch to Gemini's REST endpoint (no SDK), with model fallback.
// gemini-2.0-flash is included as a fallback but Google has scheduled it
// for shutdown — gemini-2.5-flash is the primary target.

const PREFERRED_MODELS = ["gemini-2.5-flash", "gemini-2.5-flash-lite", "gemini-flash-latest"];

function extractText(body) {
  const candidate = body?.candidates?.[0];
  const content = candidate?.content;
  if (!content) return null;
  if (Array.isArray(content.parts)) {
    return content.parts.map((p) => p?.text || "").join("");
  }
  if (typeof content === "string") return content;
  return null;
}

async function callGemini(apiKey, systemPrompt, contents) {
  for (const model of PREFERRED_MODELS) {
    const url = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${encodeURIComponent(apiKey)}`;
    try {
      const res = await fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          system_instruction: { parts: [{ text: systemPrompt }] },
          contents,
          generationConfig: { maxOutputTokens: 600 },
        }),
      });
      if (!res.ok) {
        console.error("Gemini non-OK", model, res.status, await res.text().catch(() => ""));
        continue;
      }
      const data = await res.json();
      const text = extractText(data);
      if (text) return text;
    } catch (err) {
      console.error("Gemini request failed", model, err);
    }
  }
  return null;
}

/**
 * @param {string} apiKey
 * @param {string} systemPrompt - knowledge.txt contents
 * @param {{role: 'user'|'model', parts: {text: string}[]}[]} history
 * @param {string} message - latest user message
 */
export async function askGemini(apiKey, systemPrompt, history, message) {
  const contents = [...history, { role: "user", parts: [{ text: message }] }];
  return callGemini(apiKey, systemPrompt, contents);
}

/**
 * NEW — voice-in support. Same flow as askGemini, but the latest user turn
 * is raw audio instead of text. Gemini 2.5 Flash accepts audio directly in
 * the same free-tier request (no separate speech-to-text service needed) —
 * it transcribes and understands the voice note in one call.
 *
 * @param {ArrayBuffer} audioBytes - raw bytes of the downloaded voice note
 * @param {string} mimeType - Telegram voice notes are "audio/ogg"
 * @returns {Promise<{ reply: string|null, transcript: string|null }>}
 *   transcript is best-effort (asked for alongside the reply) so we can
 *   store something readable in conversation history instead of "[voice]".
 */
export async function askGeminiWithAudio(apiKey, systemPrompt, history, audioBytes, mimeType = "audio/ogg") {
  const base64Audio = arrayBufferToBase64(audioBytes);
  const instructionWrapper =
    "The user sent the voice message below. First, on a line starting with " +
    "'TRANSCRIPT:', write a short transcript of what they said. Then on a new " +
    "line starting with 'REPLY:', write your actual reply to them, following " +
    "all your normal instructions (including the language rule).";

  const contents = [
    ...history,
    {
      role: "user",
      parts: [{ inline_data: { mime_type: mimeType, data: base64Audio } }, { text: instructionWrapper }],
    },
  ];

  const raw = await callGemini(apiKey, systemPrompt, contents);
  if (!raw) return { reply: null, transcript: null };

  const transcriptMatch = raw.match(/TRANSCRIPT:\s*([\s\S]*?)\n+REPLY:/i);
  const replyMatch = raw.match(/REPLY:\s*([\s\S]*)/i);

  return {
    transcript: transcriptMatch?.[1]?.trim() || null,
    reply: replyMatch?.[1]?.trim() || raw.trim(), // fall back to raw text if parsing fails
  };
}

function arrayBufferToBase64(buffer) {
  const bytes = new Uint8Array(buffer);
  let binary = "";
  const chunkSize = 0x8000; // avoid call-stack blowups on large files
  for (let i = 0; i < bytes.length; i += chunkSize) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunkSize));
  }
  return btoa(binary);
}
