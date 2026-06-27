// Run once after deploying: node scripts/set-webhook.js
// Reads TELEGRAM_BOT_TOKEN, WORKER_URL, WEBHOOK_SECRET from env vars you
// export in your shell before running (see README for exact commands).

const token = process.env.TELEGRAM_BOT_TOKEN;
const workerUrl = process.env.WORKER_URL; // e.g. https://portfolio-telegram-bot.YOURSUBDOMAIN.workers.dev
const secret = process.env.WEBHOOK_SECRET;

if (!token || !workerUrl || !secret) {
  console.error("Missing env vars. Required: TELEGRAM_BOT_TOKEN, WORKER_URL, WEBHOOK_SECRET");
  process.exit(1);
}

const res = await fetch(`https://api.telegram.org/bot${token}/setWebhook`, {
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify({ url: workerUrl, secret_token: secret }),
});
const data = await res.json();
console.log(data);
