# Portfolio Telegram Bot — Deployment Guide

A standalone Cloudflare Worker that runs your Gemini-powered assistant as a
Telegram bot. Fully separate from the portfolio site's codebase/DB — own D1,
own KV, own deploy. $0 cost on Cloudflare's free tier for any realistic
personal-bot volume.

## Prerequisites

- Node.js 18+ installed locally
- A Cloudflare account (free) — sign up at https://dash.cloudflare.com/sign-up
- A Telegram bot token from @BotFather (see main chat answer for steps)
- Your Gemini API key (https://aistudio.google.com/apikey — free tier)
- Your own numeric Telegram chat ID (from @userinfobot)

## 1. Install dependencies

```bash
npm install
```

This pulls in `wrangler`, Cloudflare's CLI — the only dependency.

## 2. Authenticate wrangler with Cloudflare

```bash
npx wrangler login
```

Opens a browser to authorize. One-time.

## 3. Create the D1 database

```bash
npx wrangler d1 create bot-db
```

This prints output like:

```toml
[[d1_databases]]
binding = "DB"
database_name = "bot-db"
database_id = "xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx"
```

Copy that `database_id` value into `wrangler.toml`, replacing `YOUR_BOT_DB_ID`.

## 4. Create the KV namespace

```bash
npx wrangler kv namespace create BOT_KV
```

Prints something like:

```toml
[[kv_namespaces]]
binding = "BOT_KV"
id = "xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx"
```

Copy that `id` into `wrangler.toml`, replacing `YOUR_BOT_KV_ID`.

## 5. Run the database migrations

Locally (for `wrangler dev` testing):
```bash
npm run db:migrate:local
```

Remotely (for the live deployed bot — **this is the one that actually matters**):
```bash
npm run db:migrate:remote
```

This runs `0001_init.sql` and `0002_add_language_pref.sql` in order. If you
add more migration files later, append them to these two npm scripts in
`package.json` in the same `&&`-chained style.

## 6. Set secrets

Never put these in `wrangler.toml` (it's typically committed to git). Use:

```bash
npx wrangler secret put TELEGRAM_BOT_TOKEN
# paste the token from BotFather when prompted

npx wrangler secret put GEMINI_API_KEY
# paste your Gemini key when prompted

npx wrangler secret put ADMIN_CHAT_ID
# paste your numeric Telegram user ID (from @userinfobot)

npx wrangler secret put WEBHOOK_SECRET
# make up any random string, e.g. output of: openssl rand -hex 24
```

`WEBHOOK_SECRET` is a shared secret Telegram echoes back on every webhook
call so randoms can't POST fake messages to your bot's public URL.

## 7. Deploy

```bash
npm run deploy
```

Wrangler prints a URL like:

```
https://portfolio-telegram-bot.YOURSUBDOMAIN.workers.dev
```

Save this — it's your Worker's public URL.

## 8. Register the webhook with Telegram

Export the same values as env vars in your terminal, then run the script:

```bash
export TELEGRAM_BOT_TOKEN="123456789:AAH...xyz"
export WORKER_URL="https://portfolio-telegram-bot.YOURSUBDOMAIN.workers.dev"
export WEBHOOK_SECRET="the-same-random-string-from-step-6"

npm run set-webhook
```

You should see `{"ok":true,"result":true,"description":"Webhook was set"}`.

## 9. Test it

Open Telegram, find your bot by its @username, send `/start`, then try a
message in English, then one in Persian, then Armenian — confirm it mirrors
the language each time.

## Debugging

Watch live logs while testing:
```bash
npm run tail
```

If something seems stuck, you can always tear down and re-set the webhook,
or temporarily delete it to inspect with `getWebhookInfo`:
```bash
curl "https://api.telegram.org/bot$TELEGRAM_BOT_TOKEN/getWebhookInfo"
```

## Updating the knowledge base

Edit `knowledge.txt`, then redeploy:
```bash
npm run deploy
```
No need to touch the webhook again — same URL, just new code/text bundled in.

## Cost reality check (why this is $0)

- Cloudflare Workers free tier: 100,000 requests/day, 10ms CPU time/request —
  a personal bot won't get remotely close to this.
- D1 free tier: 5GB storage, 5M rows read/day, 100K rows written/day.
- KV free tier: 100K reads/day, 1K writes/day (rate-limit counters are cheap
  writes — well within range for personal traffic).
- Gemini API free tier (`gemini-2.5-flash` / `gemini-2.0-flash`): generous
  free quota per Google AI Studio's published limits — check current limits
  at https://ai.google.dev/gemini-api/docs/rate-limits since they do change.
- Telegram Bot API: entirely free, no tiers, no limits beyond basic abuse
  prevention.

The only thing that could ever cost money is exceeding Gemini's free quota
under heavy load — the per-chat rate limiter in `rate-limit.js` (20
messages/hour/chat by default) exists specifically to keep you inside it.

## Feature guide

### Editing knowledge without redeploying

The bot checks Cloudflare KV first (`knowledge:current`), and only falls back
to the bundled `knowledge.txt` if nothing's been set there. Two ways to edit:

**From your terminal** (recommended — proper editor, version control):
```bash
# edit knowledge.txt locally, then:
npm run push-knowledge
```
Takes effect on the very next message — no `wrangler deploy` needed.

**From Telegram itself** (you, as admin, only — quick fixes on the go):
```
/setknowledge <entire new knowledge text>
```
and to revert to the bundled file:
```
/resetknowledge
```
Both are restricted to `ADMIN_CHAT_ID` — anyone else gets "This command is
restricted."

Note: `/setknowledge` via Telegram is limited by Telegram's 4096-character
message cap, so for anything beyond a quick tweak, use `npm run push-knowledge`
instead.

### Language: auto-detect + pinning

Auto-detect already works for any message — the system prompt instructs
Gemini to mirror whatever language the user just typed, every turn, no
configuration needed. This isn't limited to two languages; it works for
anything Gemini understands.

If you want a user (or yourself, testing) to lock in one language regardless
of what they type next, send `/language` — it shows inline buttons for
English / Persian / Armenian, plus an "auto-detect" clear option. This is
optional; most users will never need it since auto-detect just works.

### Voice messages

Send a voice note in Telegram and the bot:
1. Downloads the `.ogg` audio via Telegram's `getFile` API
2. Sends the raw audio bytes to Gemini as inline multimodal input (no
   separate transcription service — Gemini transcribes and understands it
   in the same call)
3. Replies in text, in whatever language was spoken

Two things to know:
- Gemini's free tier does support audio input, but double-check current
  per-request audio length/size limits at
  https://ai.google.dev/gemini-api/docs/audio since these can change.
- The bot stores `"[voice message]"` as a placeholder in conversation
  history (not the actual transcript) since we don't separately capture the
  transcribed text — this keeps history coherent without fabricating exact
  wording. If you want literal transcripts saved, ask and we can extend
  `askGeminiWithAudio` to return both the transcript and the reply.

### Inline buttons

Two examples are wired in: `/language` and `/budget`. Both follow the same
pattern — send buttons, handle the tap via `callback_query`, update the
message in place via `editMessageText` so the chat doesn't get cluttered
with both the question and a separate confirmation message.

To add your own button-driven flow (e.g. "Which service?" with options for
Figma-to-code / automation / AI features), copy the `/budget` block in
`worker.js` and the corresponding `if (data.startsWith("budget:"))` handler
in `handleCallbackQuery` — same shape, new option list.
