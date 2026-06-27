// Same approach as the portfolio site's /api/chat: raw fetch to Gemini's
// REST endpoint (no SDK), with model fallback in case one is unavailable.

const PREFERRED_MODELS = ["gemini-2.5-flash", "gemini-2.0-flash", "gemini-flash-latest"];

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
 * Same as askGemini, but the latest user turn is a voice message instead of
 * text. Gemini transcribes and understands the audio in one call — no
 * separate speech-to-text service needed.
 * @param {ArrayBuffer} audioBytes
 * @param {string} mimeType - e.g. "audio/ogg"
 */
export async function askGeminiWithAudio(apiKey, systemPrompt, history, audioBytes, mimeType = "audio/ogg") {
  const base64Audio = arrayBufferToBase64(audioBytes);
  const contents = [
    ...history,
    {
      role: "user",
      parts: [
        { inline_data: { mime_type: mimeType, data: base64Audio } },
        {
          text:
            "(The user sent a voice message above. Listen to it, understand its content, " +
            "and respond naturally in the same language they spoke.)",
        },
      ],
    },
  ];
  return callGemini(apiKey, systemPrompt, contents);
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
