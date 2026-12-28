# Files and generic Items

Frozen on 2026-12-28 as part of the [history](README.md): don't build from it. Open work is in the [backlog](../BACKLOG.md).

Its steps' IDs started with `I`.

Better previews and Prices for URLs added by hand, for gift lists, plus Steam Prices. It comes before Filtering and sorting (V) because gift lists need generic Items and Prices first; F12 brought V's Pile search and title sort forward. SPEC: §5.3, §5.4, §5.5.1, §5.7, §7.3.

Planned on 2026-12-12 after the F8 trial. The owner cares only about URLs added by hand for now, so the text file and CSV Sources and CSV Export moved to [After the prototype](README.md); on 2026-12-22 the two Sources moved on to [More Sources](more-sources.md). The name stays so links keep working. The planning session's price measurements are in [measurements/prices.md](../measurements/prices.md).

Many large stores block automated fetches, and ADR 0004 rules out getting around that, so their pages give only the URL's bare preview, or none. That is expected, not a bug; the Item editor's remedies (I2) and the Manual price (I3b) are the answer.

I1 and I2 can run in parallel. I3a waits for I1's `Price`, I3b for both. I4 and I5 can run alongside I3b. I8 fixes two gaps the I4 review found, and can run alongside I5. I9 and I10 fix two bugs the I7 trial found. They can run alongside each other and I6 and I8, and the trial goes on without them. I11 is the provider the I6 spike recommends; the owner's IsThereAnyDeal key is in `.env`. I12 makes the Piles panel, its rows and the Lists roomier, as the owner asked during the trial; it can run alongside anything. I13 fixes what the owner found adding films by hand: hand-added links take their Type from the domain, films show no Price, and a bare Letterboxd link says why it stays bare. It can run alongside anything. I15 undoes I13's film rule at the owner's request: films take a Price like any Item. It waits for I14, which changes the same editor fields. I16 fixes the editor's horizontal overflow that I14's longer currency picker brought. I17 wins back the B8 render margin that the Card face's chips used up; it can run alongside anything.

| ID | Step | Track | Owner | Depends on | Status |
|---|---|---|---|---|---|
| I1 | [Generic provider: JSON-LD, better fallbacks, Prices and the page's type](../build-log/I1.md) | Server | Agent | T3 | Done |
| I2 | [Item editor: custom Metadata URL, manual preview and the "no preview" indicator](../build-log/I2.md) | Web | Agent | F5 | Done |
| I3a | [Prices in core: Manual price, Include prices, Show prices and the Store country](../build-log/I3a.md) | Core | Agent | I1 | Done |
| I3b | [Prices on screen: the Card face, the Show/Hide prices toggle and the editor](../build-log/I3b.md) | Web | Agent | I2, I3a | Done |
| I4 | [Steam prices by Store country, and fresh Prices](../build-log/I4.md) | Shared | Agent | I3a | Done |
| I5 | [Type from the page, and the "Type?" chip](../build-log/I5.md) | Shared | Agent | I1, I3a | Done |
| I6 | [Spike: Humble prices and IsThereAnyDeal](../build-log/I6.md) | Server | Agent, Human review | I4 | Done |
| I7 | [Owner trial with a gift list](../build-log/I7.md) | Human | Human | I3b, I4, I5, I6, I8 | Closed |
| I8 | [Fix - Changing the Store country refreshes every Steam game, and flags a Price from another country](../build-log/I8.md) | Shared | Agent | I4 | Done |
| I9 | [Fix - A GOG game link gets its preview from the page until GOG has a provider](../build-log/I9.md) | Server | Agent | I1 | Done |
| I10 | [Fix - The Manual price's pencil looks like a pencil](../build-log/I10.md) | Web | Agent | I3b | Done |
| I11 | [Humble and Fanatical game Prices from IsThereAnyDeal](../build-log/I11.md) | Shared | Agent | I6 | Done |
| I12 | [Improvement - A resizable Piles panel, roomier Pile rows, wider Lists](../build-log/I12.md) | Web | Agent | I3b | Done |
| I13 | [Fix - Hand-added links get their Type from the domain, films show no Price, and Letterboxd links say why they stay bare](../build-log/I13.md) | Shared | Agent | I5, I3b | Done |
| I14 | [Improvement - Preferred currencies shorten the Manual price's currency picker, and it offers every currency](../build-log/I14.md) | Shared | Agent | I3b | Done |
| I15 | [Fix - Films take a Price like any Item](../build-log/I15.md) | Shared | Agent | I13, I14 | Done |
| I16 | [Fix - The Item editor fits its dialog, with no horizontal scroll bar](../build-log/I16.md) | Web | Agent | I14 | Done |
| I17 | [Fix - The Card's chips cost nothing when they don't show, winning back the B8 render margin](../build-log/I17.md) | Web | Agent | I13 | Done |
