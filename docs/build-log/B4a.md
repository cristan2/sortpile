# B4a · Board shell: Boards and Lists

- **Goal:** the owner can create, rename, delete, reorder and switch Boards, and add, rename and delete Lists, with undo. It all survives a reload (§3.1, §3.2, §7.1, §7.5).
- **Model:** Opus. This sets the web app's structure (state wiring, components, CSS conventions) that every later UI step follows.
- **Where to look:**
  - `packages/core` (B1–B3): operations, `History`, `Storage`.
  - `packages/web/src/storage/` (B2).
  - `docs/SPEC.md` §1 (principles 1 and 6), §3, §7.1, §7.5.
  - `C:\Proiecte\steam-wishlist-demos\static\board.html`: **UX reference only** for density and feel (ADR 0003). Don't copy code.
- **Do:**
  1. Create one app store in `web` that holds the `State`, runs operations through `History`, writes through `Storage`, and exposes Svelte 5 runes-based state to components. Components never change state directly.
  2. Build the layout of §7.1: the top bar with the boards menu (list of Boards, create, rename inline, delete with confirmation, drag-free reorder with up/down for now; B5 adds dragging), Board name, compact toggle (stored on the Board), and the horizontal List area. Leave space for the Piles panel on the left (B6).
  3. Lists: an "add list" control at the end, inline rename on click, delete from a small menu, and List width 260 px *(default)* as a CSS custom property.
  4. Empty states: no Boards ("Create your first board"), a Board with no Lists.
  5. Keyboard: Ctrl+Z, Ctrl+Y and Ctrl+Shift+Z for undo/redo, ignored while typing in an input. Esc cancels inline edits.
  6. Add plain CSS with custom properties, light and dark themes following `prefers-color-scheme` plus a setting, the system font stack, and no transitions.
  7. Add Playwright tests: create two Boards, switch, rename, delete; add, rename and delete Lists; undo a List delete; reload and see everything kept.
- **Done when:**
  - [x] The Playwright tests above pass, and `npm run check` passes.
  - [x] No component imports `Storage` or calls `apply` directly.
- **Notes:**
  - The compact toggle is a new core operation, `setBoardCompact`, so it is undoable like any change to a Board (§9.1). Opening a Board and the theme are Settings changes outside the history (§9.2), stored with `write({ settings })`.
  - The store is two layers: `Session` (plain TypeScript, tested in Vitest with `MemoryStorage`) and `AppStore` (runes), because Vitest doesn't compile runes. Later UI state that needs storing goes into `Session` first.
  - Components build `Operation` objects and pass them to `store.do`; the store has no method per operation, since operations are already plain data.
  - Creating a Board from the UI also opens it; the `createBoard` operation opens only the first Board.
  - The theme setting sits in the boards menu until a settings panel exists.
  - Errors: an impossible operation or a failed write shows a dismissable banner, and a failed `load` shows `StartupError` instead of the app. After a failed write the screen stays ahead of the store, with no retry.
  - Not done: the About panel's persistence notice (§11.2), which belongs with the About panel.
  - Open: undo can change a Board that isn't open (e.g. undoing a List delete after switching Boards), with nothing on screen showing it.
  - Menus are plain panels of buttons reached with Tab, not ARIA menus with arrow keys.
