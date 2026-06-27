import { telegramClient } from "./telegram.js";
import { askGemini, askGeminiWithAudio } from "./gemini.js";
import {
  saveMessage,
  getHistory,
  clearHistory,
  getLead,
  upsertLead,
  markNotified,
  setLanguagePref,
} from "./db.js";
import { extractLeadFields, detectLanguage } from "./leads.js";
import { checkRateLimit } from "./rate-limit.js";
import { loadKnowledge, setKnowledge, resetKnowledge } from "./knowledge.js";
import BUNDLED_KNOWLEDGE from "../knowledge.txt";

const TEXT = {
  start: "Hi there 👋 Tell me about your project — what are you building? (I reply in whatever language you write to me — or pin one with /language.)",
  reset: "Cleared. Let's start fresh — what would you like to build?",
  contact:
    "You can reach Sepehr directly:\nEmail: sepehrjokanian99@gmail.com\nLinkedIn: https://linkedin.com/in/sepehr-jo\nGitHub: https://github.com/sepehrjo",
  rateLimited: "You're sending messages a bit fast — please wait a few minutes and try again.",
  error: "Something went wrong on my end. Please try again shortly, or email sepehrjokanian99@gmail.com directly.",
  pickLanguage: "Pick a language to lock in (or just keep typing and I'll keep auto-detecting):",
  languageSet: (label) => `Got it — I'll reply in ${label} from now on. Send /language again to change or clear this.`,
  pickBudget: "Roughly what budget range are you thinking?",
  budgetSet: (label) => `Noted: ${label}. Tell me more about the project whenever you're ready.`,
  notAdmin: "This command is restricted.",
  knowledgeUpdated: "Knowledge base updated. Changes are live immediately — no redeploy needed.",
  knowledgeReset: "Knowledge base reset to the deployed default file.",
  voiceUnavailable: "I couldn't process that voice message — could you try typing it instead?",
};

const LANGUAGE_OPTIONS = [
  { code: "en", label: "English" },
  { code: "fa", label: "فارسی (Persian)" },
  { code: "hy", label: "Հայերեն (Armenian)" },
];

const BUDGET_OPTIONS = [
  { code: "under_100", label: "Under $100" },
  { code: "100_300", label: "$100 – $300" },
  { code: "300_500", label: "$300 – $500" },
  { code: "500_1000", label: "$500 – $1,000" },
  { code: "over_1000", label: "Over $1,000" },
];

export default {
  async fetch(request, env) {
    if (request.method !== "POST") {
      return new Response("OK", { status: 200 });
    }

    const secret = request.headers.get("X-Telegram-Bot-Api-Secret-Token");
    if (env.WEBHOOK_SECRET && secret !== env.WEBHOOK_SECRET) {
      return new Response("Forbidden", { status: 403 });
    }

    let update;
    try {
      update = await request.json();
    } catch {
      return new Response("Bad Request", { status: 400 });
    }

    const tg = telegramClient(env.TELEGRAM_BOT_TOKEN);

    try {
      if (update.callback_query) {
        await handleCallbackQuery(update.callback_query, env, tg);
      } else if (update.message) {
        await handleMessage(update.message, env, tg);
      }
    } catch (err) {
      console.error("Unhandled error:", err);
    }

    return new Response("OK", { status: 200 });
  },
};

// ---------- Button taps ----------

async function handleCallbackQuery(cq, env, tg) {
  const chatId = String(cq.message.chat.id);
  const data = cq.data; // e.g. "lang:fa" or "budget:300_500" or "lang:clear"

  if (data.startsWith("lang:")) {
    const code = data.slice("lang:".length);
    if (code === "clear") {
      await setLanguagePref(env.DB, chatId, null);
      await tg.answerCallbackQuery(cq.id, "Auto-detect re-enabled");
      await tg.editMessageText(chatId, cq.message.message_id, "Auto-detect re-enabled. I'll follow whatever language you type.");
      return;
    }
    const option = LANGUAGE_OPTIONS.find((o) => o.code === code);
    await setLanguagePref(env.DB, chatId, code);
    await tg.answerCallbackQuery(cq.id, `Language set: ${option?.label ?? code}`);
    await tg.editMessageText(chatId, cq.message.message_id, TEXT.languageSet(option?.label ?? code));
    return;
  }

  if (data.startsWith("budget:")) {
    const code = data.slice("budget:".length);
    const option = BUDGET_OPTIONS.find((o) => o.code === code);
    await upsertLead(env.DB, chatId, { budget: code });
    await tg.answerCallbackQuery(cq.id, "Saved");
    await tg.editMessageText(chatId, cq.message.message_id, TEXT.budgetSet(option?.label ?? code));
    await maybeNotifyAdmin(env, tg, chatId);
    return;
  }

  await tg.answerCallbackQuery(cq.id);
}

// ---------- Regular messages (text or voice) ----------

async function handleMessage(msg, env, tg) {
  const chatId = String(msg.chat.id);
  const username = msg.from?.username ?? msg.from?.first_name ?? null;

  const { allowed } = await checkRateLimit(env.BOT_KV, chatId);
  if (!allowed) {
    await tg.sendMessage(chatId, TEXT.rateLimited);
    return;
  }

  // ----- Voice messages -----
  if (msg.voice) {
    return handleVoice(msg, chatId, env, tg);
  }

  if (typeof msg.text !== "string") return; // ignore stickers/photos/etc.
  const text = msg.text.trim();

  // ----- Commands -----
  if (text === "/start") {
    await clearHistory(env.DB, chatId);
    await tg.sendMessage(chatId, TEXT.start);
    return;
  }
  if (text === "/reset") {
    await clearHistory(env.DB, chatId);
    await tg.sendMessage(chatId, TEXT.reset);
    return;
  }
  if (text === "/contact") {
    await tg.sendMessage(chatId, TEXT.contact);
    return;
  }
  if (text === "/language") {
    const keyboard = [
      ...LANGUAGE_OPTIONS.map((o) => [{ text: o.label, callback_data: `lang:${o.code}` }]),
      [{ text: "↺ Auto-detect (clear)", callback_data: "lang:clear" }],
    ];
    await tg.sendMessageWithButtons(chatId, TEXT.pickLanguage, keyboard);
    return;
  }
  if (text === "/budget") {
    const keyboard = BUDGET_OPTIONS.map((o) => [{ text: o.label, callback_data: `budget:${o.code}` }]);
    await tg.sendMessageWithButtons(chatId, TEXT.pickBudget, keyboard);
    return;
  }
  // Admin-only: live-edit the knowledge base without redeploying.
  if (text.startsWith("/setknowledge ") || text === "/resetknowledge") {
    if (chatId !== String(env.ADMIN_CHAT_ID)) {
      await tg.sendMessage(chatId, TEXT.notAdmin);
      return;
    }
    if (text === "/resetknowledge") {
      await resetKnowledge(env.BOT_KV);
      await tg.sendMessage(chatId, TEXT.knowledgeReset);
      return;
    }
    const newKnowledge = text.slice("/setknowledge ".length);
    await setKnowledge(env.BOT_KV, newKnowledge);
    await tg.sendMessage(chatId, TEXT.knowledgeUpdated);
    return;
  }

  await processTurn({ chatId, username, text, env, tg });
}

async function handleVoice(msg, chatId, env, tg) {
  await tg.sendChatAction(chatId, "typing");
  const fileUrl = await tg.getFileUrl(msg.voice.file_id);
  if (!fileUrl) {
    await tg.sendMessage(chatId, TEXT.voiceUnavailable);
    return;
  }

  let audioBytes;
  try {
    const res = await fetch(fileUrl);
    audioBytes = await res.arrayBuffer();
  } catch (err) {
    console.error("Voice download failed:", err);
    await tg.sendMessage(chatId, TEXT.voiceUnavailable);
    return;
  }

  const knowledge = await loadKnowledge(env.BOT_KV, BUNDLED_KNOWLEDGE);
  const history = await getHistory(env.DB, chatId, 20);

  let reply;
  try {
    reply = await askGeminiWithAudio(env.GEMINI_API_KEY, knowledge, history, audioBytes, "audio/ogg");
  } catch (err) {
    console.error("Gemini audio call failed:", err);
  }
  if (!reply) reply = TEXT.error;

  await tg.sendMessage(chatId, reply);
  // We don't have the literal transcript to store as the "user" turn, so we
  // store a placeholder marker — keeps history coherent for context without
  // pretending we have exact words.
  await saveMessage(env.DB, chatId, "user", "[voice message]");
  await saveMessage(env.DB, chatId, "assistant", reply);
}

// ---------- Shared text-turn pipeline ----------

async function processTurn({ chatId, username, text, env, tg }) {
  const language = detectLanguage(text);
  const leadFields = extractLeadFields(text);
  const existingLead = await getLead(env.DB, chatId);
  const isFirstUserMessage = !existingLead;
  if (isFirstUserMessage && !leadFields.project) leadFields.project = text;
  await upsertLead(env.DB, chatId, { username, language, ...leadFields });

  await tg.sendChatAction(chatId, "typing");
  const knowledge = await loadKnowledge(env.BOT_KV, BUNDLED_KNOWLEDGE);
  const history = await getHistory(env.DB, chatId, 20);

  let reply;
  try {
    reply = await askGemini(env.GEMINI_API_KEY, knowledge, history, text);
  } catch (err) {
    console.error("Gemini call failed:", err);
  }
  if (!reply) reply = TEXT.error;

  await tg.sendMessage(chatId, reply);
  await saveMessage(env.DB, chatId, "user", text);
  await saveMessage(env.DB, chatId, "assistant", reply);

  await maybeNotifyAdmin(env, tg, chatId);
}

async function maybeNotifyAdmin(env, tg, chatId) {
  const lead = await getLead(env.DB, chatId);
  const hasEnoughSignal = lead?.project && (lead?.budget || lead?.name);
  if (!hasEnoughSignal || lead.notified || !env.ADMIN_CHAT_ID) return;

  const summary = [
    `🔔 *New lead* (chat_id: ${chatId})`,
    lead.username ? `From: @${lead.username}` : null,
    lead.name ? `Name: ${lead.name}` : null,
    lead.company ? `Company: ${lead.company}` : null,
    lead.budget ? `Budget: ${lead.budget}` : null,
    lead.project ? `Project: ${lead.project}` : null,
    `Language: ${lead.language}`,
  ]
    .filter(Boolean)
    .join("\n");
  await tg.sendMessage(env.ADMIN_CHAT_ID, summary);
  await markNotified(env.DB, chatId);
}
