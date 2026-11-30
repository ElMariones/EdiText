/**
 * Pure line/text transforms, exposed through the command palette.
 * Each one works on a whole string (the selection, or the full document).
 */
export type Transform = (text: string) => string;

const lines = (t: string): string[] => t.split("\n");

export const sortLines: Transform = (t) =>
  lines(t)
    .slice()
    .sort((a, b) => a.localeCompare(b, undefined, { sensitivity: "base", numeric: true }))
    .join("\n");

export const dedupeLines: Transform = (t) => {
  const seen = new Set<string>();
  return lines(t)
    .filter((l) => {
      if (l.trim() === "") return true; // keep paragraph spacing
      if (seen.has(l)) return false;
      seen.add(l);
      return true;
    })
    .join("\n");
};

export const trimTrailing: Transform = (t) => lines(t).map((l) => l.replace(/[ \t]+$/, "")).join("\n");

export const removeEmptyLines: Transform = (t) => lines(t).filter((l) => l.trim() !== "").join("\n");

export const upperCase: Transform = (t) => t.toUpperCase();
export const lowerCase: Transform = (t) => t.toLowerCase();

export const titleCase: Transform = (t) =>
  t.replace(/\p{L}[\p{L}'’]*/gu, (w) => w.charAt(0).toUpperCase() + w.slice(1).toLowerCase());
