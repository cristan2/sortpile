# Usability

Frozen on 2026-12-28 as part of the [history](README.md): don't build from it. Open work is in the [backlog](../BACKLOG.md).

Its steps' IDs started with `U`.

Small UI and UX improvements and additions that stand on their own. Unlike the other milestones, this one is outside the roadmap's order: no other milestone waits on it, and it waits on none, so a step is taken whenever it is Ready. A standalone UI or UX improvement or fix planned from now on gets a U step here, not a step in whichever milestone is open. SPEC: §3.3, §3.6, §7.2, §7.4, §7.5, §7.6, §7.7, §7.8, §7.9, §7.11, §11.5, §13.1.

Planned on 2026-12-19 with the owner. U1 and U2 can run in parallel. U3 waits for U2, which changes the same Card model and face. U5, planned later the same day, waits for U3, which changes the same Card markup. U4 waits for U1, U3 and U5, so that the list of shortcuts it ships is whole. U6, from the owner's feedback on U3, waits for U5 too, and can run in parallel with U4. U7, planned on 2026-12-21 from the owner's request, stands alone. U8, planned the same day, waits for U4 and U7, whose Help entry and create-pile style it builds on. U9 and U10, planned later on 2026-12-21 for changes already made from the owner's requests, stand alone. U11, from the owner's feedback on U9 the same day, waits for U9. U12, planned later the same day from the owner's request, stands alone. U13, planned the same day after U12, waits for it: its tips first show on U12's starter Board. U14, planned the same day from the owner's request, stands alone. So does U15, planned on 2026-12-22 from the owner's request. U16, planned the same day from the owner's request, waits for U15, which changes the same Card editor. U17, planned the same day from the owner's request, stands alone. So does U18, planned later the same day. U20, planned on 2026-12-23 from the owner's request, stands alone. So do U21 and U22, planned the same day. U23, planned on 2026-12-26 from the owner's request, waits for U17, whose search it uses. U24, planned the same day, stands alone. So does U25, planned later the same day from the owner's request; V5, which filters and sorts by what it adds, waits for it. U26, planned on 2026-12-27 from the owner's request, stands alone. U33, U34 and U35, planned on 2026-12-28 from the owner's request, belong together: U34 waits for U33, whose choice of target and popup it uses, and for U35, whose buttons are a phone's only undo. U38, planned the same day from the owner's request, stands alone. So does U40, planned the same day from failures of the performance tests.

| ID | Step | Track | Owner | Depends on | Status |
|---|---|---|---|---|---|
| U1 | [Improvement - Ctrl+Enter adds a Card and opens its editor](../build-log/U1.md) | Web | Agent | B4b | Done |
| U2 | [Card colours: muted presets and a custom colour](../build-log/U2.md) | Shared | Agent | I16 | Done |
| U3 | [Checked Cards: struck through, muted, and out of the List total](../build-log/U3.md) | Shared | Agent | U2, V4 | Done |
| U4 | [Help: every shortcut and gesture, from the boards menu or `?`](../build-log/U4.md) | Web | Agent | U1, U3, U5 | Done |
| U5 | [Improvement - A Card's `<` moves it back to its Pile, and says what Ctrl+click deletes](../build-log/U5.md) | Web | Agent | U3 | Done |
| U6 | [Improvement - Checked Cards recede: dimmer text on a grey background](../build-log/U6.md) | Shared | Agent | U3, U5 | Moved to [UI/UX](../areas/ui-ux.md) |
| U7 | [Improvement - The Piles panel gets a title bar that collapses it](../build-log/U7.md) | Web | Agent | B4b | Done |
| U8 | [The main menu: renamed, regrouped, and a Source support list](../build-log/U8.md) | Web | Agent | U4, U7 | Done |
| U9 | [Improvement - Hover cues and a grab cursor show what can be dragged](../build-log/U9.md) | Web | Agent | — | Done |
| U10 | [Fix - The duplicate marker sits under the Rank badge](../build-log/U10.md) | Web | Agent | — | Done |
| U11 | [Improvement - The hover cue darkens the background, not the border](../build-log/U11.md) | Web | Agent | U9 | Done |
| U12 | [First-time onboarding improvements](../build-log/U12.md) | Shared | Agent | — | Done |
| U13 | [Improvement - An empty Board shows a few things to try](../build-log/U13.md) | Web | Agent | U12 | Done |
| U14 | [Improvement - The List menu loses its "Stack into column" entries, and its entries line up left](../build-log/U14.md) | Web | Agent | — | Done |
| U15 | [Improvement - List colours, a live colour preview, and links to the project on GitHub](../build-log/U15.md) | Shared | Agent | — | Done |
| U16 | [Improvement - A Plain-text Item can be given a Target URL](../build-log/U16.md) | Shared | Agent | U15 | Done |
| U17 | [Improvement - One search box finds Items across all Piles](../build-log/U17.md) | Web | Agent | — | Done |
| U18 | [Improvement - A phone layout: taller Pile rows and Cards, narrower Lists](../build-log/U18.md) | Web | Agent | — | Done |
| U19 | [Fix - Win back the render margin of the performance budget again](../build-log/U19.md) | Web | Agent | — | Done |
| U20 | [Improvement - Piles can be reordered by dragging, and Refresh moves into the Pile menu](../build-log/U20.md) | Shared | Agent | — | Done |
| U21 | [Improvement - An X in every search box clears it](../build-log/U21.md) | Web | Agent | — | Done |
| U22 | [Improvement - A Pile's header row can have a colour](../build-log/U22.md) | Shared | Agent | — | Done |
| U23 | [Improvement - A List's add box suggests Items from the Piles](../build-log/U23.md) | Web | Agent | U17 | Done |
| U24 | [Fix - An emptied Steam wishlist refreshes to an empty Pile](../build-log/U24.md) | Server | Agent | — | Done |
| U25 | [Improvement - Cards show how long a game takes to complete](../build-log/U25.md) | Shared | Agent | G2, G5 | Done |
| U26 | [Improvement - A Pile's last refresh turns orange, then red, as it gets old](../build-log/U26.md) | Web | Agent | — | Done |
| U27 | [Fix - Steam games without the newest store facts are fetched again at once](../build-log/U27.md) | Shared | Agent | V6 | Done |
| U28 | [Improvement - The search of all Piles shows every Pile with a match, and each one collapses](../build-log/U28.md) | Web | Agent | V8 | Done |
| U29 | [Fix - A Pile row's warning mark can be read, not covered by its ✕](../build-log/U29.md) | Web | Agent | — | Done |
| U30 | [Fix - The search of all Piles shows Piles as the panel does, and keeps the focused row in view](../build-log/U30.md) | Web | Agent | U28 | Done |
| U31 | [Fix - A text or CSV file padded with NULs at its end is read](../build-log/U31.md) | Web | Agent | — | Done |
| U32 | [Improvement - Narrow Lists and a narrow Piles panel stack their Cards and rows, as on a phone](../build-log/U32.md) | Web | Agent | — | Done |
| U33 | [Improvement - The keyboard moves Cards and Pile Items between Lists](../build-log/U33.md) | Web | Agent | — | Done |
| U34 | [Improvement - On a touch screen, a picked-up Card or Pile Item can be flicked to the next List](../build-log/U34.md) | Web | Agent | U33, U35 | Done |
| U35 | [Improvement - Undo and Redo buttons in the top bar](../build-log/U35.md) | Web | Agent | — | Done |
| U36 | [Improvement - A Board can be locked against changes](../build-log/U36.md) | Shared | Agent | — | Done |
| U37 | [Fix - On a locked Board, a Card's Price reaches the Card's right edge](../build-log/U37.md) | Web | Agent | U36 | Done |
| U38 | [Improvement - Each Board chooses which Piles show](../build-log/U38.md) | Shared | Agent | — | Done |
| U39 | [Improvement - A shorter press picks up a Card or Pile Item on a touch screen](../build-log/U39.md) | Web | Agent | U34 | Done |
| U40 | [Fix - Find out why the render tests go over their budget now and then](../build-log/U40.md) | Web | Agent | — | Done |
