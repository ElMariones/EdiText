export interface Doc {
  id: string;
  name: string | null;
  text: string;
  updatedAt: number;
}

export interface DocStore {
  activeId: string;
  docs: Doc[];
}

export const DOCS_KEY = "editext.docs.v1";
const DRAFT_KEY = "editext.draft.v1";
const CORRUPT_PREFIX = "editext.docs.v1.corrupt-";

function store(): Storage | null {
  try {
    return window.localStorage;
  } catch {
    // Safari private mode or blocked storage — persistence silently off.
    return null;
  }
}

export function storageAvailable(): boolean {
  const s = store();
  if (!s) return false;
  try {
    s.setItem("editext.probe", "1");
    s.removeItem("editext.probe");
    return true;
  } catch {
    return false;
  }
}

export function uid(): string {
  try {
    if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
      return crypto.randomUUID();
    }
  } catch {
    /* noop */
  }
  return Date.now().toString(36) + Math.random().toString(36).slice(2);
}

/** Persist the document set. Returns false when the write did not happen (quota, blocked storage). */
export function saveDocs(st: DocStore): boolean {
  const s = store();
  if (!s) return false;
  try {
    s.setItem(DOCS_KEY, JSON.stringify(st));
    return true;
  } catch {
    return false;
  }
}

/** Coerce an unknown value into a valid Doc, or null when it is unusable. */
export function normalizeDoc(d: unknown): Doc | null {
  if (!d || typeof d !== "object") return null;
  const o = d as Record<string, unknown>;
  if (typeof o.id !== "string" || typeof o.text !== "string") return null;
  return {
    id: o.id,
    name: typeof o.name === "string" && o.name.trim() !== "" ? o.name : null,
    text: o.text,
    updatedAt: typeof o.updatedAt === "number" && Number.isFinite(o.updatedAt) ? o.updatedAt : 0,
  };
}

/** Parse a stored/imported document payload into a clean DocStore (or null). */
export function parseDocStore(raw: string): DocStore | null {
  const parsed = JSON.parse(raw) as Partial<DocStore> | null;
  const docs = Array.isArray(parsed?.docs)
    ? parsed!.docs.map(normalizeDoc).filter((d): d is Doc => d !== null)
    : [];
  if (docs.length === 0) return null;
  const activeId = docs.some((d) => d.id === parsed!.activeId) ? (parsed!.activeId as string) : docs[0]!.id;
  return { activeId, docs };
}

/** Load the persisted document set, migrating the legacy single-draft format. */
export function loadDocs(): DocStore | null {
  const s = store();
  if (!s) return null;
  try {
    const raw = s.getItem(DOCS_KEY);
    if (raw) {
      let st: DocStore | null = null;
      try {
        st = parseDocStore(raw);
      } catch {
        st = null;
      }
      if (st) return st;
      // Unreadable store: keep the raw text aside before anything overwrites it.
      try {
        s.setItem(CORRUPT_PREFIX + Date.now(), raw);
      } catch {
        /* best effort */
      }
    }

    // Legacy single-draft format from earlier versions.
    const draft = s.getItem(DRAFT_KEY);
    if (draft) {
      try {
        const parsed = JSON.parse(draft) as Partial<{ name: string; text: string }>;
        if (typeof parsed.text === "string") {
          const doc: Doc = {
            id: uid(),
            name: typeof parsed.name === "string" ? parsed.name : null,
            text: parsed.text,
            updatedAt: Date.now(),
          };
          const st: DocStore = { activeId: doc.id, docs: [doc] };
          // Only drop the legacy draft once the new format is safely written.
          if (saveDocs(st)) s.removeItem(DRAFT_KEY);
          return st;
        }
      } catch {
        /* fall through */
      }
    }
  } catch {
    /* noop */
  }
  return null;
}

/* ------------------------------------------------------------------ */
/* Backups                                                             */
/* ------------------------------------------------------------------ */

export const BACKUP_FORMAT = "editext-backup";

export function serializeBackup(docs: Doc[], now = Date.now()): string {
  return JSON.stringify({ format: BACKUP_FORMAT, version: 1, exportedAt: now, docs }, null, 2);
}

/** Read a backup file. Accepts the backup format or a raw DocStore. */
export function parseBackup(raw: string): Doc[] | null {
  try {
    const parsed = JSON.parse(raw) as { format?: unknown; docs?: unknown };
    if (!parsed || !Array.isArray(parsed.docs)) return null;
    const docs = parsed.docs.map(normalizeDoc).filter((d): d is Doc => d !== null);
    return docs.length > 0 ? docs : null;
  } catch {
    return null;
  }
}

export interface MergeResult {
  docs: Doc[];
  added: number;
  updated: number;
}

/**
 * Merge incoming docs into local ones by id. Never discards text:
 * - unknown id → added
 * - same id, same text → kept
 * - same id, incoming newer → incoming wins
 * - same id, local newer but text differs → incoming is kept as a copy
 */
export function mergeDocs(local: Doc[], incoming: Doc[], makeId: () => string = uid): MergeResult {
  const out = local.map((d) => ({ ...d }));
  const byId = new Map(out.map((d) => [d.id, d]));
  let added = 0;
  let updated = 0;
  for (const inc of incoming) {
    const cur = byId.get(inc.id);
    if (!cur) {
      const copy = { ...inc };
      out.push(copy);
      byId.set(copy.id, copy);
      added++;
    } else if (cur.text === inc.text) {
      continue;
    } else if (inc.updatedAt > cur.updatedAt) {
      cur.text = inc.text;
      cur.name = inc.name;
      cur.updatedAt = inc.updatedAt;
      updated++;
    } else {
      const base = inc.name ?? (inc.text.split("\n")[0]!.trim() || "Untitled");
      out.push({ ...inc, id: makeId(), name: `${base} (imported copy)` });
      added++;
    }
  }
  return { docs: out, added, updated };
}
