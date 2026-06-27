// Thin wrapper around the Telegram Bot API. Telegram bots are just HTTPS
// endpoints you call — no SDK needed.

const TELEGRAM_API = "https://api.telegram.org/bot";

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
    // extra.reply_markup = { inline_keyboard: [[{text, callback_data}], ...] }
    sendMessageWithButtons(chatId, text, inlineKeyboard) {
      return call("sendMessage", {
        chat_id: chatId,
        text,
        parse_mode: "Markdown",
        reply_markup: { inline_keyboard: inlineKeyboard },
      });
    },
    // Acknowledge a button tap so Telegram stops showing the loading spinner
    // on the button, optionally with a small toast (`text`).
    answerCallbackQuery(callbackQueryId, text) {
      return call("answerCallbackQuery", { callback_query_id: callbackQueryId, text });
    },
    // Edit the buttons/text of an existing message (e.g. after a tap, to
    // show the selection was registered and remove the keyboard).
    editMessageText(chatId, messageId, text, inlineKeyboard) {
      return call("editMessageText", {
        chat_id: chatId,
        message_id: messageId,
        text,
        parse_mode: "Markdown",
        ...(inlineKeyboard ? { reply_markup: { inline_keyboard: inlineKeyboard } } : {}),
      });
    },
    sendChatAction(chatId, action = "typing") {
      return call("sendChatAction", { chat_id: chatId, action });
    },
    async getFileUrl(fileId) {
      const data = await call("getFile", { file_id: fileId });
      if (!data?.ok) return null;
      return `https://api.telegram.org/file/bot${token}/${data.result.file_path}`;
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
