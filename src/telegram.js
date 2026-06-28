// Thin wrapper around the Telegram Bot API. Telegram bots are just HTTPS
// endpoints you call — no SDK needed.

const TELEGRAM_API = "https://api.telegram.org/bot";
const TELEGRAM_FILE_API = "https://api.telegram.org/file/bot";

export function telegramClient(token) {
  const base = `${TELEGRAM_API}${token}`;

  async function call(method, payload) {
    const res = await fetch(`${base}/${method}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    const data = await res.json().catch(() => null);
    if (!data?.ok) {
      console.error(`Telegram API error [${method}]:`, data);
    }
    return data;
  }

  return {
    sendMessage(chatId, text, extra = {}) {
      // Telegram caps messages at 4096 chars; split if needed.
      const chunks = splitMessage(text, 4000);
      return Promise.all(
        chunks.map((chunk, i) =>
          call("sendMessage", {
            chat_id: chatId,
            text: chunk,
            parse_mode: "Markdown",
            ...(i === 0 ? extra : {}),
          })
        )
      );
    },
    sendChatAction(chatId, action = "typing") {
      return call("sendChatAction", { chat_id: chatId, action });
    },

    // NEW — resolves a Telegram file_id (from an incoming voice message)
    // into a downloadable URL, so we can fetch the raw audio bytes.
    async getFileUrl(fileId) {
      const data = await call("getFile", { file_id: fileId });
      if (!data?.ok) return null;
      return `${TELEGRAM_FILE_API}${token}/${data.result.file_path}`;
    },

    // NEW — sends a voice reply. `format` is 'ogg' (native Telegram voice
    // bubble, no transcoding needed) or 'mp3' (fallback — Telegram delivers
    // it as a playable file attachment instead of a voice bubble, since
    // Telegram's sendVoice technically expects OGG/Opus).
    async sendVoice(chatId, audioBuffer, format = "ogg", caption) {
      const form = new FormData();
      form.append("chat_id", String(chatId));
      if (caption) form.append("caption", caption.slice(0, 1024));

      if (format === "ogg") {
        form.append("voice", new Blob([audioBuffer], { type: "audio/ogg" }), "reply.ogg");
        const res = await fetch(`${base}/sendVoice`, { method: "POST", body: form });
        const data = await res.json().catch(() => null);
        if (!data?.ok) console.error("Telegram sendVoice error:", data);
        return data;
      }

      // MP3 fallback: send as a generic audio file instead.
      form.append("audio", new Blob([audioBuffer], { type: "audio/mpeg" }), "reply.mp3");
      const res = await fetch(`${base}/sendAudio`, { method: "POST", body: form });
      const data = await res.json().catch(() => null);
      if (!data?.ok) console.error("Telegram sendAudio error:", data);
      return data;
    },

    setWebhook(url, secretToken) {
      return call("setWebhook", { url, secret_token: secretToken });
    },
    deleteWebhook() {
      return call("deleteWebhook", {});
    },
  };
}

function splitMessage(text, maxLen) {
  if (text.length <= maxLen) return [text];
  const chunks = [];
  let remaining = text;
  while (remaining.length > maxLen) {
    let cut = remaining.lastIndexOf("\n", maxLen);
    if (cut <= 0) cut = maxLen;
    chunks.push(remaining.slice(0, cut));
    remaining = remaining.slice(cut);
  }
  if (remaining) chunks.push(remaining);
  return chunks;
}
