import "./style.css";
import { icons, injectIcons } from "./icons";
import { countSourceLines, toOneLiner, type OneLinerOptions } from "./convert";
import { caretPosition, getStats, readingMinutes } from "./stats";
import {
  DOCS_KEY,
  type Doc,
  loadDocs,
  mergeDocs,
  parseBackup,
  parseDocStore,
  saveDocs,
  serializeBackup,
  storageAvailable,
  uid,
} from "./storage";
import * as T from "./transforms";
import { Palette, type PaletteItem } from "./palette";

/* ------------------------------------------------------------------ */
/* Helpers                                                             */
/* ------------------------------------------------------------------ */

function byId<T extends HTMLElement>(id: string): T {
  const el = document.getElementById(id);
  if (!el) throw new Error(`Missing #${id}`);
  return el as T;
}

function plural(n: number, word: string): string {
  return `${n.toLocaleString()} ${word}${n === 1 ? "" : "s"}`;
}

function readPref<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    if (raw) return { ...fallback, ...(JSON.parse(raw) as Partial<T>) };
  } catch {
    /* noop */
  }
  return fallback;
}

function writePref(key: string, value: unknown): void {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    /* storage unavailable — preference applies for this session only */
  }
}

const isMac = /Mac|iPhone|iPad|iPod/.test(navigator.platform || navigator.userAgent);
/** Render a shortcut like "⌘⇧L" as "Ctrl+Shift+L" on non-Apple platforms. */
function kbd(s: string): string {
  if (isMac) return s;
  return s.replace("⌘", "Ctrl+").replace("⇧", "Shift+").replace("⌥", "Alt+");
}

/* ------------------------------------------------------------------ */
/* Element refs                                                        */
/* ------------------------------------------------------------------ */

const root = document.documentElement;
const editor = byId<HTMLTextAreaElement>("editor");
const fileNameEl = byId<HTMLSpanElement>("file-name");
const statsEl = byId<HTMLSpanElement>("stats");
const statPosEl = byId<HTMLSpanElement>("stat-pos");
const saveStatusEl = byId<HTMLButtonElement>("save-status");
const saveTextEl = byId<HTMLSpanElement>("save-text");

const newBtn = byId<HTMLButtonElement>("new-btn");
const openBtn = byId<HTMLButtonElement>("open-btn");
const saveBtn = byId<HTMLButtonElement>("save-btn");
const copyBtn = byId<HTMLButtonElement>("copy-btn");
const clearBtn = byId<HTMLButtonElement>("clear-btn");
const paletteBtn = byId<HTMLButtonElement>("palette-btn");
const onelinerToggle = byId<HTMLButtonElement>("oneliner-toggle");
const fileInput = byId<HTMLInputElement>("file-input");
const importInput = byId<HTMLInputElement>("import-input");

const sidebar = byId<HTMLElement>("sidebar");
const sidebarToggle = byId<HTMLButtonElement>("sidebar-toggle");
const sidebarColToggle = byId<HTMLButtonElement>("sidebar-col-toggle");
const sidebarScrim = byId<HTMLDivElement>("sidebar-scrim");
const newDocBtn = byId<HTMLButtonElement>("new-doc-btn");
const docList = byId<HTMLUListElement>("doc-list");
const exportBtn = byId<HTMLButtonElement>("export-btn");
const importBtn = byId<HTMLButtonElement>("import-btn");

const onelinerPanel = byId<HTMLElement>("oneliner-panel");
const panelColToggle = byId<HTMLButtonElement>("panel-col-toggle");
const olInput = byId<HTMLTextAreaElement>("ol-input");
const olOutput = byId<HTMLTextAreaElement>("ol-output");
const olCopy = byId<HTMLButtonElement>("ol-copy");
const olInsert = byId<HTMLButtonElement>("ol-insert");
const olPull = byId<HTMLButtonElement>("ol-pull");
const olClear = byId<HTMLButtonElement>("ol-clear");
const olSep = byId<HTMLSelectElement>("ol-sep");
const olBullets = byId<HTMLInputElement>("ol-bullets");
const olMeta = byId<HTMLSpanElement>("ol-meta");

const aspectBtn = byId<HTMLButtonElement>("aspect-btn");
const aspectMenu = byId<HTMLDivElement>("aspect-menu");
const focusToggle = byId<HTMLButtonElement>("focus-toggle");

const confirmOverlay = byId<HTMLDivElement>("confirm-overlay");
const confirmTitle = byId<HTMLElement>("confirm-title");
const confirmMessage = byId<HTMLElement>("confirm-message");
const confirmCancel = byId<HTMLButtonElement>("confirm-cancel");
const confirmOk = byId<HTMLButtonElement>("confirm-ok");

const toastEl = byId<HTMLDivElement>("toast");
const toastText = byId<HTMLSpanElement>("toast-text");
const toastAction = byId<HTMLButtonElement>("toast-action");

const themeBtn = byId<HTMLButtonElement>("theme-btn");
const themeIcon = themeBtn.querySelector<HTMLElement>("[data-icon]");

const drawerQuery = window.matchMedia("(max-width: 720px)");

/* ------------------------------------------------------------------ */
/* State                                                               */
/* ------------------------------------------------------------------ */

let docs: Doc[] = [];
let activeId: string | null = null;
let fileName: string | null = null;
let pendingSave = false;
let saveFailed = false;
let firstPendingAt = 0;
let autosaveTimer: ReturnType<typeof setTimeout> | undefined;
let savedStatusTimer: ReturnType<typeof setTimeout> | undefined;
let toastTimer: ReturnType<typeof setTimeout> | undefined;

const AUTOSAVE_DELAY = 450;
const AUTOSAVE_MAX_WAIT = 4000; // continuous typing still saves at least this often

/* ------------------------------------------------------------------ */
/* Toast (with optional action, e.g. Undo)                             */
/* ------------------------------------------------------------------ */

let toastActionHandler: (() => void) | null = null;

function toast(message: string, isError = false, action?: { label: string; run: () => void }): void {
  toastText.textContent = message;
  toastEl.classList.toggle("error", isError);
  toastActionHandler = action?.run ?? null;
  toastAction.hidden = !action;
  toastAction.textContent = action?.label ?? "";
  toastEl.classList.toggle("has-action", !!action);
  toastEl.classList.add("show");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(hideToast, action ? 6000 : 2400);
}

function hideToast(): void {
  toastEl.classList.remove("show");
  toastActionHandler = null;
}

toastAction.addEventListener("click", () => {
  const run = toastActionHandler;
  hideToast();
  run?.();
});

// Keep the toast up while the pointer is on it (so Undo is reachable).
toastEl.addEventListener("mouseenter", () => clearTimeout(toastTimer));
toastEl.addEventListener("mouseleave", () => {
  if (toastEl.classList.contains("show")) toastTimer = setTimeout(hideToast, 2000);
});

/* ------------------------------------------------------------------ */
/* Active document & persistence                                       */
/* ------------------------------------------------------------------ */

function activeDoc(): Doc | undefined {
  return docs.find((d) => d.id === activeId);
}

function displayTitle(doc: Doc): string {
  if (doc.name) return doc.name;
  const firstLine = doc.text.split("\n")[0]!.trim();
  return firstLine.slice(0, 120) || "Untitled";
}

function snippet(doc: Doc): string {
  const lines = doc.text.split("\n").map((l) => l.trim()).filter(Boolean);
  const body = doc.name ? lines[0] : lines[1];
  return (body ?? "").slice(0, 90);
}

function relativeTime(t: number): string {
  const mins = Math.floor((Date.now() - t) / 60000);
  if (mins < 1) return "Just now";
  if (mins < 60) return `${mins}m ago`;
  const hours = Math.floor(mins / 60);
  if (hours < 24) return `${hours}h ago`;
  const days = Math.floor(hours / 24);
  if (days < 7) return `${days}d ago`;
  return new Date(t).toLocaleDateString(undefined, { month: "short", day: "numeric" });
}

/** Write every document. Surfaces failures instead of pretending it saved. */
function saveStore(): boolean {
  if (!activeId || docs.length === 0) return true;
  const ok = saveDocs({ activeId, docs });
  setSaveFailed(!ok);
  return ok;
}

function setSaveFailed(failed: boolean): void {
  if (failed === saveFailed) return;
  saveFailed = failed;
  saveStatusEl.classList.toggle("error", failed);
  saveStatusEl.tabIndex = failed ? 0 : -1;
  if (failed) {
    clearTimeout(savedStatusTimer);
    saveTextEl.textContent = storageAvailable() ? "Not saved — storage full" : "Not saved — storage blocked";
    saveStatusEl.title = "Your text is only in this tab. Click to download a backup.";
    saveStatusEl.classList.add("show");
    toast("Couldn't save to this browser. Export a backup to keep your work.", true, {
      label: "Export",
      run: exportAll,
    });
  } else {
    saveStatusEl.title = "";
    flashSaved("Saved");
  }
}

function persistCurrent(): boolean {
  const doc = activeDoc();
  if (!doc || !pendingSave) return false;
  doc.text = editor.value;
  doc.updatedAt = Date.now();
  pendingSave = false;
  firstPendingAt = 0;
  return saveStore();
}

function scheduleAutosave(): void {
  if (!pendingSave) firstPendingAt = Date.now();
  pendingSave = true;
  clearTimeout(autosaveTimer);
  const waited = Date.now() - firstPendingAt;
  const delay = waited >= AUTOSAVE_MAX_WAIT ? 0 : AUTOSAVE_DELAY;
  autosaveTimer = setTimeout(() => {
    if (persistCurrent()) {
      flashSaved("Saved");
      updateActiveItemLive();
    }
  }, delay);
}

function flushAutosave(): void {
  clearTimeout(autosaveTimer);
  autosaveTimer = undefined;
  persistCurrent();
}

/* ------------------------------------------------------------------ */
/* Stats, title, status                                                */
/* ------------------------------------------------------------------ */

function updateStats(): void {
  const text = editor.value;
  const s = getStats(text);
  const start = editor.selectionStart;
  const end = editor.selectionEnd;
  const hasSel = document.activeElement === editor && end > start;
  statsEl.classList.toggle("selection", hasSel);
  if (hasSel) {
    const sel = getStats(text.slice(start, end));
    statsEl.textContent = `${plural(sel.words, "word")} · ${plural(sel.chars, "character")} selected`;
  } else {
    const parts = [plural(s.lines, "line"), plural(s.words, "word"), plural(s.chars, "character")];
    const mins = readingMinutes(s.words);
    if (s.words >= 200) parts.push(`${mins} min read`);
    statsEl.textContent = parts.join(" · ");
  }
  if (document.activeElement === editor) {
    const p = caretPosition(text, end);
    statPosEl.textContent = `Ln ${p.line}, Col ${p.col}`;
  }
}

function updateFileName(): void {
  if (fileName) {
    fileNameEl.textContent = fileName;
    fileNameEl.title = fileName;
    fileNameEl.hidden = false;
  } else {
    fileNameEl.hidden = true;
  }
  const doc = activeDoc();
  document.title = doc ? `${displayTitle(doc)} — EdiText` : "EdiText";
}

function flashSaved(message: string): void {
  if (saveFailed) return;
  saveTextEl.textContent = message;
  saveStatusEl.classList.add("show", "pulse");
  setTimeout(() => saveStatusEl.classList.remove("pulse"), 500);
  clearTimeout(savedStatusTimer);
  savedStatusTimer = setTimeout(() => saveStatusEl.classList.remove("show"), 2200);
}

saveStatusEl.addEventListener("click", () => {
  if (saveFailed) exportAll();
});

function onEditorChanged(): void {
  updateStats();
  const doc = activeDoc();
  if (doc) doc.text = editor.value;
  scheduleAutosave();
  updateActiveItemLive();
  updateFileName();
}

function updateActiveItemLive(): void {
  const li = activeId ? docList.querySelector<HTMLElement>(`.doc-item[data-id="${activeId}"]`) : null;
  const doc = activeDoc();
  if (!li || !doc) return;
  const title = li.querySelector(".doc-title");
  if (title) title.textContent = displayTitle(doc);
  const meta = li.querySelector(".doc-meta");
  if (meta) meta.textContent = relativeTime(doc.updatedAt);
}

/** Replace a range of the editor text while keeping native undo/redo working. */
function replaceRange(start: number, end: number, text: string): void {
  editor.focus();
  editor.setSelectionRange(start, end);
  let done = false;
  try {
    done =
      text === "" && start !== end
        ? document.execCommand("delete", false)
        : document.execCommand("insertText", false, text);
  } catch {
    done = false;
  }
  if (!done) {
    editor.setRangeText(text, start, end, "end");
  }
  onEditorChanged();
}

/** Replace the whole document while keeping native undo/redo working. */
function replaceEditorText(text: string): void {
  replaceRange(0, editor.value.length, text);
}

/* ------------------------------------------------------------------ */
/* Sidebar list (with inline rename)                                   */
/* ------------------------------------------------------------------ */

function renderDocList(): void {
  const sorted = [...docs].sort((a, b) => b.updatedAt - a.updatedAt);
  docList.textContent = "";
  for (const doc of sorted) {
    const isActive = doc.id === activeId;
    const item = document.createElement("li");
    item.className = "doc-item" + (isActive ? " active" : "");
    item.dataset.id = doc.id;
    item.innerHTML = `
      <button type="button" class="doc-item-main">
        <span class="doc-title"></span>
        <span class="doc-meta"></span>
      </button>
      <button type="button" class="doc-delete" title="Delete document">
        <span class="ic" data-icon="trash"></span>
      </button>`;
    const main = item.querySelector<HTMLButtonElement>(".doc-item-main")!;
    if (isActive) main.setAttribute("aria-current", "true");
    main.title = "Open · double-click or F2 to rename";
    (item.querySelector(".doc-title") as HTMLElement).textContent = displayTitle(doc);
    (item.querySelector(".doc-meta") as HTMLElement).textContent = relativeTime(doc.updatedAt);
    const del = item.querySelector<HTMLButtonElement>(".doc-delete")!;
    del.setAttribute("aria-label", `Delete “${displayTitle(doc)}”`);
    del.addEventListener("click", (e) => {
      e.stopPropagation();
      deleteDocument(doc.id);
    });
    main.addEventListener("click", () => {
      if (doc.id !== activeId) switchToDoc(doc);
      else closeSidebarDrawer();
    });
    main.addEventListener("dblclick", () => startRename(doc.id));
    main.addEventListener("keydown", (e) => {
      if (e.key === "F2") {
        e.preventDefault();
        startRename(doc.id);
      } else if (e.key === "Delete") {
        e.preventDefault();
        deleteDocument(doc.id);
      } else if (e.key === "ArrowDown" || e.key === "ArrowUp") {
        e.preventDefault();
        const items = Array.from(docList.querySelectorAll<HTMLButtonElement>(".doc-item-main"));
        const i = items.indexOf(main);
        items[Math.max(0, Math.min(items.length - 1, i + (e.key === "ArrowDown" ? 1 : -1)))]?.focus();
      }
    });
    docList.appendChild(item);
  }
  injectIcons(docList);
}

function startRename(id: string): void {
  const doc = docs.find((d) => d.id === id);
  if (!doc) return;
  if (drawerQuery.matches && !sidebar.classList.contains("open")) openSidebarDrawer();
  if (!drawerQuery.matches && panelPrefs.sidebarCollapsed) setSidebarCollapsed(false);
  const li = docList.querySelector<HTMLElement>(`.doc-item[data-id="${id}"]`);
  const main = li?.querySelector<HTMLElement>(".doc-item-main");
  if (!li || !main) return;
  const input = document.createElement("input");
  input.type = "text";
  input.className = "doc-rename";
  input.value = doc.name ?? displayTitle(doc);
  input.setAttribute("aria-label", "Document name");
  input.maxLength = 120;
  li.classList.add("renaming");
  main.replaceWith(input);
  input.focus();
  input.select();

  let done = false;
  const finish = (commit: boolean): void => {
    if (done) return;
    done = true;
    if (commit) {
      const v = input.value.trim();
      const auto = doc.text.split("\n")[0]!.trim();
      doc.name = v === "" || (!doc.name && v === auto) ? null : v;
      doc.updatedAt = Date.now();
      if (doc.id === activeId) fileName = doc.name;
      saveStore();
      updateFileName();
    }
    renderDocList();
    docList.querySelector<HTMLElement>(`.doc-item[data-id="${id}"] .doc-item-main`)?.focus();
    if (commit) toast(doc.name ? `Renamed to “${doc.name}”` : "Using the first line as the title");
  };
  input.addEventListener("keydown", (e) => {
    e.stopPropagation();
    if (e.key === "Enter") finish(true);
    else if (e.key === "Escape") finish(false);
  });
  input.addEventListener("blur", () => finish(true));
}

/* ------------------------------------------------------------------ */
/* Document actions                                                    */
/* ------------------------------------------------------------------ */

function loadDocIntoEditor(doc: Doc): void {
  editor.value = doc.text;
  statPosEl.textContent = "";
  updateStats();
}

function switchToDoc(doc: Doc, focus = true): void {
  flushAutosave();
  activeId = doc.id;
  fileName = doc.name;
  loadDocIntoEditor(doc);
  updateFileName();
  renderDocList();
  saveStore();
  closeSidebarDrawer();
  if (focus) editor.focus();
}

function createDocument(): void {
  flushAutosave();
  const doc: Doc = { id: uid(), name: null, text: "", updatedAt: Date.now() };
  docs.unshift(doc);
  activeId = doc.id;
  fileName = null;
  loadDocIntoEditor(doc);
  updateFileName();
  saveStore();
  renderDocList();
  closeSidebarDrawer();
  editor.focus();
  toast("New document");
}

async function clearCurrentDocument(): Promise<void> {
  if (editor.value === "") return;
  const ok = await confirmAction("Clear the editor?", "All current text will be removed. You can undo with ⌘Z.", "Clear");
  if (!ok) return;
  replaceEditorText("");
  editor.focus();
  toast("Editor cleared");
}

/** Delete immediately; offer Undo instead of a blocking confirmation. */
function deleteDocument(id: string): void {
  const index = docs.findIndex((d) => d.id === id);
  const doc = docs[index];
  if (!doc) return;
  const wasActive = id === activeId;
  if (wasActive) flushAutosave();
  docs = docs.filter((d) => d.id !== id);
  if (docs.length === 0) {
    docs.push({ id: uid(), name: null, text: "", updatedAt: Date.now() });
  }
  if (wasActive) {
    activeId = null;
    switchToDoc(docs[0]!, false);
  } else {
    saveStore();
    renderDocList();
  }
  if (doc.text === "" && !doc.name) {
    toast("Empty document removed");
    return;
  }
  toast(`Deleted “${displayTitle(doc)}”`, false, {
    label: "Undo",
    run: () => {
      if (docs.some((d) => d.id === doc.id)) return;
      // Drop the placeholder created when the last doc was deleted.
      if (docs.length === 1 && docs[0]!.text === "" && !docs[0]!.name && docs[0]!.id !== doc.id) docs = [];
      docs.splice(Math.min(index, docs.length), 0, doc);
      if (wasActive || docs.length === 1) switchToDoc(doc);
      else {
        saveStore();
        renderDocList();
      }
      toast("Document restored");
    },
  });
}

/* ------------------------------------------------------------------ */
/* Clipboard                                                           */
/* ------------------------------------------------------------------ */

async function copyToClipboard(text: string): Promise<boolean> {
  if (text === "") return false;
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    try {
      const scratch = document.createElement("textarea");
      scratch.value = text;
      scratch.setAttribute("readonly", "");
      scratch.style.position = "fixed";
      scratch.style.opacity = "0";
      document.body.appendChild(scratch);
      scratch.select();
      const ok = document.execCommand("copy");
      scratch.remove();
      return ok;
    } catch {
      return false;
    }
  }
}

/** Swap a button's icon to a check for a moment as copy feedback. */
function flashCopied(btn: HTMLElement): void {
  const ic = btn.querySelector<HTMLElement>(".ic");
  if (!ic) return;
  const prev = ic.innerHTML;
  ic.innerHTML = icons.check!;
  btn.classList.add("copied");
  setTimeout(() => {
    ic.innerHTML = prev;
    btn.classList.remove("copied");
  }, 1200);
}

async function copyAll(): Promise<void> {
  if (editor.value === "") {
    toast("Nothing to copy yet.");
    return;
  }
  const ok = await copyToClipboard(editor.value);
  if (ok) {
    flashCopied(copyBtn);
    toast("Copied");
  } else {
    editor.select();
    toast("Unable to copy automatically. Select the text and copy it manually.", true);
  }
}

/* ------------------------------------------------------------------ */
/* Save / open / backup                                                */
/* ------------------------------------------------------------------ */

function download(name: string, text: string, type = "text/plain;charset=utf-8"): void {
  const blob = new Blob([text], { type });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

function safeFileName(s: string): string {
  return s.replace(/[\\/:*?"<>|\u0000-\u001f]/g, "").trim().slice(0, 100);
}

function saveFile(): void {
  const doc = activeDoc();
  const base = safeFileName(fileName ?? (doc ? displayTitle(doc) : "")) || "untitled";
  const name = /\.txt$/i.test(base) ? base : `${base}.txt`;
  download(name, editor.value);
  toast(`Saved ${name}`);
}

function exportAll(): void {
  flushAutosave();
  const stamp = new Date().toISOString().slice(0, 10);
  download(`editext-backup-${stamp}.json`, serializeBackup(docs), "application/json");
  toast(`Exported ${plural(docs.length, "document")}`);
}

async function importBackup(file: File): Promise<void> {
  let text: string;
  try {
    text = await file.text();
  } catch {
    toast("That file could not be read.", true);
    return;
  }
  const incoming = parseBackup(text);
  if (!incoming) {
    toast("That isn't an EdiText backup file.", true);
    return;
  }
  flushAutosave();
  const result = mergeDocs(docs, incoming);
  // Drop a lone empty placeholder doc once real documents arrive.
  const incomingIds = new Set(incoming.map((d) => d.id));
  const isPlaceholder = (d: Doc): boolean => d.text === "" && !d.name && !incomingIds.has(d.id);
  const placeholderActive = activeDoc() ? isPlaceholder(activeDoc()!) : false;
  docs = result.docs.filter((d) => !isPlaceholder(d));
  if (docs.length === 0) docs = result.docs;
  if (placeholderActive || !docs.some((d) => d.id === activeId)) {
    activeId = [...docs].sort((a, b) => b.updatedAt - a.updatedAt)[0]!.id;
  }
  const active = activeDoc()!;
  fileName = active.name;
  loadDocIntoEditor(active);
  updateFileName();
  saveStore();
  renderDocList();
  if (result.added === 0 && result.updated === 0) toast("Everything in that backup is already here");
  else toast(`Imported ${plural(result.added, "new document")}${result.updated ? `, updated ${result.updated}` : ""}`);
}

const MAX_FILE_BYTES = 2_000_000;

function isAcceptableTextFile(file: File): boolean {
  if (/\.(txt|md|text|log|csv)$/i.test(file.name)) return true;
  return file.type.startsWith("text/") || file.type === "";
}

async function openFiles(files: File[]): Promise<void> {
  const json = files.find((f) => /\.json$/i.test(f.name));
  if (json && files.length === 1) {
    await importBackup(json);
    return;
  }
  const accepted = files.filter(isAcceptableTextFile);
  if (accepted.length === 0) {
    toast("Please open a .txt file.", true);
    return;
  }
  const tooBig = accepted.filter((f) => f.size > MAX_FILE_BYTES);
  const ok = accepted.filter((f) => f.size <= MAX_FILE_BYTES);
  flushAutosave();
  let last: Doc | null = null;
  for (const file of ok) {
    try {
      const text = await file.text();
      const base = file.name.replace(/[\\/]/g, "").slice(0, 120) || null;
      last = { id: uid(), name: base, text, updatedAt: Date.now() };
      docs.unshift(last);
    } catch {
      toast(`${file.name} could not be read.`, true);
    }
  }
  if (last) {
    activeId = last.id;
    fileName = last.name;
    loadDocIntoEditor(last);
    updateFileName();
    saveStore();
    renderDocList();
    closeSidebarDrawer();
  }
  if (tooBig.length) toast(`${tooBig[0]!.name} is too large to open here (2 MB max).`, true);
  else if (ok.length === 1 && last) toast(`Opened ${last.name ?? "file"}`);
  else if (ok.length > 1) toast(`Opened ${ok.length} files`);
}

/* ------------------------------------------------------------------ */
/* Confirm dialog                                                      */
/* ------------------------------------------------------------------ */

let confirmResolve: ((ok: boolean) => void) | null = null;
let lastFocused: HTMLElement | null = null;

function confirmAction(title: string, message: string, okLabel: string): Promise<boolean> {
  confirmTitle.textContent = title;
  confirmMessage.textContent = kbd(message);
  confirmOk.textContent = okLabel;
  return new Promise<boolean>((resolve) => {
    confirmResolve = resolve;
    openLayer(confirmOverlay, confirmOk);
  }).finally(() => {
    closeLayer(confirmOverlay);
  });
}

confirmCancel.addEventListener("click", () => settleConfirm(false));
confirmOk.addEventListener("click", () => settleConfirm(true));
confirmOverlay.addEventListener("mousedown", (e) => {
  if (e.target === confirmOverlay) settleConfirm(false);
});

function settleConfirm(ok: boolean): void {
  confirmOverlay.classList.remove("open");
  const resolve = confirmResolve;
  confirmResolve = null;
  resolve?.(ok);
}

/* ------------------------------------------------------------------ */
/* Layer management (modals)                                           */
/* ------------------------------------------------------------------ */

function openLayer(layer: HTMLElement, focusTarget?: HTMLElement | null): void {
  lastFocused = document.activeElement instanceof HTMLElement ? document.activeElement : null;
  layer.hidden = false;
  void layer.offsetWidth;
  layer.classList.add("open");
  focusTarget?.focus();
}

function closeLayer(layer: HTMLElement, restoreFocus = true): void {
  layer.classList.remove("open");
  setTimeout(() => {
    layer.hidden = true;
  }, 300);
  if (restoreFocus && lastFocused?.isConnected) {
    lastFocused.focus();
    lastFocused = null;
  }
}

function anyOpenLayer(): HTMLElement | null {
  if (!confirmOverlay.hidden) return confirmOverlay;
  if (drawerQuery.matches && sidebar.classList.contains("open")) return sidebar;
  return null;
}

function trapFocus(layer: HTMLElement, e: KeyboardEvent): void {
  const focusables = Array.from(
    layer.querySelectorAll<HTMLElement>('button, textarea, input, select, [tabindex]:not([tabindex="-1"])')
  ).filter((el) => !el.hasAttribute("disabled") && el.offsetParent !== null);
  if (focusables.length === 0) return;
  const first = focusables[0]!;
  const last = focusables[focusables.length - 1]!;
  if (e.shiftKey && document.activeElement === first) {
    e.preventDefault();
    last.focus();
  } else if (!e.shiftKey && document.activeElement === last) {
    e.preventDefault();
    first.focus();
  }
}

/* ------------------------------------------------------------------ */
/* One-Liner panel                                                     */
/* ------------------------------------------------------------------ */

const OL_KEY = "editext.oneliner.v1";
const olPrefs = readPref<{ separator: string; stripBullets: boolean }>(OL_KEY, {
  separator: " ",
  stripBullets: false,
});
if (![...olSep.options].some((o) => o.value === olPrefs.separator)) olPrefs.separator = " ";
olSep.value = olPrefs.separator;
olBullets.checked = olPrefs.stripBullets;

function olOptions(): OneLinerOptions {
  return { separator: olSep.value, stripBullets: olBullets.checked };
}

function runConversion(): void {
  const src = olInput.value;
  olOutput.value = toOneLiner(src, olOptions());
  olClear.hidden = src === "";
  const n = countSourceLines(src);
  olMeta.textContent = n === 0 ? "" : `${plural(n, "line")} → 1 · ${plural(olOutput.value.length, "char")}`;
  onelinerPanel.classList.toggle("has-result", olOutput.value !== "");
}

function saveOlPrefs(): void {
  writePref(OL_KEY, { separator: olSep.value, stripBullets: olBullets.checked });
  runConversion();
}

olInput.addEventListener("input", runConversion);
olSep.addEventListener("change", saveOlPrefs);
olBullets.addEventListener("change", saveOlPrefs);

olClear.addEventListener("click", () => {
  olInput.value = "";
  runConversion();
  olInput.focus();
});

/** Selection the editor last had, so panel buttons can act on it after focus moves. */
function editorSelection(): { start: number; end: number; text: string } {
  const start = editor.selectionStart;
  const end = editor.selectionEnd;
  return { start, end, text: editor.value.slice(start, end) };
}

function pullFromEditor(): void {
  const sel = editorSelection();
  const text = sel.text !== "" ? sel.text : editor.value;
  if (text.trim() === "") {
    toast("The editor is empty.");
    return;
  }
  olInput.value = text;
  runConversion();
  toast(sel.text !== "" ? "Selection sent to One-Liner" : "Document sent to One-Liner");
}

olPull.addEventListener("click", pullFromEditor);

olCopy.addEventListener("click", async () => {
  if (olOutput.value === "") {
    toast("Nothing to copy yet.", true);
    return;
  }
  const ok = await copyToClipboard(olOutput.value);
  if (ok) {
    flashCopied(olCopy);
    toast("Copied");
  } else toast("Unable to copy automatically. Select the result and copy it manually.", true);
});

olInsert.addEventListener("click", () => {
  if (olOutput.value === "") {
    toast("Nothing to insert yet.", true);
    return;
  }
  const sel = editorSelection();
  replaceRange(sel.start, sel.end, olOutput.value);
  toast(sel.text !== "" ? "Selection replaced" : "Inserted into the editor");
});

/* ------------------------------------------------------------------ */
/* Drag & drop                                                         */
/* ------------------------------------------------------------------ */

let dragDepth = 0;

window.addEventListener("dragover", (e) => e.preventDefault());
window.addEventListener("drop", (e) => e.preventDefault());

document.addEventListener("dragenter", (e) => {
  if (!e.dataTransfer?.types.includes("Files")) return;
  dragDepth += 1;
  document.body.classList.add("dragging");
});

document.addEventListener("dragleave", () => {
  dragDepth = Math.max(0, dragDepth - 1);
  if (dragDepth === 0) document.body.classList.remove("dragging");
});

document.addEventListener("drop", (e) => {
  dragDepth = 0;
  document.body.classList.remove("dragging");
  const files = Array.from(e.dataTransfer?.files ?? []);
  if (files.length) void openFiles(files);
});

window.addEventListener("blur", () => {
  dragDepth = 0;
  document.body.classList.remove("dragging");
});

/* ------------------------------------------------------------------ */
/* Retractable columns (sidebar left / one-liner right)                */
/* ------------------------------------------------------------------ */

interface PanelPrefs {
  sidebarCollapsed: boolean;
  onelinerCollapsed: boolean;
}

const PANEL_KEY = "editext.panels.v1";
let panelPrefs: PanelPrefs = { sidebarCollapsed: false, onelinerCollapsed: false };

function applyPanelState(): void {
  sidebar.classList.toggle("collapsed", panelPrefs.sidebarCollapsed);
  onelinerPanel.classList.toggle("collapsed", panelPrefs.onelinerCollapsed);
  const sLabel = panelPrefs.sidebarCollapsed ? "Expand documents" : "Collapse documents";
  sidebarColToggle.title = sLabel;
  sidebarColToggle.setAttribute("aria-label", sLabel);
  sidebarColToggle.setAttribute("aria-expanded", String(!panelPrefs.sidebarCollapsed));
  const oLabel = panelPrefs.onelinerCollapsed ? "Expand one-liner panel" : "Collapse one-liner panel";
  panelColToggle.title = oLabel;
  panelColToggle.setAttribute("aria-label", oLabel);
  panelColToggle.setAttribute("aria-expanded", String(!panelPrefs.onelinerCollapsed));
  onelinerToggle.setAttribute("aria-pressed", String(!panelPrefs.onelinerCollapsed));
  syncDrawerInert();
}

function setSidebarCollapsed(collapsed: boolean): void {
  panelPrefs.sidebarCollapsed = collapsed;
  writePref(PANEL_KEY, panelPrefs);
  applyPanelState();
}

function setOneLinerCollapsed(collapsed: boolean, focusInput = true): void {
  panelPrefs.onelinerCollapsed = collapsed;
  writePref(PANEL_KEY, panelPrefs);
  applyPanelState();
  if (!collapsed) {
    if (drawerQuery.matches) onelinerPanel.scrollIntoView({ behavior: "smooth", block: "start" });
    if (focusInput) olInput.focus({ preventScroll: drawerQuery.matches });
  }
}

/** ⌘⇧L: open (sending any editor selection along) or close the One-Liner panel. */
function toggleOneLinerPanel(): void {
  if (panelPrefs.onelinerCollapsed) {
    const fromEditor = document.activeElement === editor && editor.selectionEnd > editor.selectionStart;
    setOneLinerCollapsed(false, !fromEditor);
    if (fromEditor) pullFromEditor();
  } else {
    setOneLinerCollapsed(true);
    editor.focus();
  }
}

/** On mobile the closed drawer must leave the tab order and accessibility tree. */
function syncDrawerInert(): void {
  const hidden = drawerQuery.matches && !sidebar.classList.contains("open");
  sidebar.inert = hidden;
  if (drawerQuery.matches) {
    sidebar.setAttribute("role", "dialog");
    sidebar.setAttribute("aria-modal", "true");
  } else {
    sidebar.removeAttribute("role");
    sidebar.removeAttribute("aria-modal");
  }
}

function openSidebarDrawer(): void {
  if (!drawerQuery.matches) return;
  sidebar.classList.add("open");
  sidebarScrim.classList.add("open");
  sidebarToggle.setAttribute("aria-expanded", "true");
  syncDrawerInert();
  const activeItem = docList.querySelector<HTMLElement>(".doc-item.active .doc-item-main");
  (activeItem ?? sidebarColToggle).focus();
}

function closeSidebarDrawer(restoreFocus = false): void {
  if (!drawerQuery.matches || !sidebar.classList.contains("open")) return;
  sidebar.classList.remove("open");
  sidebarScrim.classList.remove("open");
  sidebarToggle.setAttribute("aria-expanded", "false");
  syncDrawerInert();
  if (restoreFocus) sidebarToggle.focus();
}

drawerQuery.addEventListener("change", () => {
  sidebar.classList.remove("open");
  sidebarScrim.classList.remove("open");
  applyPanelState();
});

sidebarColToggle.addEventListener("click", () => {
  if (drawerQuery.matches) {
    closeSidebarDrawer(true);
    return;
  }
  setSidebarCollapsed(!panelPrefs.sidebarCollapsed);
});
panelColToggle.addEventListener("click", () => setOneLinerCollapsed(!panelPrefs.onelinerCollapsed));
onelinerToggle.addEventListener("click", () => setOneLinerCollapsed(!panelPrefs.onelinerCollapsed));

sidebarToggle.addEventListener("click", () => {
  if (drawerQuery.matches) {
    if (sidebar.classList.contains("open")) closeSidebarDrawer(true);
    else openSidebarDrawer();
    return;
  }
  setSidebarCollapsed(!panelPrefs.sidebarCollapsed);
});
sidebarScrim.addEventListener("click", () => closeSidebarDrawer(true));

function toggleSidebar(): void {
  if (drawerQuery.matches) {
    if (sidebar.classList.contains("open")) closeSidebarDrawer(true);
    else openSidebarDrawer();
  } else setSidebarCollapsed(!panelPrefs.sidebarCollapsed);
}

/* ------------------------------------------------------------------ */
/* Theme (day / night)                                                 */
/* ------------------------------------------------------------------ */

const THEME_KEY = "editext.theme";
const themeColorMeta = document.querySelector<HTMLMetaElement>('meta[name="theme-color"]');

function currentTheme(): "light" | "dark" {
  return root.dataset.theme === "dark" ? "dark" : "light";
}

function applyTheme(theme: "light" | "dark", persist: boolean): void {
  root.dataset.theme = theme;
  const iconName = theme === "light" ? "moon" : "sun"; // shows the mode you'll switch to
  if (themeIcon) themeIcon.innerHTML = icons[iconName]!;
  const label = theme === "light" ? "Switch to dark mode" : "Switch to light mode";
  themeBtn.title = label;
  themeBtn.setAttribute("aria-label", label);
  updateMetaColor();
  updateFavicon();
  markAspectActive();
  if (persist) {
    try {
      localStorage.setItem(THEME_KEY, theme);
    } catch {
      /* storage unavailable — theme still applies for this session */
    }
  }
}

function toggleTheme(): void {
  if (style !== "basic") {
    toast("Day/night applies to the Basic style.");
    return;
  }
  applyTheme(currentTheme() === "dark" ? "light" : "dark", true);
}

function updateMetaColor(): void {
  const bg = getComputedStyle(root).getPropertyValue("--bg").trim();
  themeColorMeta?.setAttribute("content", bg || (currentTheme() === "dark" ? "#1C1A15" : "#F7F3EA"));
}

/** Rebuild the favicon from the current logo colors so the tab matches the theme. */
function updateFavicon(): void {
  const link = document.querySelector<HTMLLinkElement>('link[rel="icon"]');
  if (!link) return;
  const cs = getComputedStyle(root);
  const a = cs.getPropertyValue("--logo-a").trim() || "#f3b269";
  const b = cs.getPropertyValue("--logo-b").trim() || "#d98a3d";
  const ink = cs.getPropertyValue("--logo-ink").trim() || "#fffdf6";
  const svg =
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32">` +
    `<defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1">` +
    `<stop offset="0" stop-color="${a}"/><stop offset="1" stop-color="${b}"/>` +
    `</linearGradient></defs>` +
    `<rect width="32" height="32" rx="8.5" fill="url(#g)"/>` +
    `<g transform="translate(4 4)" stroke="${ink}" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" fill="none">` +
    `<path d="M21.174 6.812a1 1 0 0 0-3.986-3.987L3.842 16.174a2 2 0 0 0-.5.83l-1.321 4.352a.5.5 0 0 0 .623.622l4.353-1.32a2 2 0 0 0 .83-.497z"/>` +
    `<path d="m15 5 4 4"/></g></svg>`;
  link.href = `data:image/svg+xml,${encodeURIComponent(svg)}`;
}

themeBtn.addEventListener("click", toggleTheme);

/* ------------------------------------------------------------------ */
/* Aspect (mode + tones + styles + text)                               */
/* ------------------------------------------------------------------ */

const ASPECT_KEY = "editext.aspect.v1";
const TONES = ["cream", "blue", "green", "red", "white"];
const STYLES = ["basic", "cyberpunk", "win98", "paper", "console"];
const STYLE_LABELS: Record<string, string> = {
  basic: "Basic",
  cyberpunk: "Cyberpunk",
  win98: "Windows 98",
  paper: "Paper",
  console: "Console",
};
let tone = "cream";
let style = "basic";

function saveAspectPrefs(): void {
  writePref(ASPECT_KEY, { style, tone });
}

/** Sync the tone + style onto <html> (attrs are pre-set by the head script). */
function applyAspectState(): void {
  if (tone === "cream") delete root.dataset.tone;
  else root.dataset.tone = tone;
  if (style === "basic") delete root.dataset.style;
  else root.dataset.style = style;
  const fixed = style !== "basic";
  themeBtn.disabled = fixed; // styles are fixed looks
  if (fixed) themeBtn.title = `Day/night applies to the Basic style (current: ${STYLE_LABELS[style]})`;
  else applyTheme(currentTheme(), false);
  markAspectActive();
  updateMetaColor();
  updateFavicon();
}

function setTone(id: string): void {
  tone = TONES.includes(id) ? id : "cream";
  saveAspectPrefs();
  applyAspectState();
}

function setStyle(id: string): void {
  style = STYLES.includes(id) ? id : "basic";
  saveAspectPrefs();
  applyAspectState();
}

/* Text (typography) */

interface TypePrefs {
  font: "sans" | "serif" | "mono";
  size: "s" | "m" | "l";
  width: "narrow" | "medium" | "full";
}
const TYPE_KEY = "editext.type.v1";
const typePrefs = readPref<TypePrefs>(TYPE_KEY, { font: "sans", size: "m", width: "full" });

function applyTypePrefs(): void {
  const set = (attr: "font" | "size" | "width", value: string, def: string): void => {
    if (value === def) delete root.dataset[attr];
    else root.dataset[attr] = value;
  };
  set("font", typePrefs.font, "sans");
  set("size", typePrefs.size, "m");
  set("width", typePrefs.width, "full");
  markAspectActive();
}

function setType<K extends keyof TypePrefs>(key: K, value: TypePrefs[K]): void {
  typePrefs[key] = value;
  writePref(TYPE_KEY, typePrefs);
  applyTypePrefs();
}

function ensureCheck(el: HTMLElement): void {
  if (!el.querySelector(".check")) {
    const check = document.createElement("span");
    check.className = "check ic";
    check.innerHTML = icons.check!;
    el.appendChild(check);
  }
}

function markGroup(selector: string, attr: string, current: string, check = false): void {
  for (const el of aspectMenu.querySelectorAll<HTMLElement>(selector)) {
    const active = el.getAttribute(attr) === current;
    el.classList.toggle("active", active);
    el.setAttribute("aria-pressed", String(active));
    if (check) ensureCheck(el);
  }
}

function markAspectActive(): void {
  markGroup("[data-tone]", "data-tone", tone, true);
  markGroup("[data-style-opt]", "data-style-opt", style, true);
  markGroup("[data-mode]", "data-mode", currentTheme());
  markGroup("[data-font-opt]", "data-font-opt", typePrefs.font);
  markGroup("[data-size-opt]", "data-size-opt", typePrefs.size);
  markGroup("[data-width-opt]", "data-width-opt", typePrefs.width);
  focusToggle.setAttribute("aria-pressed", String(focusMode));
  focusToggle.classList.toggle("active", focusMode);
}

aspectMenu.addEventListener("click", (e) => {
  const t = (e.target as HTMLElement).closest<HTMLElement>("button");
  if (!t) return;
  const d = t.dataset;
  if (d.tone) {
    setTone(d.tone);
    closeAspectMenu();
  } else if (d.styleOpt) {
    setStyle(d.styleOpt);
    closeAspectMenu();
  } else if (d.mode) {
    applyTheme(d.mode === "dark" ? "dark" : "light", true);
  } else if (d.fontOpt) setType("font", d.fontOpt as TypePrefs["font"]);
  else if (d.sizeOpt) setType("size", d.sizeOpt as TypePrefs["size"]);
  else if (d.widthOpt) setType("width", d.widthOpt as TypePrefs["width"]);
  else if (t === focusToggle) {
    closeAspectMenu();
    setFocusMode(!focusMode);
  }
});

function openAspectMenu(): void {
  aspectMenu.hidden = false;
  void aspectMenu.offsetWidth;
  aspectMenu.classList.add("open");
  aspectBtn.setAttribute("aria-expanded", "true");
  markAspectActive();
  aspectMenu.querySelector<HTMLElement>("button.active, button")?.focus({ preventScroll: true });
}

function closeAspectMenu(restoreFocus = false): void {
  if (aspectMenu.hidden) return;
  aspectMenu.classList.remove("open");
  setTimeout(() => {
    if (!aspectMenu.classList.contains("open")) aspectMenu.hidden = true;
  }, 200);
  aspectBtn.setAttribute("aria-expanded", "false");
  if (restoreFocus) aspectBtn.focus();
}

aspectBtn.addEventListener("click", (e) => {
  e.stopPropagation();
  if (aspectMenu.hidden) openAspectMenu();
  else closeAspectMenu();
});

document.addEventListener("click", (e) => {
  if (!aspectMenu.hidden && !aspectMenu.contains(e.target as Node)) closeAspectMenu();
});

/* ------------------------------------------------------------------ */
/* Focus mode                                                          */
/* ------------------------------------------------------------------ */

let focusMode = false;
let idleTimer: ReturnType<typeof setTimeout> | undefined;

function setFocusMode(on: boolean): void {
  focusMode = on;
  if (on) root.dataset.focus = "";
  else {
    delete root.dataset.focus;
    document.body.classList.remove("typing");
  }
  markAspectActive();
  if (on) {
    editor.focus();
    toast(`Focus mode — ${kbd("⌘⇧F")} or Esc to exit`);
  }
}

editor.addEventListener("keydown", () => {
  if (!focusMode) return;
  document.body.classList.add("typing");
});

document.addEventListener("mousemove", () => {
  if (!focusMode || !document.body.classList.contains("typing")) return;
  clearTimeout(idleTimer);
  idleTimer = setTimeout(() => document.body.classList.remove("typing"), 60);
});

/* ------------------------------------------------------------------ */
/* Transforms (palette commands)                                       */
/* ------------------------------------------------------------------ */

function applyTransform(fn: T.Transform, label: string): void {
  const sel = editorSelection();
  const whole = sel.text === "";
  const source = whole ? editor.value : sel.text;
  if (source === "") {
    toast("Nothing to transform yet.");
    return;
  }
  const out = fn(source);
  if (out === source) {
    toast(`${label}: nothing changed`);
    return;
  }
  const start = whole ? 0 : sel.start;
  replaceRange(start, whole ? editor.value.length : sel.end, out);
  editor.setSelectionRange(start, start + out.length);
  updateStats();
  toast(`${label} — ${whole ? "document" : "selection"} updated · ${kbd("⌘Z")} to undo`);
}

/* ------------------------------------------------------------------ */
/* Command palette                                                     */
/* ------------------------------------------------------------------ */

let paletteReturnFocus: HTMLElement | null = null;

interface Command {
  label: string;
  run: () => void;
  shortcut?: string;
  icon?: string;
  keywords?: string;
  when?: () => boolean;
}

function commands(): Command[] {
  const list: Command[] = [
    { label: "New document", run: createDocument, shortcut: "⌘N", icon: "plus" },
    { label: "Open file…", run: () => fileInput.click(), icon: "folder", keywords: "import txt" },
    { label: "Save as .txt", run: saveFile, shortcut: "⌘S", icon: "download", keywords: "download" },
    { label: "Copy all text", run: () => void copyAll(), icon: "copy" },
    { label: "Rename document", run: () => activeId && startRename(activeId), shortcut: "F2", icon: "pencil" },
    { label: "Delete document", run: () => activeId && deleteDocument(activeId), icon: "trash", keywords: "remove" },
    { label: "Clear editor", run: () => void clearCurrentDocument(), icon: "trash" },
    { label: "Export all documents (backup)", run: exportAll, icon: "archive", keywords: "backup download json" },
    { label: "Import backup…", run: () => importInput.click(), icon: "upload", keywords: "restore json" },
    { label: "Toggle documents sidebar", run: toggleSidebar, icon: "docs" },
    { label: "Toggle One-Liner panel", run: toggleOneLinerPanel, shortcut: "⌘⇧L", icon: "oneliner" },
    { label: "Send selection to One-Liner", run: () => { setOneLinerCollapsed(false, false); pullFromEditor(); }, icon: "pull" },
    { label: "Join lines into a one-liner", run: () => applyTransform((t) => toOneLiner(t, olOptions()), "Joined lines"), icon: "oneliner", keywords: "collapse flatten" },
    { label: focusMode ? "Exit focus mode" : "Enter focus mode", run: () => setFocusMode(!focusMode), shortcut: "⌘⇧F", icon: "focus", keywords: "zen distraction" },
    { label: currentTheme() === "dark" ? "Switch to day mode" : "Switch to night mode", run: toggleTheme, icon: currentTheme() === "dark" ? "sun" : "moon", keywords: "theme dark light", when: () => style === "basic" },
    { label: "Sort lines A→Z", run: () => applyTransform(T.sortLines, "Sorted lines"), icon: "wand" },
    { label: "Remove duplicate lines", run: () => applyTransform(T.dedupeLines, "Removed duplicates"), icon: "wand", keywords: "dedupe unique" },
    { label: "Remove empty lines", run: () => applyTransform(T.removeEmptyLines, "Removed empty lines"), icon: "wand", keywords: "blank" },
    { label: "Trim trailing whitespace", run: () => applyTransform(T.trimTrailing, "Trimmed whitespace"), icon: "wand" },
    { label: "UPPERCASE", run: () => applyTransform(T.upperCase, "Uppercased"), icon: "wand", keywords: "upper case caps" },
    { label: "lowercase", run: () => applyTransform(T.lowerCase, "Lowercased"), icon: "wand", keywords: "lower case" },
    { label: "Title Case", run: () => applyTransform(T.titleCase, "Title-cased"), icon: "wand", keywords: "capitalize" },
    { label: "Font: Sans", run: () => setType("font", "sans"), icon: "type", keywords: "typeface" },
    { label: "Font: Serif", run: () => setType("font", "serif"), icon: "type", keywords: "typeface" },
    { label: "Font: Mono", run: () => setType("font", "mono"), icon: "type", keywords: "typeface monospace" },
    { label: "Text size: Small", run: () => setType("size", "s"), icon: "type" },
    { label: "Text size: Medium", run: () => setType("size", "m"), icon: "type" },
    { label: "Text size: Large", run: () => setType("size", "l"), icon: "type" },
    { label: "Line width: Narrow", run: () => setType("width", "narrow"), icon: "type", keywords: "measure" },
    { label: "Line width: Medium", run: () => setType("width", "medium"), icon: "type", keywords: "measure" },
    { label: "Line width: Full", run: () => setType("width", "full"), icon: "type", keywords: "measure" },
  ];
  for (const s of STYLES) list.push({ label: `Style: ${STYLE_LABELS[s]}`, run: () => setStyle(s), icon: "palette", keywords: "theme aspect" });
  for (const t of TONES)
    list.push({
      label: `Tone: ${t[0]!.toUpperCase()}${t.slice(1)}`,
      run: () => { setStyle("basic"); setTone(t); },
      icon: "palette",
      keywords: "theme color aspect",
    });
  return list.filter((c) => !c.when || c.when());
}

function paletteItems(): PaletteItem[] {
  flushAutosave();
  const docItems: PaletteItem[] = [...docs]
    .sort((a, b) => b.updatedAt - a.updatedAt)
    .map((d) => ({
      id: `doc:${d.id}`,
      group: "Documents",
      label: displayTitle(d),
      detail: [snippet(d), relativeTime(d.updatedAt)].filter(Boolean).join(" · "),
      keywords: d.text,
      active: d.id === activeId,
      run: () => {
        if (d.id !== activeId) switchToDoc(d);
        else editor.focus();
      },
    }));
  const cmdItems: PaletteItem[] = commands().map((c, i) => ({
    id: `cmd:${i}`,
    group: "Commands",
    label: c.label,
    shortcut: c.shortcut ? kbd(c.shortcut) : undefined,
    icon: c.icon,
    keywords: c.keywords,
    run: c.run,
  }));
  return [...docItems, ...cmdItems];
}

const palette = new Palette({
  overlay: byId("palette-overlay"),
  input: byId("palette-input"),
  list: byId("palette-list"),
  getItems: paletteItems,
  onOpen: () => {
    paletteReturnFocus = document.activeElement instanceof HTMLElement ? document.activeElement : editor;
    closeAspectMenu();
    closeSidebarDrawer();
  },
  onClose: (restore) => {
    if (restore) (paletteReturnFocus?.isConnected ? paletteReturnFocus : editor).focus();
    paletteReturnFocus = null;
  },
});

paletteBtn.addEventListener("click", () => palette.open());

/* ------------------------------------------------------------------ */
/* Toolbar wiring                                                      */
/* ------------------------------------------------------------------ */

newBtn.addEventListener("click", createDocument);
newDocBtn.addEventListener("click", createDocument);
clearBtn.addEventListener("click", () => void clearCurrentDocument());
openBtn.addEventListener("click", () => fileInput.click());
saveBtn.addEventListener("click", saveFile);
copyBtn.addEventListener("click", () => void copyAll());
exportBtn.addEventListener("click", exportAll);
importBtn.addEventListener("click", () => importInput.click());

editor.addEventListener("input", onEditorChanged);
// Selection-aware stats and caret position.
document.addEventListener("selectionchange", () => {
  if (document.activeElement === editor) updateStats();
});
editor.addEventListener("blur", () => {
  statPosEl.textContent = "";
  setTimeout(updateStats, 0);
});
editor.addEventListener("focus", updateStats);

fileInput.addEventListener("change", () => {
  const files = Array.from(fileInput.files ?? []);
  if (files.length) void openFiles(files);
  fileInput.value = "";
});

importInput.addEventListener("change", () => {
  const file = importInput.files?.[0];
  if (file) void importBackup(file);
  importInput.value = "";
});

/* ------------------------------------------------------------------ */
/* Keyboard shortcuts                                                  */
/* ------------------------------------------------------------------ */

function isTypingTarget(el: Element | null): boolean {
  return !!el && (el instanceof HTMLTextAreaElement || el instanceof HTMLInputElement || el instanceof HTMLSelectElement || (el as HTMLElement).isContentEditable);
}

document.addEventListener("keydown", (e) => {
  if (palette.isOpen) return; // the palette handles its own keys
  const meta = e.metaKey || e.ctrlKey;

  if (e.key === "Escape") {
    if (!aspectMenu.hidden) {
      closeAspectMenu(true);
      return;
    }
    if (!confirmOverlay.hidden) {
      settleConfirm(false);
      return;
    }
    if (drawerQuery.matches && sidebar.classList.contains("open")) {
      closeSidebarDrawer(true);
      return;
    }
    if (focusMode) setFocusMode(false);
    return;
  }

  if (!meta) {
    if (e.key === "Tab") {
      const layer = anyOpenLayer();
      if (layer) trapFocus(layer, e);
    } else if (e.key === "?" && !isTypingTarget(document.activeElement) && confirmOverlay.hidden) {
      e.preventDefault();
      palette.open(">");
    } else if (e.key === "F2" && !e.altKey && confirmOverlay.hidden && activeId) {
      e.preventDefault();
      startRename(activeId);
    }
    return;
  }

  const key = e.key.toLowerCase();
  if (key === "k" || (key === "p" && e.shiftKey)) {
    e.preventDefault();
    if (!confirmOverlay.hidden) return;
    palette.open(key === "p" ? ">" : "");
  } else if (key === "s" && !e.shiftKey) {
    e.preventDefault();
    saveFile();
  } else if (key === "n" && !e.shiftKey) {
    e.preventDefault();
    createDocument();
  } else if (key === "l" && e.shiftKey) {
    e.preventDefault();
    toggleOneLinerPanel();
  } else if (key === "f" && e.shiftKey) {
    e.preventDefault();
    setFocusMode(!focusMode);
  }
});

/* ------------------------------------------------------------------ */
/* Durability: flush on hide, sync between tabs                        */
/* ------------------------------------------------------------------ */

window.addEventListener("beforeunload", flushAutosave);
window.addEventListener("pagehide", flushAutosave);
document.addEventListener("visibilitychange", () => {
  if (document.visibilityState === "hidden") flushAutosave();
});

/**
 * Another tab wrote the document set. Adopt it so this tab never writes a
 * stale copy back, while keeping any unsaved edits of the active document.
 */
window.addEventListener("storage", (e) => {
  if (e.key !== DOCS_KEY || !e.newValue) return;
  let incoming;
  try {
    incoming = parseDocStore(e.newValue);
  } catch {
    return;
  }
  if (!incoming) return;
  const current = activeDoc();
  const next = incoming.docs;
  if (current && !next.some((d) => d.id === current.id)) {
    if (pendingSave || current.text !== "") next.unshift(current); // keep what we're editing
  }
  const updatedActive = next.find((d) => d.id === activeId);
  docs = next;
  if (!updatedActive) {
    activeId = docs[0]!.id;
    const a = docs[0]!;
    fileName = a.name;
    loadDocIntoEditor(a);
  } else if (pendingSave) {
    updatedActive.text = editor.value; // our in-flight edits win for the open doc
  } else if (updatedActive.text !== editor.value) {
    const { selectionStart, selectionEnd } = editor;
    editor.value = updatedActive.text;
    editor.setSelectionRange(Math.min(selectionStart, editor.value.length), Math.min(selectionEnd, editor.value.length));
    updateStats();
  }
  fileName = activeDoc()?.name ?? null;
  updateFileName();
  renderDocList();
});

/* ------------------------------------------------------------------ */
/* Boot                                                                */
/* ------------------------------------------------------------------ */

injectIcons();
const aspectPrefs = readPref(ASPECT_KEY, { style: "basic", tone: "cream" });
tone = TONES.includes(aspectPrefs.tone) ? aspectPrefs.tone : "cream";
style = STYLES.includes(aspectPrefs.style) ? aspectPrefs.style : "basic";
applyTheme(currentTheme(), false);
applyAspectState();
applyTypePrefs();
panelPrefs = readPref(PANEL_KEY, { sidebarCollapsed: false, onelinerCollapsed: false });
applyPanelState();
runConversion();
paletteBtn.title = `Search & commands (${kbd("⌘K")})`;
for (const [el, s] of [[newBtn, "⌘N"], [newDocBtn, "⌘N"], [saveBtn, "⌘S"]] as const) {
  el.title = el.title.replace(/\(.*\)/, `(${kbd(s)})`);
}
focusToggle.querySelector("kbd")!.textContent = kbd("⌘⇧F");

const loaded = loadDocs();
if (loaded && loaded.docs.length > 0) {
  docs = loaded.docs;
  activeId = loaded.activeId;
  const active = activeDoc() ?? docs[0]!;
  activeId = active.id;
  fileName = active.name;
  loadDocIntoEditor(active);
  if (active.text !== "") flashSaved("Draft restored");
} else {
  const doc: Doc = { id: uid(), name: null, text: "", updatedAt: Date.now() };
  docs = [doc];
  activeId = doc.id;
  saveStore();
}
updateFileName();
renderDocList();
updateStats();
