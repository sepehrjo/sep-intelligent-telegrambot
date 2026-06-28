# Portfolio Telegram Bot — Deployment Guide

A standalone Cloudflare Worker running your Gemini-powered assistant as a
Telegram bot. Persian-default / English-fallback, with voice-in and
voice-out support. Own D1, own KV, own deploy — separate from the portfolio
site's codebase.

## What's new in this version

- **Persian-default language**: replies default to Persian; switches to
  English only when the user is clearly writing in English. No other
  languages are supported — see knowledge.txt's LANGUAGE RULE section.
- **Dual-purpose framing**: the bot can mention it's itself a demo of the
  kind of AI bot Sepehr builds for clients (see knowledge.txt's DEMO RULE).
- **Voice messages**: if a user sends a voice note, the bot transcribes +
  understands it via Gemini (free), then replies with a spoken voice note
  via ElevenLabs. If the user types, the bot replies with text — matched
  to whatever the user sent.

## Prerequisites

- Node.js 18+ installed locally
- A Cloudflare account (free)
- A Telegram bot token from @BotFather
- Your Gemini API key (https://aistudio.google.com/apikey — free tier)
- Your own numeric Telegram chat ID (from @userinfobot)
- **New: a free ElevenLabs account** (https://elevenlabs.io — no credit
  card needed for the free tier)

## ⚠️ Important caveat on voice replies (read before relying on this)

True $0 text-to-speech doesn't exist as a programmatic API right now.
ElevenLabs' free tier is genuinely free (no card, ~10,000 characters/month)
but has two real limits worth knowing upfront:

1. **It's capped.** ~10,000 characters/month, which is roughly 60–100 short
   voice replies depending on length. The bot caps every reply sent to TTS
   at 500 characters to stretch this as far as possible, but heavy voice
   usage will hit the ceiling.
2. **Free tier output isn't licensed for commercial use** and requires
   ElevenLabs attribution per their terms. Since this bot represents a
   paid freelance business, this is worth knowing now. ElevenLabs' Starter
   tier ($5/month) removes this restriction if it matters to you — nothing
   in the code needs to change either way, just upgrade the account.

If text-only voice transcription (bot understands voice, replies in text)
is enough for now, you can skip creating an ElevenLabs account entirely —
the bot already gracefully falls back to a text reply if
`ELEVENLABS_API_KEY` isn't set.

## 1. Install dependencies

```bash
npm install
```

## 2. Authenticate wrangler with Cloudflare

```bash
npx wrangler login
```

## 3. Create the D1 database

```bash
npx wrangler d1 create bot-db
```

Copy the printed `database_id` into `wrangler.toml`, replacing `YOUR_BOT_DB_ID`.

## 4. Create the KV namespace

```bash
npx wrangler kv namespace create BOT_KV
```

Copy the printed `id` into `wrangler.toml`, replacing `YOUR_BOT_KV_ID`.

## 5. Run the database migration

```bash
npm run db:migrate:local   # for local wrangler dev testing
npm run db:migrate:remote  # for the live deployed bot — this is the one that matters
```

## 6. Get an ElevenLabs API key (skip if not using voice replies)

1. Sign up free at https://elevenlabs.io (no credit card required).
2. Go to your profile settings → API Keys → create one.
3. Copy the key for the next step.

## 7. Set secrets

```bash
npx wrangler secret put TELEGRAM_BOT_TOKEN
npx wrangler secret put GEMINI_API_KEY
npx wrangler secret put ADMIN_CHAT_ID
npx wrangler secret put WEBHOOK_SECRET
# e.g. random value: openssl rand -hex 24

npx wrangler secret put ELEVENLABS_API_KEY
# skip this one if you're not using voice replies
```

## 8. Deploy

```bash
npm run deploy
```

Save the printed URL, e.g. `https://portfolio-telegram-bot.YOURSUBDOMAIN.workers.dev`.

## 9. Register the webhook

```bash
export TELEGRAM_BOT_TOKEN="123456789:AAH...xyz"
export WORKER_URL="https://portfolio-telegram-bot.YOURSUBDOMAIN.workers.dev"
export WEBHOOK_SECRET="the-same-random-string-from-step-7"

npm run set-webhook
```

## 10. Test it

- Send `/start` — should reply bilingually (Persian first, English below).
- Type a message in Persian — should reply in Persian.
- Type a message in English — should reply in English.
- Type a message in Armenian or Russian — should reply explaining it only
  supports Persian and English.
- Send a voice note — should reply with a voice note back (or text, if you
  skipped the ElevenLabs key).

## Debugging

```bash
npm run tail
```

## Updating the knowledge base

Edit `knowledge.txt`, then `npm run deploy`. No need to touch the webhook again.

## Cost reality check

- Cloudflare Workers, D1, KV: free tier, well within personal-bot volume.
- Gemini API (text + voice-in via `gemini-2.5-flash`): free tier with daily
  request limits — see https://ai.google.dev/gemini-api/docs/rate-limits
  for current numbers, they change.
- ElevenLabs (voice-out only): free tier, ~10,000 chars/month, no card —
  see the caveat above about commercial-use licensing.
- Telegram Bot API: entirely free.

The only realistic costs are (a) exceeding Gemini's free daily request
quota under heavy load, or (b) exceeding ElevenLabs' monthly character
quota if voice replies get heavy use. Both fail gracefully in this code
(text fallback) rather than crashing.
