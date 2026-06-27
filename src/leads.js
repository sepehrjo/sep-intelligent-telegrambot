// Same regex-heuristic approach as the website's useChatbot.ts runHeuristics().
// Works on whatever language the text happens to be in for budget detection
// (digits are digits), but name/company extraction is English-pattern based —
// see note in README about extending this for Persian/Armenian name patterns.

export function extractLeadFields(text) {
  const updates = {};

  if (/[$]|\b(budget|under|over|dollars|usd)\b/i.test(text)) {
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

  const nameMatch = text.match(/\b(?:my name is|i am|i'm)\s+([A-Z][a-z]+(?:\s+[A-Z][a-z]+)*)/i);
  if (nameMatch?.[1]) updates.name = nameMatch[1];

  const compMatch = text.match(/\b(?:at|for|from|company is|agency is)\s+([A-Z][a-zA-Z0-9_]+(?:\s+[A-Z][a-zA-Z0-9_]+)*)/i);
  if (compMatch?.[1] && !["The", "My", "Our", "A", "An"].includes(compMatch[1].trim())) {
    updates.company = compMatch[1].trim();
  }

  return updates;
}

export function detectLanguage(text) {
  if (/[\u0600-\u06FF]/.test(text)) return "fa"; // Persian/Arabic script
  if (/[\u0531-\u058F]/.test(text)) return "hy"; // Armenian script
  if (/[\u0400-\u04FF]/.test(text)) return "ru"; // Cyrillic
  return "en";
}
