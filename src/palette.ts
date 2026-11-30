import { fuzzyScore } from "./fuzzy";
import { icons } from "./icons";

export interface PaletteItem {
  id: string;
  group: "Documents" | "Commands";
  label: string;
  /** Secondary line (doc snippet) or right-aligned hint. */
  detail?: string;
  /** Extra text searched but not shown (doc body, keywords). */
  keywords?: string;
  shortcut?: string;
  icon?: string;
  active?: boolean;
  run: () => void;
}

interface Options {
  overlay: HTMLElement;
  input: HTMLInputElement;
  list: HTMLUListElement;
  getItems: () => PaletteItem[];
  onOpen?: () => void;
  onClose?: (restoreFocus: boolean) => void;
}

const MAX_DOCS_EMPTY = 6;
const MAX_RESULTS = 40;

/** Keyboard-first command palette / document switcher. */
export class Palette {
  private o: Options;
  private results: PaletteItem[] = [];
  private index = 0;
  private items: PaletteItem[] = [];

  constructor(o: Options) {
    this.o = o;
    o.input.addEventListener("input", () => {
      this.index = 0;
      this.render();
    });
    o.input.addEventListener("keydown", (e) => this.onKey(e));
    o.overlay.addEventListener("mousedown", (e) => {
      if (e.target === o.overlay) this.close();
    });
    o.list.addEventListener("mousemove", (e) => {
      const li = (e.target as HTMLElement).closest<HTMLElement>("[data-index]");
      if (!li) return;
      const i = Number(li.dataset.index);
      if (i !== this.index) {
        this.index = i;
        this.highlight(false);
      }
    });
    o.list.addEventListener("click", (e) => {
      const li = (e.target as HTMLElement).closest<HTMLElement>("[data-index]");
      if (li) this.runAt(Number(li.dataset.index));
    });
  }

  get isOpen(): boolean {
    // The overlay stays un-hidden briefly while it fades out; only "open" counts.
    return this.o.overlay.classList.contains("open");
  }

  open(query = ""): void {
    this.items = this.o.getItems();
    this.o.input.value = query;
    this.index = 0;
    this.o.onOpen?.();
    this.o.overlay.hidden = false;
    void this.o.overlay.offsetWidth;
    this.o.overlay.classList.add("open");
    this.render();
    this.o.input.focus();
    this.o.input.setSelectionRange(query.length, query.length);
  }

  close(restoreFocus = true): void {
    if (!this.isOpen) return;
    this.o.overlay.classList.remove("open");
    setTimeout(() => {
      if (!this.o.overlay.classList.contains("open")) this.o.overlay.hidden = true;
    }, 260);
    this.o.onClose?.(restoreFocus);
  }

  private filter(): PaletteItem[] {
    const raw = this.o.input.value;
    const commandsOnly = raw.trimStart().startsWith(">");
    const q = (commandsOnly ? raw.trimStart().slice(1) : raw).trim();
    const pool = commandsOnly ? this.items.filter((i) => i.group === "Commands") : this.items;

    if (q === "") {
      const docs = commandsOnly ? [] : pool.filter((i) => i.group === "Documents").slice(0, MAX_DOCS_EMPTY);
      return [...docs, ...pool.filter((i) => i.group === "Commands")];
    }

    const scored: { item: PaletteItem; score: number }[] = [];
    for (const item of pool) {
      let score = fuzzyScore(q, item.label);
      if (score < 0 && item.keywords) {
        // Body/keyword matches only count as plain substring hits, ranked lower.
        const hit = item.keywords.toLowerCase().indexOf(q.toLowerCase());
        if (hit >= 0) score = 40 - Math.min(hit / 200, 30);
      }
      if (score >= 0) scored.push({ item, score: score + (item.group === "Documents" ? 5 : 0) });
    }
    scored.sort((a, b) => b.score - a.score);
    // Keep groups contiguous: documents first, then commands, each by score.
    const top = scored.slice(0, MAX_RESULTS).map((s) => s.item);
    return [...top.filter((i) => i.group === "Documents"), ...top.filter((i) => i.group === "Commands")];
  }

  private render(): void {
    this.results = this.filter();
    const list = this.o.list;
    list.textContent = "";
    if (this.results.length === 0) {
      const empty = document.createElement("li");
      empty.className = "palette-empty";
      empty.textContent = `No matches for “${this.o.input.value.replace(/^>/, "").trim()}”`;
      list.appendChild(empty);
      this.o.input.removeAttribute("aria-activedescendant");
      return;
    }
    let lastGroup = "";
    this.results.forEach((item, i) => {
      if (item.group !== lastGroup) {
        lastGroup = item.group;
        const head = document.createElement("li");
        head.className = "palette-group";
        head.setAttribute("role", "presentation");
        head.textContent = item.group;
        list.appendChild(head);
      }
      const li = document.createElement("li");
      li.className = "palette-item";
      li.id = `palette-opt-${i}`;
      li.dataset.index = String(i);
      li.setAttribute("role", "option");
      const ic = document.createElement("span");
      ic.className = "ic palette-ic";
      ic.innerHTML = icons[item.icon ?? (item.group === "Documents" ? "file" : "command")] ?? "";
      const main = document.createElement("span");
      main.className = "palette-main";
      const label = document.createElement("span");
      label.className = "palette-label";
      label.textContent = item.label;
      main.appendChild(label);
      if (item.detail) {
        const d = document.createElement("span");
        d.className = "palette-detail";
        d.textContent = item.detail;
        main.appendChild(d);
      }
      li.append(ic, main);
      if (item.active) {
        const tag = document.createElement("span");
        tag.className = "palette-tag";
        tag.textContent = "Open";
        li.appendChild(tag);
      }
      if (item.shortcut) {
        const k = document.createElement("kbd");
        k.className = "palette-kbd";
        k.textContent = item.shortcut;
        li.appendChild(k);
      }
      list.appendChild(li);
    });
    this.highlight(true);
  }

  private highlight(scroll: boolean): void {
    const opts = this.o.list.querySelectorAll<HTMLElement>(".palette-item");
    opts.forEach((el, i) => {
      const on = i === this.index;
      el.classList.toggle("selected", on);
      el.setAttribute("aria-selected", String(on));
      if (on) {
        this.o.input.setAttribute("aria-activedescendant", el.id);
        if (scroll) el.scrollIntoView({ block: "nearest" });
      }
    });
  }

  private runAt(i: number): void {
    const item = this.results[i];
    if (!item) return;
    this.close(false);
    item.run();
  }

  private onKey(e: KeyboardEvent): void {
    const n = this.results.length;
    if (e.key === "ArrowDown" || (e.ctrlKey && e.key === "n")) {
      e.preventDefault();
      if (n) this.index = (this.index + 1) % n;
      this.highlight(true);
    } else if (e.key === "ArrowUp" || (e.ctrlKey && e.key === "p")) {
      e.preventDefault();
      if (n) this.index = (this.index - 1 + n) % n;
      this.highlight(true);
    } else if (e.key === "Enter") {
      e.preventDefault();
      this.runAt(this.index);
    } else if (e.key === "Escape") {
      e.preventDefault();
      e.stopPropagation();
      this.close();
    } else if (e.key === "Tab") {
      e.preventDefault(); // focus stays in the palette
    }
  }
}
