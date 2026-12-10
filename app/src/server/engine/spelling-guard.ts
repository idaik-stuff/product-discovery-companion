/**
 * CHG-004 safety check: accepts a corrected text only if it differs from the typed text by
 * spelling alone. Runs in code, whatever the model returned.
 *
 * Allowed per word: small letter-level changes (accents, case, doubled/missing/swapped
 * letters, apostrophes), and splitting one word into two or joining two into one
 * ("alado" → "al lado"). Rejected: added, removed or reordered words, changed numbers,
 * or any word changed beyond a few letters.
 */
export function isSpellingOnlyChange(typed: string, corrected: string): boolean {
  if (typed === corrected) return true;
  if (corrected.trim().length === 0) return false;
  if (digits(typed) !== digits(corrected)) return false;

  const a = words(typed);
  const b = words(corrected);
  if (a.length === 0 || b.length === 0) return a.length === b.length;

  // Word alignment: equal, similar (1:1), split (1:2) or join (2:1). No inserts or deletes.
  const n = a.length;
  const m = b.length;
  const ok: boolean[][] = Array.from({ length: n + 1 }, () => new Array<boolean>(m + 1).fill(false));
  ok[0]![0] = true;
  for (let i = 0; i <= n; i++) {
    for (let j = 0; j <= m; j++) {
      if (!ok[i]![j]) continue;
      if (i < n && j < m && similar(a[i]!, b[j]!)) ok[i + 1]![j + 1] = true;
      // A split or join may differ by at most one letter, so a dropped or added word can't hide in it.
      if (i < n && j + 1 < m && distance(a[i]!, b[j]! + b[j + 1]!) <= 1) ok[i + 1]![j + 2] = true;
      if (i + 1 < n && j < m && distance(a[i]! + a[i + 1]!, b[j]!) <= 1) ok[i + 2]![j + 1] = true;
    }
  }
  return ok[n]![m]!;
}

function words(text: string): string[] {
  return text
    .split(/\s+/)
    .map(normalize)
    .filter((w) => w.length > 0);
}

/** Lowercase and drop punctuation, keeping letters (with accents), digits and apostrophes. */
function normalize(word: string): string {
  return word.toLowerCase().replace(/[^\p{L}\p{N}'’]/gu, "").replace(/’/g, "'");
}

function digits(text: string): string {
  return (text.match(/\d+/g) ?? []).join(",");
}

function similar(x: string, y: string): boolean {
  if (x === y) return true;
  const longest = Math.max(x.length, y.length);
  const allowed = longest <= 4 ? 1 : longest <= 8 ? 2 : 3;
  return distance(x, y) <= allowed;
}

/** Damerau–Levenshtein (optimal string alignment): a swap of two letters counts as one. */
function distance(x: string, y: string): number {
  const d: number[][] = Array.from({ length: x.length + 1 }, (_, i) => Array.from({ length: y.length + 1 }, (_, j) => (i === 0 ? j : j === 0 ? i : 0)));
  for (let i = 1; i <= x.length; i++) {
    for (let j = 1; j <= y.length; j++) {
      const cost = x[i - 1] === y[j - 1] ? 0 : 1;
      let v = Math.min(d[i - 1]![j]! + 1, d[i]![j - 1]! + 1, d[i - 1]![j - 1]! + cost);
      if (i > 1 && j > 1 && x[i - 1] === y[j - 2] && x[i - 2] === y[j - 1]) v = Math.min(v, d[i - 2]![j - 2]! + 1);
      d[i]![j] = v;
    }
  }
  return d[x.length]![y.length]!;
}

/**
 * CHG-027 safety check for a grammar suggestion: accepts it only if it fixes grammar without
 * changing what the text says. Compared word by word with the text as stored (spelling-level
 * differences count as the same word):
 * - numbers are the same;
 * - at most three words are added, removed, changed or moved;
 * - every word added or removed is a short function word, and a changed word stays in its own
 *   family (an auxiliary for an auxiliary, "me" for "I"…). Negations, modals and content words
 *   are never added, removed or changed; a word may be moved.
 */
export function isGrammarOnlyChange(text: string, suggestion: string): boolean {
  if (suggestion.trim().length === 0) return false;
  if (digits(text) !== digits(suggestion)) return false;
  const a = words(text);
  const b = words(suggestion);
  if (a.length === 0 || b.length === 0) return false;

  // Minimal word alignment: same (spelling-level) word = 0, an allowed change = 1, add or remove = 1.
  const n = a.length;
  const m = b.length;
  const INF = Number.MAX_SAFE_INTEGER;
  const cost: number[][] = Array.from({ length: n + 1 }, () => new Array<number>(m + 1).fill(INF));
  cost[0]![0] = 0;
  for (let i = 0; i <= n; i++) {
    for (let j = 0; j <= m; j++) {
      const c = cost[i]![j]!;
      if (c === INF) continue;
      if (i < n) cost[i + 1]![j] = Math.min(cost[i + 1]![j]!, c + 1);
      if (j < m) cost[i]![j + 1] = Math.min(cost[i]![j + 1]!, c + 1);
      if (i < n && j < m) {
        const step = sameWord(a[i]!, b[j]!) ? 0 : sameFamily(a[i]!, b[j]!) || inflected(a[i]!, b[j]!) ? 1 : INF;
        if (step !== INF) cost[i + 1]![j + 1] = Math.min(cost[i + 1]![j + 1]!, c + step);
      }
    }
  }
  if (cost[n]![m] === INF) return false;

  // Walk back to list the words removed and added.
  const removed: string[] = [];
  const added: string[] = [];
  let changed = 0;
  let i = n;
  let j = m;
  while (i > 0 || j > 0) {
    const c = cost[i]![j]!;
    if (i > 0 && j > 0) {
      const step = sameWord(a[i - 1]!, b[j - 1]!) ? 0 : sameFamily(a[i - 1]!, b[j - 1]!) || inflected(a[i - 1]!, b[j - 1]!) ? 1 : INF;
      if (step !== INF && cost[i - 1]![j - 1]! + step === c) {
        changed += step;
        i--;
        j--;
        continue;
      }
    }
    if (i > 0 && cost[i - 1]![j]! + 1 === c) {
      removed.push(a[--i]!);
      continue;
    }
    added.push(b[--j]!);
  }

  // A word removed in one place and added in another was moved: allowed, whatever the word.
  let moved = 0;
  for (let k = removed.length - 1; k >= 0; k--) {
    const at = added.findIndex((w) => sameWord(w, removed[k]!));
    if (at !== -1) {
      added.splice(at, 1);
      removed.splice(k, 1);
      moved++;
    }
  }
  if (![...removed, ...added].every(isFunctionWord)) return false;
  // A word removed and another added in its place is a swap in disguise: only within a family.
  const other = (w: string) => FAMILIES.other!.includes(w);
  if (removed.some(other) && added.some(other)) return false;
  const person = (w: string) => PERSONS.findIndex((p) => p.includes(w));
  if (removed.some((r) => person(r) !== -1 && added.some((x) => person(x) !== -1 && person(x) !== person(r)))) return false;
  return changed + removed.length + added.length + moved <= 3;
}

/**
 * Short function words that a grammar fix may add, remove or swap, by family. A word may only be
 * swapped for another of its family (and pronouns only for a form of the same person). Negations,
 * modals and content words are not here, so they never change.
 */
const FAMILIES: Record<string, readonly string[]> = {
  aux: ["is", "are", "was", "were", "be", "been", "being", "am", "do", "does", "did", "have", "has", "had", "it's", "there's", "es", "son", "está", "están", "era", "eran", "fue", "fueron", "ser", "estar", "hay", "ha", "han", "he", "has", "había", "habían"],
  det: ["a", "an", "the", "this", "that", "these", "those", "any", "some", "el", "la", "los", "las", "un", "una", "unos", "unas", "lo", "al", "del", "este", "esta", "estos", "estas", "ese", "esa", "esos", "esas", "algún", "alguna", "alguno", "algunos", "algunas"],
  prep: ["to", "of", "in", "on", "at", "for", "with", "by", "from", "about", "into", "a", "de", "en", "con", "por", "para", "sobre", "desde", "hasta", "entre"],
  // Added or removed only.
  other: ["there", "here", "what", "which", "who", "whom", "whose", "when", "where", "why", "how", "and", "or", "but", "if", "so", "than", "then", "as", "that", "qué", "que", "quién", "quien", "cuál", "cual", "cómo", "como", "cuándo", "cuando", "dónde", "donde", "y", "e", "o", "u", "pero", "si"],
};
const SWAPPABLE = ["aux", "det", "prep"] as const;
const PERSONS: readonly (readonly string[])[] = [
  ["i", "me", "my", "i'm"],
  ["you", "your", "you're"],
  ["he", "him", "his"],
  ["she", "her"],
  ["it", "its"],
  ["we", "us", "our", "we're"],
  ["they", "them", "their", "they're"],
  ["me", "mi", "mis"],
  ["te", "tu", "tus"],
  ["nos", "nuestro", "nuestra", "nuestros", "nuestras"],
  ["le", "les", "se", "su", "sus"],
];

/**
 * The same word for a grammar fix: a spelling slip of a content word ("teh" / "the"). Two different
 * function words ("he" / "she") or a negation against a non-negation ("no" / "now") never are.
 */
function sameWord(x: string, y: string): boolean {
  if (x === y || plain(x) === plain(y)) return true;
  if (!similar(x, y)) return false;
  if (isFunctionWord(x) && isFunctionWord(y)) return false;
  return NEGATIONS.includes(x) === NEGATIONS.includes(y);
}

/** Without accents: "cuándo" and "cuando" are the same word for a grammar fix. */
function plain(w: string): string {
  return w.normalize("NFD").replace(/\p{M}/gu, "");
}

const NEGATIONS: readonly string[] = ["no", "not", "never", "nor", "none", "nothing", "nobody", "don't", "doesn't", "didn't", "isn't", "aren't", "wasn't", "weren't", "won't", "can't", "cannot", "couldn't", "shouldn't", "wouldn't", "haven't", "hasn't", "nunca", "ni", "tampoco", "nada", "nadie", "ningún", "ninguna", "ninguno"];

/** The same word with another grammatical ending ("go" / "goes", "park" / "parked", "aparca" / "aparcan"). */
function inflected(x: string, y: string): boolean {
  const [short, long] = x.length <= y.length ? [x, y] : [y, x];
  if (short.length < 2 || !long.startsWith(short.replace(/e$/, ""))) return false;
  const ending = long.slice(short.replace(/e$/, "").length);
  return ["s", "es", "ed", "d", "ing", "n", "mos", "ron", "ba", "ban"].includes(ending) || (ending === "" && short !== long);
}

function isFunctionWord(w: string): boolean {
  return Object.values(FAMILIES).some((f) => f.includes(w)) || PERSONS.some((p) => p.includes(w));
}

function sameFamily(x: string, y: string): boolean {
  if (SWAPPABLE.some((f) => FAMILIES[f]!.includes(x) && FAMILIES[f]!.includes(y))) return true;
  return PERSONS.some((p) => p.includes(x) && p.includes(y));
}
