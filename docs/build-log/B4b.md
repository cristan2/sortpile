# B4b · Cards: face, add box, editor, search

- **Goal:** the owner can add Cards by typing or pasting one or many lines, see them, open their links, edit the title override and note, delete them, and find them with `/` search (§3.3, §7.3, §7.4, §7.5, §10.1 text field only).
- **Model:** Sonnet.
- **Where to look:**
  - `packages/web/src/` (B4a): app store, List component, CSS conventions.
  - `packages/core/src/ops/` (B1): `addItemsFromLines`, `editCard`, `editItem`, `deleteCard`.
  - `docs/SPEC.md` §3.3, §5.1, §7.3, §7.4.
- **Do:**
  1. Card component, normal and compact faces (§7.3). This milestone has no previews, so a URL Item shows its host and path (§5.1) and a Plain-text Item shows its text. Reserve the image slot and rating line in the markup so T8 only fills them. Show the `#N` Rank-on-list badge and a note icon.
  2. Clicking a URL Card's title opens the Target URL in a new tab (`rel="noopener"`).
  3. Add box at the bottom of each List (§7.4): Enter adds, Shift+Enter adds a new line, and pasting several lines adds one Card per line, all as one operation.
  4. Card editor, opened by double-click: title override, note, and the Item's own text or Target URL in a separate "Item" section, with a note that Item changes show on every Board. Esc or Cancel discards, Save applies one operation.
  5. Delete: a hover ✕ on the Card, and the Delete key on a focused Card (Cards are focusable).
  6. Search: a text input in the top bar, focused by `/`, that hides Cards whose title, override, note or text doesn't contain the query (case-insensitive). Esc clears it. This is the first piece of §10. Keep its matching function in core, so that milestone V extends it rather than replacing it.
  7. Add Playwright tests: paste 3 lines (2 URLs, 1 text) → 3 Cards; edit a note; delete with the key; search hides and Esc restores; undo the paste.
- **Done when:**
  - [ ] The Playwright tests above pass, and `npm run check` passes.
- **Notes:**
