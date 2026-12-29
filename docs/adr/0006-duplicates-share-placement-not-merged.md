# Duplicates share their placement instead of being merged

The same game or film often reaches sortpile from several Piles: the Steam wishlist and the GOG library, a Letterboxd list and the diary, or a store page added by hand. The first design merged Duplicates into one Item with an origin per Source, at import or with Merge with…, and could split them apart again with Unmerge. The owner rejected that in the milestone G planning (2026-12-14). A merged Item turns up in Piles where the user doesn't expect it, and needs rules for which Source wins and what happens when the winner drops it. Instead, every Pile is a walled garden that holds exactly what its Source delivers, and Duplicates are tied together only on a Board: an Item is Placed when it or any of its Duplicates has a Card there. Placing one copy takes all of them out of the Piles, and a Board can't hold the same game twice.

## Considered Options

- **Merge at import and by hand, with Unmerge** (the earlier SPEC §5.6): one Item per game, but each Pile's contents then depend on the other Piles, and a merged Item needs per-origin Target URLs to survive its winning Source dropping it.
- **A duplicate marker only**: no rules at all, but the same game could still be placed twice on one Board, as the T9 trial found.

## Consequences

- Finding Duplicates (by catalog entry and normalized Target URL) is on the path of every Pile render, so it must be an index kept with the state, within the B8 budgets.
- A Card shows its own Item's preview and Price. Comparing Prices across Duplicates is a separate feature (after the prototype).
- A Board can hold the same game twice after all in two cases, and both Cards then stay, each with a mark that says so: an edited Target URL makes two Items Duplicates, or a List is moved there from another Board (L1, 2026-12-27). The owner chose this for a moved List because dropping a Card would lose its note, colour or tick.
