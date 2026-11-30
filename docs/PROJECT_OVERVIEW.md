# EdiText — Project Overview

> A snapshot of what EdiText is, how it works, and where it stands (UX, UI, tech, code). Written as a reference for contributors and for planning improvements.

## 1. What it is

EdiText is a **minimalist, browser-only plain-text editor** with one signature extra: a **Text → One-Liner converter** that collapses multiline text into one continuous line. Tagline: *"Simple text. Nothing else."*

- No backend, no accounts, no tracking. Everything lives in `localStorage`.
- Deployed as a static site to GitHub Pages (`/EdiText/` base path) on every push to `main`.

## 2. Features

| Area | What exists today |
| --- | --- |
| **Editor** | A single full-height `<textarea>`; native undo/redo, spellcheck on, placeholder "Start typing…". |
| **Documents sidebar** (left) | List of all local documents sorted by last update; title = file name or first line; relative timestamps ("5m ago"); delete with confirmation (skipped for empty docs); always keeps at least one doc. |
| **One-Liner panel** (right) | "Paste text" input → live "Result" (read-only) + "Copy result" button. Handles `\r\n`, `\r`, `\n`, blank-line runs, surrounding whitespace. Never changes wording. |
| **Retractable columns** | Both side columns collapse to a slim rail via in-column chevrons; clicking the rail reopens; state persisted. On ≤720px the sidebar becomes a slide-in drawer with a scrim. |
| **Stats** | Live `lines · words · characters` in the status bar. |
| **Autosave** | Debounced (450 ms) per-document save; "Auto-saved" / "Draft restored" indicator; flush on `beforeunload` and on doc switch. Migrates the legacy single-draft format. |
| **Files** | Open `.txt` via picker or drag-and-drop anywhere (opens as a new doc); Save downloads a `.txt` Blob. |
| **Clipboard** | Copy whole document; async Clipboard API with `execCommand("copy")` fallback. |
| **Clear** | Clears editor via `execCommand` so undo still works; confirmation dialog. |
| **Theming ("Aspects")** | Day/night toggle; 5 tones (cream, blue, green, red, white) × day/night; 4 full "styles" (Cyberpunk, Windows 98, Paper, Console). Logo and favicon are re-tinted from CSS variables. A pre-paint inline script in `index.html` applies stored theme to avoid flashes. |
| **Shortcuts** | ⌘/Ctrl+S save, ⌘/Ctrl+N new doc, ⌘/Ctrl+⇧+L toggle One-Liner, Esc closes menus/drawer/dialog. |
| **Accessibility** | ARIA labels on all icon buttons, `role="listbox"` doc list with keyboard Enter/Space, `alertdialog` confirm with focus trap and focus restore, `aria-live` toast + save status. |

## 3. How it works

```
index.html  ──(pre-paint script sets data-theme / data-tone / data-style on <html>)
   │
   └─ src/main.ts  (single module, imperative DOM wiring)
        ├─ state: docs[], activeId, fileName, pendingSave, timers
        ├─ editor input → updateStats() + scheduleAutosave() + live sidebar title
        ├─ storage.ts  → loadDocs()/saveDocs() → localStorage["editext.docs.v1"]
        ├─ convert.ts  → toOneLiner()   (pure)
        ├─ stats.ts    → getStats()     (pure)
        ├─ icons.ts    → inline Lucide-style SVG strings + injectIcons() for [data-icon]
        └─ style.css   → design tokens on :root, overridden per theme/tone/style
```

**Persistence keys:** `editext.docs.v1` (documents), `editext.theme`, `editext.aspect.v1`, `editext.panels.v1`, legacy `editext.draft.v1`.

**Theming model:** all visual decisions flow from CSS custom properties (`--bg`, `--ink`, `--surface`, `--accent`, `--logo-*`, etc.). Tones and styles are attribute selectors on `<html>` that redefine those tokens; styles add a few component-level overrides (bevels for Win98, scanlines for Console/Cyberpunk, serif for Paper). The day/night button is disabled while a non-basic style is active.

## 4. UX status

**Strengths**
- Very low friction: open the page and type. Autosave with clear feedback.
- Consistent confirmation and toast patterns; undo preserved for destructive editor actions.
- Thoughtful edge handling (private-mode storage, clipboard fallback, file-type validation, drag-depth counting).

**Gaps / friction observed**
- **No search** across documents; the list becomes hard to scan as it grows.
- **No rename**: titles are the file name or first line only.
- **No find/replace** inside the editor.
- **One-Liner is input-only**: you can't send the editor's current text (or selection) to it, and there are no options (e.g. separator, keep paragraphs).
- Stats lack **reading time** and **selection counts**.
- **No backup/export** of all documents — clearing site data loses everything.
- Discoverability of shortcuts is low (only in tooltips/README); no help/shortcut sheet.
- **Mobile**: the toolbar overflows at 390px (the palette button is clipped), and the One-Liner panel stacks below the editor, pushing it far down.
- Deleting a document is irreversible (no undo toast).

## 5. UI status

- Polished "Apple-flavored" look: cream surfaces, glassmorphism (`backdrop-filter`) with a fallback, hairline borders, soft ambient color blobs, restrained motion.
- Three-column layout at desktop: equal-width side columns (~260px) around a centered editor card.
- Rich theme matrix (5 tones × 2 modes + 4 styles) all driven by tokens; logo/favicon follow the theme.
- Status bar is minimal (stats left, save state right).
- Editor typography is fixed (no font-size / width / line-height controls; no focus mode).

## 6. Tech stack

| Concern | Choice |
| --- | --- |
| Language | TypeScript 5 (strict, `noUncheckedIndexedAccess`) |
| Build | Vite 5 (`base: "/EdiText/"`) |
| Framework | None — vanilla DOM APIs |
| Styling | Single hand-written CSS file with custom properties |
| Icons | Inline SVG strings (Lucide paths) |
| Tests | `node logic.test.ts` (Node's native TS type stripping) — 18 checks for `toOneLiner` and `getStats` |
| CI/CD | GitHub Actions → GitHub Pages |
| Bundle | ~17 KB JS / ~40 KB CSS (≈6.4 KB / 9.4 KB gzip) |

## 7. Code organization

```
EdiText/
├── .github/workflows/deploy.yml   # Build + deploy to GitHub Pages
├── index.html                     # All markup + pre-paint theme script
├── public/favicon.svg
├── logic.test.ts                  # Pure-logic tests
├── src/
│   ├── main.ts      (~920 lines)  # Everything UI: state, docs, sidebar, panels, theme, aspect menu, DnD, shortcuts, boot
│   ├── convert.ts                 # toOneLiner()
│   ├── stats.ts                   # getStats()
│   ├── storage.ts                 # Doc model, load/save, legacy migration, uid()
│   ├── icons.ts                   # SVG icon registry + injector
│   └── style.css    (~2,070 lines)# Tokens, components, tones, styles, responsive
└── vite.config.ts / tsconfig.json
```

**Observations**
- Pure logic is cleanly separated and tested; UI logic is concentrated in one large `main.ts` organized by comment banners.
- No UI/integration tests.
- State is module-level mutable variables; rendering is manual (`renderDocList()` rebuilds the list).
- CSS is well-tokenized, which makes new themes cheap but the file is large.

## 8. Running

```bash
npm install
npm run dev      # http://localhost:5173/EdiText/
npm test
npm run build    # tsc + vite build → dist/
```
