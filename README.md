# EdiText

EdiText is a minimalist plain-text editor for `.txt` files with one signature extra: a **Text → One-Liner** converter that collapses multiline text into a single continuous line. It runs entirely in your browser — no backend, no accounts, no tracking.

## Features

- **Minimal plain-text editor** — a distraction-free writing surface. No fonts, no formatting, no clutter.
- **Three-column layout** — the editor sits centered between a **documents sidebar** on the left and a **One-Liner panel** on the right. Both columns are equal-width and retract via their own in-column toggle button (which flips direction to reopen) or <kbd>⌘/Ctrl ⇧ L</kbd> for the right one. A collapsed column is inert, and **clicking anywhere on its slim rail reopens it**.
- **Aspects** — a palette button opens the aspect picker: five **tones** (cream, blue, green, red, white) each with day and night modes, plus four overhauled **styles** (Cyberpunk, Windows 98, Paper, Console). Tone options appear only while the **Basic** style is active; tones and styles are independent and remembered.
- **Documents sidebar** — every draft and opened file is kept on the left (a slide-in drawer on mobile); switch between them instantly, and each one autosaves independently.
- **Command palette** — <kbd>⌘/Ctrl K</kbd> searches every document (titles *and* contents) and every command, with shortcuts shown inline. Press <kbd>?</kbd> for commands only.
- **Text transforms** — sort lines, remove duplicate/empty lines, trim trailing whitespace, UPPER/lower/Title case, join lines — on the selection or the whole document, always undoable.
- **Rename documents** — double-click a document (or press <kbd>F2</kbd>) to give it a name; it becomes the `.txt` file name too.
- **Undo delete** — deleting a document is instant and offers **Undo** in the toast.
- **Live statistics** — lines · words · characters · reading time, selection counts while text is selected, and caret line/column.
- **Typography & focus mode** — Sans / Serif / Mono, three text sizes and three line widths in the aspect menu; <kbd>⌘/Ctrl ⇧ F</kbd> hides everything but your words while you type.
- **Backups** — *Export all* downloads a JSON backup of every document; *Import* merges one back without overwriting newer text.
- **Never silently loses work** — failed saves (full or blocked storage) are shown in the status bar with a one-click export; a damaged store is set aside rather than overwritten; edits flush when the tab is hidden; tabs stay in sync with each other.
- **One-Liner panel** — paste multiline text on the right (or pull the editor's selection with **From editor** / <kbd>⌘/Ctrl ⇧ L</kbd>), get it back as one line as you type, then **Copy** it or **Insert** it back into the editor. Options: join with space, comma, semicolon, pipe or nothing; strip list bullets.
- **Day / night mode** — a toolbar toggle switches between warm light and dark themes; your preference is remembered.
- **Open & save `.txt`** — everything happens locally via the File API and Blob downloads.
- **Drag & drop** — drop a `.txt` file anywhere on the page to open it.
- **Autosave** — your draft is preserved in `localStorage` (debounced) and restored on reload.
- **Copy** — one click copies the whole document or just the one-liner result.
- **Keyboard shortcuts** — native editing behavior plus app-level save/open-converter shortcuts.

## Keyboard shortcuts

| Shortcut | Action |
| --- | --- |
| <kbd>⌘/Ctrl</kbd> + <kbd>S</kbd> | Download the document as `.txt` |
| <kbd>⌘/Ctrl</kbd> + <kbd>N</kbd> | Create a new document |
| <kbd>⌘/Ctrl</kbd> + <kbd>K</kbd> | Command palette & document search |
| <kbd>?</kbd> | Command list (when not typing) |
| <kbd>⌘/Ctrl</kbd> + <kbd>⇧</kbd> + <kbd>L</kbd> | Show / hide the One-Liner panel (sends the selection along) |
| <kbd>⌘/Ctrl</kbd> + <kbd>⇧</kbd> + <kbd>F</kbd> | Focus mode |
| <kbd>F2</kbd> | Rename the current document |
| <kbd>Esc</kbd> | Close menus, palette, drawer, dialog, or focus mode |
| <kbd>⌘/Ctrl</kbd> + <kbd>A/C/X/V/Z</kbd> | Native select, copy, cut, paste, undo |

## Run locally

```bash
npm install
npm run dev       # dev server at http://localhost:5173
```

## Build for production

```bash
npm run build     # type-checks, then outputs static files to dist/
npm run preview   # serve the production build locally
npm test          # run the conversion/stats logic checks
```

## Deploying to GitHub Pages

Deployment is automated with GitHub Actions (`.github/workflows/deploy.yml`). Every push to `main` builds the site and deploys it to:

```
https://<owner>.github.io/EdiText/
```

The Vite `base` is set to `/EdiText/` in `vite.config.ts` to match the project-page URL. Make sure **Settings → Pages → Source → GitHub Actions** is enabled on the repository.

## Project structure

```
EdiText/
├── .github/workflows/deploy.yml   # Build + deploy to GitHub Pages
├── index.html                     # App markup (single page)
├── public/favicon.svg             # Brand mark
├── src/
│   ├── main.ts                    # App wiring: editor, panels, shortcuts, DnD
│   ├── palette.ts                 # Command palette UI
│   ├── fuzzy.ts                   # Fuzzy matcher for the palette
│   ├── transforms.ts              # Pure line/case transforms
│   ├── convert.ts                 # Text → One-Liner transformation (+ options)
│   ├── stats.ts                   # Counters, reading time, caret position
│   ├── storage.ts                 # Persistence, backups, merge, corruption guard
│   ├── icons.ts                   # Inline SVG icon set
│   └── style.css                  # Design system (cream + glassmorphism)
├── docs/PROJECT_OVERVIEW.md       # Architecture, UX/UI status, roadmap
├── vite.config.ts                 # base: /EdiText/
└── tsconfig.json
```

## Browser support

Modern Safari, Chrome, Firefox, and Edge. Glassmorphism degrades gracefully where `backdrop-filter` is unavailable, and clipboard access falls back to a legacy path when needed.

## Privacy

All text stays in your browser. Nothing is uploaded, logged, or shared — autosave uses only your device's `localStorage`.
