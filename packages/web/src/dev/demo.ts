import {
  apply,
  emptyState,
  sequentialIds,
  type CardColor,
  type Context,
  type Operation,
  type RowPreview,
  type SourceRow,
  type State,
} from "@sortpile/core";

/**
 * The small Board in the landing page's picture (SPEC §7.10), for development builds only, like
 * `seed.ts`: open the dev server with `?seed=demo` to get it. Every title and image is made up, and no
 * Source names a person.
 *
 * To take the picture again after the app's look changed: open it in a 960 × 504 window at twice the
 * pixel density, once per theme, and save the screenshots as `assets/board-light.png` and
 * `assets/board-dark.png`.
 */

export const DEMO_VALUE = "demo";

const EURO_CENTS = 100;
/** Above any appid Steam has given out, so that no link opens a real game. */
const FIRST_APPID = 999_000_001;
/** The panel narrower than its default, to leave the Lists more of the picture. */
const DEMO_PILES_WIDTH = 262;

/** A made-up cover: a sun over two hills, in shades of one hue. It needs no network. */
function cover(hue: number, sunX: number): string {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 160 90"><rect width="160" height="90" fill="hsl(${hue} 55% 32%)"/><circle cx="${sunX}" cy="38" r="17" fill="hsl(${(hue + 40) % 360} 85% 72%)"/><path d="M0 66Q45 34 92 62T160 52V90H0Z" fill="hsl(${hue} 50% 22%)"/><path d="M0 80Q60 56 160 78V90H0Z" fill="hsl(${hue} 55% 13%)"/></svg>`;
  return `data:image/svg+xml,${encodeURIComponent(svg)}`;
}

/** A game or film as a Source delivers it. `euros` is its Price, and `was` the one before a discount. */
interface Thing {
  readonly title: string;
  readonly hue: number;
  readonly rating: number;
  readonly euros?: number;
  readonly was?: number;
}

const GAMES: readonly Thing[] = [
  { title: "Lantern Keep", hue: 265, rating: 94, euros: 12.49, was: 24.99 },
  { title: "Salt & Signal", hue: 200, rating: 88, euros: 19.99 },
  { title: "The Moss Cartographer", hue: 130, rating: 91, euros: 14.79 },
  { title: "Orbital Bakery", hue: 20, rating: 83, euros: 9.75 },
  {
    title: "Last Train to Vell",
    hue: 350,
    rating: 79,
    euros: 4.99,
    was: 19.99,
  },
  { title: "Tidebound", hue: 185, rating: 90, euros: 29.99 },
  { title: "Paper Dragons", hue: 45, rating: 86, euros: 16.79 },
  { title: "Quiet Hours", hue: 230, rating: 92, euros: 7.99 },
  { title: "Hollow Orchard", hue: 95, rating: 81, euros: 24.5 },
  { title: "Nine Small Gods", hue: 300, rating: 87, euros: 18.99 },
];

const FILMS: readonly Thing[] = [
  { title: "The Lighthouse Tenants", hue: 210, rating: 82 },
  { title: "A Map of Rain", hue: 245, rating: 78 },
  { title: "Sunday in Orsk", hue: 30, rating: 74 },
  { title: "The Second Violin", hue: 5, rating: 85 },
  { title: "Night Ferry", hue: 220, rating: 77 },
];

function rowPreview(thing: Thing, site: string, now: number): RowPreview {
  const { title, hue, rating, euros, was } = thing;
  const cents = (amount: number) => Math.round(amount * EURO_CENTS);
  return {
    title,
    site,
    imageUrl: cover(hue, 40 + (hue % 80)),
    rating,
    ...(euros !== undefined && {
      price: {
        amount: cents(euros),
        currency: "EUR",
        ...(was !== undefined && { originalAmount: cents(was) }),
        fetchedAt: now,
      },
    }),
  };
}

/** A Card to place: the title or text of its Item, and what the person did to the Card. */
interface DemoCard {
  readonly item: string;
  readonly color?: CardColor;
  readonly note?: string;
  readonly checked?: true;
}

const LISTS: readonly { title: string; cards: readonly DemoCard[] }[] = [
  {
    title: "Play next",
    cards: [
      { item: "Lantern Keep", color: "green" },
      { item: "Tidebound" },
      { item: "Quiet Hours", note: "Short, for a weekday" },
      { item: "Orbital Bakery", checked: true },
      { item: "Ask Sam about co-op night" },
    ],
  },
  {
    title: "Films for a rainy day",
    cards: [
      { item: "The Lighthouse Tenants" },
      { item: "A Map of Rain", color: "blue" },
      { item: "The Second Violin" },
    ],
  },
];

/** The demo data, its previews fetched at `now` so that the app finds them fresh. */
export function demoState(now: number): State {
  let time = now;
  const ctx: Context = { newId: sequentialIds("demo"), now: () => time++ };
  let state = emptyState();
  const run = (op: Operation) => {
    const result = apply(state, op, ctx);
    state = result.state;
    return result.createdIds;
  };

  const games: SourceRow[] = GAMES.map((game, index) => ({
    targetUrl: `https://store.steampowered.com/app/${FIRST_APPID + index}/`,
    rank: index + 1,
    preview: rowPreview(game, "Steam", now),
  }));
  const films: SourceRow[] = FILMS.map((film, index) => ({
    targetUrl: `https://letterboxd.com/film/made-up-film-${index + 1}/`,
    preview: rowPreview(film, "Letterboxd", now),
  }));
  run({
    kind: "addSource",
    source: {
      kind: "steam-wishlist",
      name: "Steam wishlist",
      config: {},
      type: "game",
    },
    rows: games,
  });
  run({
    kind: "addSource",
    source: {
      kind: "letterboxd-zip",
      name: "Letterboxd watchlist",
      config: {},
      type: "film",
    },
    rows: films,
  });
  run({ kind: "addItemsFromLines", text: "Ask Sam about co-op night" });

  const [boardId] = run({ kind: "createBoard", name: "Evenings" });
  if (boardId === undefined) throw new Error("The demo made no Board.");
  for (const list of LISTS) {
    const [listId] = run({ kind: "addList", boardId, title: list.title });
    if (listId === undefined) throw new Error("The demo made no List.");
    for (const [index, { item: title, ...edits }] of list.cards.entries()) {
      const item = Object.values(state.items).find(
        (candidate) => (candidate.preview?.title ?? candidate.text) === title,
      );
      if (item === undefined) throw new Error(`The demo has no "${title}".`);
      run({ kind: "placeItem", itemId: item.id, listId, index });
      const cardId = state.lists[listId]?.cardIds[index];
      if (cardId !== undefined) run({ kind: "editCard", cardId, ...edits });
    }
  }
  const wishlist = Object.values(state.sources).find(
    (source) => source.kind === "steam-wishlist",
  );
  return {
    ...state,
    settings: {
      ...state.settings,
      openPileId: wishlist?.id ?? null,
      pilesPanelWidth: DEMO_PILES_WIDTH,
    },
  };
}
