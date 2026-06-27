// Pushes the local knowledge.txt file straight into the bot's KV namespace,
// so you can edit the file locally (no Telegram message-length limits,
// proper editor, version control) and apply it with one command.
//
// Usage: npm run push-knowledge
//
// This shells out to wrangler because it already handles auth via your
// `wrangler login` session — simplest path, no extra API token to manage.

import { execSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";

const content = readFileSync(new URL("../knowledge.txt", import.meta.url), "utf-8");
const tmpFile = "/tmp/knowledge-push.txt";
writeFileSync(tmpFile, content);

const namespaceBinding = "BOT_KV";
const key = "knowledge:current";

console.log("Pushing knowledge.txt to KV (remote)...");
execSync(`npx wrangler kv key put --binding=${namespaceBinding} "${key}" --path="${tmpFile}" --remote`, {
  stdio: "inherit",
});
console.log("Done. The bot will use this content on the next message — no redeploy needed.");
