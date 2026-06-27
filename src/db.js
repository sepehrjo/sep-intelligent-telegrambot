// D1 helpers. chat_id is the permanent key (Telegram never recycles it),
// which fixes the portfolio site's broken random-session-per-request issue.

export async function saveMessage(db, chatId, role, content) {
  await db
    .prepare("INSERT INTO messages (chat_id, role, content, created_at) VALUES (?, ?, ?, ?)")
    .bind(chatId, role, content, Date.now())
    .run();
}

export async function getHistory(db, chatId, limit = 20) {
  const { results } = await db
    .prepare("SELECT role, content FROM messages WHERE chat_id = ? ORDER BY created_at DESC LIMIT ?")
    .bind(chatId, limit)
    .all();
  return results.reverse().map((m) => ({
    role: m.role === "assistant" ? "model" : "user",
    parts: [{ text: m.content }],
  }));
}

export async function clearHistory(db, chatId) {
  await db.prepare("DELETE FROM messages WHERE chat_id = ?").bind(chatId).run();
}

export async function getLead(db, chatId) {
  return db.prepare("SELECT * FROM leads WHERE chat_id = ?").bind(chatId).first();
}

export async function upsertLead(db, chatId, fields) {
  const existing = await getLead(db, chatId);
  const now = Date.now();
  if (!existing) {
    await db
      .prepare(
        `INSERT INTO leads (chat_id, username, name, company, project, budget, language, notified, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, 0, ?, ?)`
      )
      .bind(
        chatId,
        fields.username ?? null,
        fields.name ?? null,
        fields.company ?? null,
        fields.project ?? null,
        fields.budget ?? null,
        fields.language ?? null,
        now,
        now
      )
      .run();
    return;
  }
  const merged = { ...existing, ...fields };
  await db
    .prepare(
      `UPDATE leads SET username=?, name=?, company=?, project=?, budget=?, language=?, updated_at=?
       WHERE chat_id=?`
    )
    .bind(
      merged.username ?? null,
      merged.name ?? null,
      merged.company ?? null,
      merged.project ?? null,
      merged.budget ?? null,
      merged.language ?? null,
      now,
      chatId
    )
    .run();
}

export async function markNotified(db, chatId) {
  await db.prepare("UPDATE leads SET notified = 1 WHERE chat_id = ?").bind(chatId).run();
}

export async function setLanguagePref(db, chatId, lang) {
  // Ensure a row exists first (a user might /language before their first chat message).
  const existing = await getLead(db, chatId);
  if (!existing) {
    const now = Date.now();
    await db
      .prepare(
        `INSERT INTO leads (chat_id, language, language_pref, notified, created_at, updated_at)
         VALUES (?, ?, ?, 0, ?, ?)`
      )
      .bind(chatId, lang, lang, now, now)
      .run();
    return;
  }
  await db.prepare("UPDATE leads SET language_pref = ?, updated_at = ? WHERE chat_id = ?").bind(lang, Date.now(), chatId).run();
}

export async function getLanguagePref(db, chatId) {
  const lead = await getLead(db, chatId);
  return lead?.language_pref ?? null;
}
