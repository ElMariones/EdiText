/**
 * Text → One-Liner conversion.
 *
 * Mechanical transformation only:
 * - normalize every newline style (\r\n, \r, \n)
 * - turn line separators into the chosen separator (default: one space)
 * - collapse blank-line runs and the spacing around them
 * - trim the edges; never change casing, wording or spelling
 */
export interface OneLinerOptions {
  /** Text placed between joined lines. Default: a single space. */
  separator?: string;
  /** Remove leading list markers ("- ", "* ", "• ", "1. ", "2) ") from each line. */
  stripBullets?: boolean;
}

const BULLET = /^(?:[-*•+–]|\d+[.)])\s+/;

export function toOneLiner(input: string, opts: OneLinerOptions = {}): string {
  const separator = opts.separator ?? " ";
  const lines = input
    .replace(/\r\n?/g, "\n")
    .split("\n")
    .map((line) => {
      let l = line.trim();
      if (opts.stripBullets) l = l.replace(BULLET, "");
      return l.replace(/ {2,}/g, " ");
    })
    .filter((l) => l !== "");
  return lines.join(separator).trim();
}

/** Number of non-empty source lines — used for the "12 lines → 1" meta. */
export function countSourceLines(input: string): number {
  if (input.trim() === "") return 0;
  return input.split(/\r\n?|\n/).filter((l) => l.trim() !== "").length;
}
