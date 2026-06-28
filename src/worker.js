import { telegramClient } from "./telegram.js";
import { askGemini, askGeminiWithAudio } from "./gemini.js";
import { textToSpeech } from "./tts.js";
import { saveMessage, getHistory, clearHistory, getLead, upsertLead, markNotified } from "./db.js";
import { extractLeadFields, detectLanguage } from "./leads.js";
import { checkRateLimit } from "./rate-limit.js";
import KNOWLEDGE from "../knowledge.txt";

// Bilingual (fa/en) static replies for the three commands. Gemini handles
// all open-ended language mirroring via knowledge.txt; these are fixed
// strings because commands should feel instant and not cost an API call.
const TEXT = {
  start:
    "سلام 👋 درباره پروژه‌تون بگید چی می‌خواید بسازید.\n\n" +
    "Hi 👋 Tell me about your project — what are you building?",
  reset: "پاک شد. بیایید از نو شروع کنیم — چی می‌خواید بسازید؟\n\nCleared. Let's start fresh — what would you like to build?",
  contact:
    "می‌تونید مستقیم با سپهر در ارتباط باشید:\n" +
    "ایمیل: sepehrjokanian99@gmail.com\n" +
    "لینکدین: https://linkedin.com/in/sepehr-jo\n" +
    "گیت‌هاب: https://github.com/sepehrjo\n\n" +
    "You can reach Sepehr directly:\n" +
    "Email: sepehrjokanian99@gmail.com\n" +
    "LinkedIn: https://linkedin.com/in/sepehr-jo\n" +
    "GitHub: https://github.com/sepehrjo",
  rateLimited:
    "کمی آرام‌تر پیام بدید، چند دقیقه دیگر دوباره تلاش کنید.\n\n" +
    "You're sending messages a bit fast — please wait a few minutes and try again.",
  error:
    "یک خطا پیش آمد. لطفاً دوباره تلاش کنید یا مستقیم ایمیل بزنید: sepehrjokanian99@gmail.com\n\n" +
    "Something went wrong. Please try again, or email sepehrjokanian99@gmail.com directly.",
  voiceUnavailable:
    "متوجه پیام صوتی نشدم — می‌شه به‌صورت نوشتاری امتحان کنید؟\n\n" +
    "I couldn't process that voice message — could you try typing it instead?",
};

export default {
  async fetch(request, env) {
    if (request.method !== "POST") {
      return new Response("OK", { status: 200 });
    }

    // Verify the request actually came from Telegram.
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
      await handleUpdate(update, env, tg);
    } catch (err) {
      console.error("Unhandled error:", err);
    }

    return new Response("OK", { status: 200 });
  },
};

async function handleUpdate(update, env, tg) {
  const msg = update?.message;
  if (!msg) return;

  const chatId = String(msg.chat.id);
  const username = msg.from?.username ?? msg.from?.first_name ?? null;

  // --- Rate limit per chat ---
  const { allowed } = await checkRateLimit(env.BOT_KV, chatId);
  if (!allowed) {
    await tg.sendMessage(chatId, TEXT.rateLimited);
    return;
  }

  // --- Voice message branch ---
  // NEW: matches your requirement -- voice in -> voice out, text in -> text out.
  if (msg.voice) {
    await handleVoiceMessage(msg, chatId, username, env, tg);
    return;
  }

  if (typeof msg.text !== "string") return; // ignore stickers/photos/etc.
  const text = msg.text.trim();

  // --- Commands ---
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

  await handleTextMessage(text, chatId, username, env, tg);
}

// ---------- Text turn ----------

async function handleTextMessage(text, chatId, username, env, tg) {
  const { lead } = await recordLeadSignals(env, chatId, username, text);

  await tg.sendChatAction(chatId, "typing");
  const history = await getHistory(env.DB, chatId, 20);

  let reply;
  try {
    reply = await askGemini(env.GEMINI_API_KEY, KNOWLEDGE, history, text);
  } catch (err) {
    console.error("Gemini call failed:", err);
  }
  if (!reply) reply = TEXT.error;

  await tg.sendMessage(chatId, reply);
  await saveMessage(env.DB, chatId, "user", text, false);
  await saveMessage(env.DB, chatId, "assistant", reply, false);

  await maybeNotifyAdmin(env, tg, chatId, lead);
}

// ---------- Voice turn ----------
// NEW: user sent a voice note -> Gemini understands the audio directly
// (free-tier multimodal input) -> we reply with voice via ElevenLabs.

async function handleVoiceMessage(msg, chatId, username, env, tg) {
  await tg.sendChatAction(chatId, "record_voice");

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

  const history = await getHistory(env.DB, chatId, 20);

  let result;
  try {
    result = await askGeminiWithAudio(env.GEMINI_API_KEY, KNOWLEDGE, history, audioBytes, "audio/ogg");
  } catch (err) {
    console.error("Gemini audio call failed:", err);
  }

  const reply = result?.reply || TEXT.error;
  // Use the transcript Gemini extracted (best-effort) as the stored "user"
  // turn, so future context isn't just a placeholder string.
  const userTurnText = result?.transcript || "[voice message]";

  // Record lead signals from the transcript, same as a typed message would.
  const { lead } = await recordLeadSignals(env, chatId, username, userTurnText);

  // Try to speak the reply back. If TTS or Telegram voice send fails (quota,
  // bad key, format rejected), gracefully fall back to text rather than silence.
  let spoke = false;
  if (env.ELEVENLABS_API_KEY) {
    const speech = await textToSpeech(env.ELEVENLABS_API_KEY, reply, env.ELEVENLABS_VOICE_ID);
    if (speech) {
      const sent = await tg.sendVoice(chatId, speech.buffer, speech.format);
      if (sent?.ok) {
        spoke = true;
      } else {
        console.error("Telegram voice send failed — falling back to text");
      }
    } else {
      console.error("ElevenLabs TTS returned no audio — falling back to text");
    }
  } else {
    console.error("ELEVENLABS_API_KEY not set — voice-in will reply as text");
  }
  if (!spoke) {
    await tg.sendMessage(chatId, reply);
  }

  await saveMessage(env.DB, chatId, "user", userTurnText, true);
  await saveMessage(env.DB, chatId, "assistant", reply, true);

  await maybeNotifyAdmin(env, tg, chatId, lead);
}

// ---------- Shared helpers ----------

async function recordLeadSignals(env, chatId, username, text) {
  const language = detectLanguage(text);
  const leadFields = extractLeadFields(text);
  const existingLead = await getLead(env.DB, chatId);
  const isFirstUserMessage = !existingLead;
  if (isFirstUserMessage && !leadFields.project) leadFields.project = text;
  await upsertLead(env.DB, chatId, { username, language, ...leadFields });
  const lead = await getLead(env.DB, chatId);
  return { lead };
}

async function maybeNotifyAdmin(env, tg, chatId, lead) {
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
