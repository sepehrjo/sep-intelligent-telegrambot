// Regex-heuristic lead capture. Budget detection works regardless of
// language (digits are digits); name/company extraction is pattern-based
// for English and Persian common phrasings.

export function extractLeadFields(text) {
  const updates = {};

  if (/[$]|\b(budget|under|over|dollars|usd)\b/i.test(text) || /قیمت|بودجه|هزینه|تومان|دلار/.test(text)) {
    if (/\bunder\s*\$?\s*100\b/i.test(text)) updates.budget = "under_100";
    else if (/\bover\s*\$?\s*1000\b/i.test(text)) updates.budget = "over_1000";
    else {
      const numMatch = text.match(/(\d{1,3}(?:,\d{3})?(?:\.\d+)?)(k?)/i);
      if (numMatch) {
        let n = parseFloat(numMatch[1].replace(/,/g, ""));
        if (numMatch[2]?.toLowerCase() === "k") n *= 1000;
        if (n < 100) updates.budget = "under_100";
        else if (n < 300) updates.budget = "100_300";
        else if (n < 500) updates.budget = "300_500";
        else if (n < 1000) updates.budget = "500_1000";
        else updates.budget = "over_1000";
      }
    }
  }

  // English "my name is X" / "I'm X"
  const nameMatchEn = text.match(/\b(?:my name is|i am|i'm)\s+([A-Z][a-z]+(?:\s+[A-Z][a-z]+)*)/i);
  if (nameMatchEn?.[1]) updates.name = nameMatchEn[1];

  // Persian "اسمم X است" / "من X هستم"
  const nameMatchFa = text.match(/(?:اسمم|اسم من|من)\s+([آ-یئءؤا-ی]+)\s*(?:هستم|است)/);
  if (!updates.name && nameMatchFa?.[1]) updates.name = nameMatchFa[1];

  const compMatchEn = text.match(/\b(?:at|for|from|company is|agency is)\s+([A-Z][a-zA-Z0-9_]+(?:\s+[A-Z][a-zA-Z0-9_]+)*)/i);
  if (compMatchEn?.[1] && !["The", "My", "Our", "A", "An"].includes(compMatchEn[1].trim())) {
    updates.company = compMatchEn[1].trim();
  }

  return updates;
}

// Restricted to the two languages this bot actually supports.
// Persian script -> "fa". Everything else (including ambiguous/short text,
// Latin script, or any other script) -> "en" as the structural default;
// the actual Persian-vs-English REPLY default is handled by Gemini via the
// knowledge.txt language rule, not here. This function is only used for
// lead-record bookkeeping (which language the lead conversed in).
export function detectLanguage(text) {
  if (/[\u0600-\u06FF]/.test(text)) return "fa"; // Persian/Arabic script
  return "en";
}
