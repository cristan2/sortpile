import { readFileSync } from "node:fs";

/** A recorded answer of `fixtures/openlibrary/`. */
export function openLibraryFixture(name: string): unknown {
  return JSON.parse(
    readFileSync(
      new URL(`./fixtures/openlibrary/${name}`, import.meta.url),
      "utf8",
    ),
  );
}

/** The recorded search each field's queries were trimmed from, and the answer's field that holds their ids. */
const SEARCHES = {
  isbn: { file: "search-isbn.json", paired: "isbn" },
  id_goodreads: { file: "search-goodreads-id.json", paired: "id_goodreads" },
  key: { file: "search-work-key.json", paired: "key" },
} as const;

type Doc = Readonly<Record<string, unknown>>;

export interface FakeOpenLibrary {
  readonly fetch: typeof fetch;
  /** Every request, in order. */
  readonly calls: URL[];
  readonly userAgents: (string | null)[];
}

/** The ids a search's `q` asks for: `isbn:(1 OR 2)`, `key:("/works/OL1W")`. */
export function askedIds(url: URL): string[] {
  const list = /^\w+:\((.*)\)$/.exec(url.searchParams.get("q") ?? "")?.[1];
  return (list ?? "").split(" OR ").map((id) => id.replaceAll('"', ""));
}

/**
 * Open Library as recorded: a search answers the recorded works that hold an id asked for, and an edition's
 * page `edition.json` or 404. `override` answers first, when it gives something; `docs` are more works.
 */
export function fakeOpenLibrary(
  options: {
    readonly override?: (url: URL) => Response | undefined;
    readonly docs?: readonly Doc[];
  } = {},
): FakeOpenLibrary {
  const calls: URL[] = [];
  const userAgents: (string | null)[] = [];
  return {
    calls,
    userAgents,
    fetch: async (input, init) => {
      const url = new URL(String(input));
      calls.push(url);
      userAgents.push(new Headers(init?.headers).get("user-agent"));
      const instead = options.override?.(url);
      if (instead !== undefined) return instead;
      if (url.pathname === "/books/OL17952222M.json")
        return Response.json(openLibraryFixture("edition.json"));
      if (url.pathname !== "/search.json")
        return Response.json({ error: "notfound" }, { status: 404 });
      const field = (url.searchParams.get("q") ?? "").split(":", 1)[0];
      const { file, paired } = SEARCHES[field as keyof typeof SEARCHES];
      const recorded = openLibraryFixture(file) as { docs: Doc[] };
      const asked = askedIds(url);
      const docs = [...recorded.docs, ...(options.docs ?? [])].filter((doc) =>
        [doc[paired]].flat().some((id) => asked.includes(String(id))),
      );
      return Response.json({ numFound: docs.length, docs });
    },
  };
}
