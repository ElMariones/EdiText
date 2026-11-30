export interface Stats {
  lines: number;
  words: number;
  chars: number;
}

/**
 * Live document statistics.
 * - Lines: newline-separated segments; an empty document has 0 lines.
 * - Words: whitespace-delimited runs, so extra spaces never create fake words.
 * - Characters: exact length, spaces and punctuation included.
 */
export function getStats(text: string): Stats {
  return {
    lines: text === "" ? 0 : text.split("\n").length,
    words: countWords(text),
    chars: text.length,
  };
}

function countWords(text: string): number {
  const trimmed = text.trim();
  if (trimmed === "") return 0;
  return trimmed.split(/\s+/).length; // split collapses all whitespace runs
}

/** Estimated reading time in whole minutes (~230 wpm); 0 for empty text. */
export function readingMinutes(words: number): number {
  if (words <= 0) return 0;
  return Math.max(1, Math.round(words / 230));
}

/** 1-based line and column of a caret offset. */
export function caretPosition(text: string, offset: number): { line: number; col: number } {
  const before = text.slice(0, Math.max(0, Math.min(offset, text.length)));
  const lastNl = before.lastIndexOf("\n");
  let line = 1;
  for (let i = 0; i < before.length; i++) if (before.charCodeAt(i) === 10) line++;
  return { line, col: before.length - lastNl };
}
