/**
 * CHG-006a: nothing invented. A Block A draft may not state a number that was never said.
 * The check lives in code, like the spelling guard: digits, percentages and the words
 * hundred, thousand, million and billion are only allowed when they appear in the trigger
 * or the cards. Small number words ("one", "two") are always allowed.
 */

const DIGITS = /\d+(?:[.,]\d+)*/g;
const BIG_WORDS = /\b(hundreds?|thousands?|millions?|billions?)\b/gi;

/** The numbers and big number words in `text` that do not appear in `said`. */
export function unsaidNumbers(text: string, said: string): string[] {
  const saidDigits = new Set((said.match(DIGITS) ?? []).map(normalize));
  const saidWords = new Set((said.match(BIG_WORDS) ?? []).map(wordRoot));
  const found: string[] = [];
  for (const n of text.match(DIGITS) ?? []) {
    if (!saidDigits.has(normalize(n))) found.push(n);
  }
  for (const w of text.match(BIG_WORDS) ?? []) {
    if (!saidWords.has(wordRoot(w))) found.push(w);
  }
  return found;
}

/** "1,000" and "1000" are the same number; "2.5" keeps its decimal part. */
function normalize(n: string): string {
  return n.replace(/,(?=\d{3}\b)/g, "").replace(/,/g, ".");
}

function wordRoot(w: string): string {
  return w.toLowerCase().replace(/s$/, "");
}
