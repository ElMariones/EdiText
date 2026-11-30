import { toOneLiner } from "./src/convert.ts";
import { countSourceLines } from "./src/convert.ts";
import { getStats, readingMinutes, caretPosition } from "./src/stats.ts";
import { sortLines, dedupeLines, trimTrailing, removeEmptyLines, titleCase } from "./src/transforms.ts";
import { fuzzyScore } from "./src/fuzzy.ts";
import { mergeDocs, parseBackup, serializeBackup, normalizeDoc, parseDocStore } from "./src/storage.ts";

let failures = 0;

function check(label: string, actual: unknown, expected: unknown): void {
  const ok = JSON.stringify(actual) === JSON.stringify(expected);
  if (!ok) failures++;
  console.log(`${ok ? "PASS" : "FAIL"} ${label}${ok ? "" : ` → got ${JSON.stringify(actual)}, want ${JSON.stringify(expected)}`}`);
}

// --- One-liner conversion ---
check("basic join", toOneLiner("This is line one.\nThis is line two.\nThis is line three."), "This is line one. This is line two. This is line three.");
check("no concatenation", toOneLiner("Hello\nworld"), "Hello world");
check("CRLF", toOneLiner("Hello\r\nworld"), "Hello world");
check("CR only", toOneLiner("Hello\rworld"), "Hello world");
check("blank lines collapse", toOneLiner("Hello\n\n\n\nWorld"), "Hello World");
check("mixed whitespace around newlines", toOneLiner("Hello \n \n  world"), "Hello world");
check("leading/trailing trimmed", toOneLiner("\n\n Hello world \n\n"), "Hello world");
check("tabs around breaks", toOneLiner("a\t\n\tb"), "a b");
check("empty input", toOneLiner(""), "");
check("only newlines", toOneLiner("\n\n\r\n\r"), "");
check("internal double spaces normalized", toOneLiner("a\nb  c\nd"), "a b c d");
check("preserves case/punctuation", toOneLiner("The QUICK brown fox!\nJumps over."), "The QUICK brown fox! Jumps over.");

// --- Stats ---
check("empty stats", getStats(""), { lines: 0, words: 0, chars: 0 });
check("single word", getStats("hello"), { lines: 1, words: 1, chars: 5 });
check("two lines", getStats("one\ntwo"), { lines: 2, words: 2, chars: 7 });
check("multiple spaces no fake words", getStats("a   b\t\tc"), { lines: 1, words: 3, chars: 8 });
check("trailing newline counts as line", getStats("x\n"), { lines: 2, words: 1, chars: 2 });
check("chars include spaces", getStats("a b c"), { lines: 1, words: 3, chars: 5 });

// --- One-liner options ---
check("comma separator", toOneLiner("a\nb\n\nc", { separator: ", " }), "a, b, c");
check("strip bullets", toOneLiner("- one\n* two\n• three\n1. four\n2) five", { stripBullets: true }), "one two three four five");
check("bullets kept by default", toOneLiner("- one\n- two"), "- one - two");
check("hyphenated word not stripped", toOneLiner("well-known\nfact", { stripBullets: true }), "well-known fact");
check("source line count", countSourceLines("a\n\nb\r\nc\n"), 3);
check("source line count empty", countSourceLines("  \n "), 0);

// --- Reading time & caret ---
check("reading 0", readingMinutes(0), 0);
check("reading min 1", readingMinutes(20), 1);
check("reading 460 words", readingMinutes(460), 2);
check("caret start", caretPosition("ab\ncd", 0), { line: 1, col: 1 });
check("caret line 2", caretPosition("ab\ncd", 4), { line: 2, col: 2 });

// --- Transforms ---
check("sort lines", sortLines("b\nA\nc"), "A\nb\nc");
check("sort numeric", sortLines("item 10\nitem 2"), "item 2\nitem 10");
check("dedupe keeps blanks", dedupeLines("a\na\n\nb\n\na"), "a\n\nb\n");
check("trim trailing", trimTrailing("a  \nb\t"), "a\nb");
check("remove empty", removeEmptyLines("a\n\n  \nb"), "a\nb");
check("title case", titleCase("hello WORLD it's"), "Hello World It's");

// --- Fuzzy ---
check("fuzzy no match", fuzzyScore("xyz", "New document"), -1);
check("fuzzy subsequence", fuzzyScore("nd", "New document") > 0, true);
check("fuzzy substring beats scattered", fuzzyScore("save", "Save as .txt") > fuzzyScore("save", "Show all versions"), true);

// --- Storage / backup ---
const A = { id: "a", name: null, text: "alpha", updatedAt: 10 };
const B = { id: "b", name: "b.txt", text: "beta", updatedAt: 10 };
check("normalize fills defaults", normalizeDoc({ id: "x", text: "t" }), { id: "x", name: null, text: "t", updatedAt: 0 });
check("normalize rejects bad", normalizeDoc({ id: 1, text: "t" }), null);
check("parse store falls back activeId", parseDocStore(JSON.stringify({ activeId: "zz", docs: [A] }))?.activeId, "a");
check("backup roundtrip", parseBackup(serializeBackup([A, B])), [A, B]);
check("backup rejects junk", parseBackup("not json"), null);
const m1 = mergeDocs([A], [B]);
check("merge adds new", [m1.added, m1.docs.length], [1, 2]);
const m2 = mergeDocs([A], [{ ...A, text: "alpha2", updatedAt: 20 }]);
check("merge newer wins", [m2.updated, m2.docs[0]!.text], [1, "alpha2"]);
const m3 = mergeDocs([{ ...A, updatedAt: 30 }], [{ ...A, text: "older", updatedAt: 5 }], () => "new-id");
check("merge older kept as copy", [m3.docs.length, m3.docs[1]!.id, m3.docs[1]!.text], [2, "new-id", "older"]);
check("merge identical noop", mergeDocs([A], [A]).docs.length, 1);

if (failures > 0) {
  console.error(`\n${failures} test(s) failed`);
  process.exit(1);
}
console.log("\nAll tests passed");
