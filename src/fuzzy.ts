/**
 * Tiny subsequence fuzzy matcher for the command palette.
 * Returns -1 when `query` is not a subsequence of `text`; otherwise a score
 * where higher is better (consecutive runs, word starts and prefixes win).
 */
export function fuzzyScore(query: string, text: string): number {
  const q = query.trim().toLowerCase();
  if (q === "") return 0;
  const t = text.toLowerCase();
  if (t.includes(q)) return 1000 - t.indexOf(q) * 2 + (t.startsWith(q) ? 200 : 0);
  let score = 0;
  let ti = 0;
  let run = 0;
  for (const ch of q) {
    if (ch === " ") continue;
    const found = t.indexOf(ch, ti);
    if (found === -1) return -1;
    const wordStart = found === 0 || /[\s\-_/.]/.test(t[found - 1]!);
    run = found === ti ? run + 1 : 0;
    score += 10 + run * 6 + (wordStart ? 12 : 0) - Math.min(found - ti, 8);
    ti = found + 1;
  }
  return score;
}
