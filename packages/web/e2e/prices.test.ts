import { expect, test, type Page } from "@playwright/test";
import { startOnBoard } from "./start.ts";

/**
 * User flows of I3b: Prices on Cards and Pile rows (SPEC §5.7, §7.2, §7.3), with `/api/previews` mocked.
 * Each test starts with a Board with the List "Next". The browser formats in `en-US`.
 */

test.use({ locale: "en-US" });

const SALE = "https://store.example/sale";
const PLAIN = "https://store.example/plain";
const DAY_MS = 24 * 60 * 60 * 1000;

/** What the mocked server answers for each URL. */
const answers: Record<string, unknown> = {
  [SALE]: {
    title: "On sale",
    site: "Store",
    price: {
      amount: 2159,
      currency: "EUR",
      originalAmount: 3599,
      fetchedAt: Date.now(),
    },
    fetchedAt: Date.now(),
  },
  [PLAIN]: { title: "No price", site: "Store", fetchedAt: Date.now() },
};

async function mockServer(page: Page): Promise<void> {
  await page.route("**/api/previews", async (route) => {
    const { urls } = route.request().postDataJSON() as { urls: string[] };
    const previews = Object.fromEntries(
      urls.map((url) => [url, answers[url] ?? { error: "Unknown" }]),
    );
    await route.fulfill({ json: { previews } });
  });
}

const card = (page: Page, text: string) =>
  page.locator(".cards > .card").filter({ hasText: text });
const addBox = (page: Page) =>
  page.getByRole("textbox", { name: "Add card to Next" });
const panel = (page: Page) =>
  page.getByRole("complementary", { name: "Piles" });
const row = (page: Page, text: string) =>
  panel(page).locator(".items > .item").filter({ hasText: text });
const showPrices = (page: Page) =>
  page.getByRole("checkbox", { name: "Show prices" });

async function addCard(page: Page, url: string): Promise<void> {
  await addBox(page).fill(url);
  await addBox(page).press("Enter");
  await addBox(page).blur();
}

/** Opens a Card's editor, types a Manual price and saves. An empty amount clears it. */
async function typePrice(
  page: Page,
  text: string,
  amount: string,
  currency = "EUR",
): Promise<void> {
  await card(page, text).locator(".details").dblclick();
  const dialog = page.getByRole("dialog");
  await dialog.getByRole("textbox", { name: "Price" }).fill(amount);
  await dialog
    .getByRole("combobox", { name: "Currency" })
    .selectOption(currency);
  await dialog.getByRole("button", { name: "Save" }).click();
  await expect(dialog).toHaveCount(0);
}

test.beforeEach(async ({ page }) => {
  await mockServer(page);
  await page.goto("/");
  await startOnBoard(page, "Games");
  await page.getByRole("button", { name: "+ Add list" }).click();
  const title = page.getByRole("textbox", { name: "New list title" });
  await title.fill("Next");
  await title.press("Enter");
  await title.press("Escape");
  // The Items added by hand are in Everything else, placed: its rows show them only so.
  await page.getByRole("checkbox", { name: "Show placed" }).check();
});

test("a Card shows a fetched Price with its discount, and none when there is none", async ({
  page,
}) => {
  await addCard(page, SALE);
  await addCard(page, PLAIN);
  const sale = card(page, "On sale");
  await expect(sale.locator(".price .amount")).toHaveText("€21.59");
  await expect(sale.locator(".price .discount")).toHaveText("−40%");
  await expect(card(page, "No price").locator(".price")).toHaveCount(0);
  // The open Pile's row shows it too (§7.2).
  await expect(row(page, "On sale").locator(".price")).toHaveText(
    /€21\.59\s*−40%/,
  );
});

test("a Manual price shows the pencil and the fetched Price struck through, and clears", async ({
  page,
}) => {
  await addCard(page, SALE);
  await expect(card(page, "On sale").locator(".price .amount")).toHaveText(
    "€21.59",
  );
  await typePrice(page, "On sale", "10");
  const sale = card(page, "On sale");
  // After the pencil.
  await expect(sale.locator(".price .amount")).toHaveText(/ €10\.00$/);
  await expect(sale.getByRole("img", { name: "Your price" })).toBeVisible();
  const fetched = sale.locator(".price s.fetched");
  await expect(fetched).toHaveText("€21.59");
  await expect(fetched).toHaveAttribute("title", /^Fetched: €21\.59 \(/);

  // A Manual price shows on an Item without a fetched one, too.
  await addCard(page, PLAIN);
  await typePrice(page, "No price", "4,50");
  await expect(card(page, "No price").locator(".price .amount")).toHaveText(
    / €4\.50$/,
  );

  await card(page, "On sale").locator(".details").dblclick();
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByRole("textbox", { name: "Price" })).toHaveValue(
    "10.00",
  );
  await dialog.getByRole("button", { name: "Clear manual price" }).click();
  await dialog.getByRole("button", { name: "Save" }).click();
  await expect(sale.locator(".price .amount")).toHaveText("€21.59");
  await expect(sale.getByRole("img", { name: "Your price" })).toHaveCount(0);
});

test("the editor refuses a price that isn't an amount", async ({ page }) => {
  await addCard(page, PLAIN);
  await card(page, "No price").locator(".details").dblclick();
  const dialog = page.getByRole("dialog");
  await dialog.getByRole("textbox", { name: "Price" }).fill("cheap");
  await dialog.getByRole("button", { name: "Save" }).click();
  await expect(dialog.getByRole("alert")).toHaveText(
    /^A price is an amount such as 35\.99, with no more decimals than [A-Z]{3} has\.$/,
  );
});

test("compact Cards show the final Price without the discount", async ({
  page,
}) => {
  await addCard(page, SALE);
  await page.getByRole("checkbox", { name: "Compact" }).check();
  const price = card(page, "On sale").locator(".price");
  await expect(price.locator(".amount")).toHaveText("€21.59");
  await expect(price.locator(".discount")).toBeHidden();
});

test("Show prices hides every Price on the Board and in the Piles panel, and undoes", async ({
  page,
}) => {
  await addCard(page, SALE);
  await addCard(page, PLAIN);
  await typePrice(page, "No price", "5");
  await expect(page.locator(".card .price")).toHaveCount(2);
  await expect(panel(page).locator(".price")).toHaveCount(2);

  await showPrices(page).uncheck();
  await expect(page.locator(".price")).toHaveCount(0);

  await page.keyboard.press("Control+z");
  await expect(showPrices(page)).toBeChecked();
  await expect(page.locator(".card .price")).toHaveCount(2);
  await expect(panel(page).locator(".price")).toHaveCount(2);
});

test("a List header shows its count and its total per currency, narrowed by a search, hidden with the prices", async ({
  page,
}) => {
  const header = page.locator(".list header");
  // With no total, the List menu still sits at the header's right edge, inside its padding.
  await expect(header.locator(".count")).toHaveText("(0)");
  const gap = await header.evaluate((h) => {
    const menu = h.querySelector(".menu")?.getBoundingClientRect().right ?? 0;
    const padding = parseFloat(getComputedStyle(h).paddingRight);
    return h.getBoundingClientRect().right - padding - menu;
  });
  expect(Math.abs(gap)).toBeLessThan(1);

  await addCard(page, SALE);
  await addCard(page, PLAIN);
  await addCard(page, "An unpriced idea");
  // The count belongs with the title, not with the total (§7.6).
  await expect(header.locator(".heading:has(h2) > .count")).toHaveText("(3)");
  // Only the title may be cut, so its full text is in its tooltip.
  await expect(
    header.getByRole("button", { name: "Next", exact: true }),
  ).toHaveAttribute("title", "Next\nClick to rename");
  await expect(header.locator(".total")).toHaveText("€21.59");
  await typePrice(page, "No price", "5", "RON");
  // The Store country is Romania's here, so its currency, EUR, comes first; the unpriced Card adds nothing.
  await expect(header.locator(".total")).toHaveText(/^€21\.59 \+ lei\s5\.00$/);
  await expect(header.locator(".heading .total")).toHaveCount(0);
  await expect(header.locator(".count")).toHaveText("(3)");

  await page.getByRole("searchbox", { name: "Search cards" }).fill("on sale");
  await expect(header.locator(".count")).toHaveText("(1/3)");
  await expect(header.locator(".count")).toHaveAttribute(
    "title",
    "Total of the 1 of 3 Cards the search shows",
  );
  await expect(header.locator(".total")).toHaveText("€21.59");

  await page.getByRole("searchbox", { name: "Search cards" }).fill("zzzz");
  await expect(header.locator(".count")).toHaveText("(0/3)");
  await expect(header.locator(".total")).toHaveCount(0);

  await page.getByRole("searchbox", { name: "Search cards" }).fill("");
  await showPrices(page).uncheck();
  await expect(header.locator(".total")).toHaveCount(0);
  await expect(header.locator(".count")).toHaveText("(3)");
});

test("a stale fetched Price shows muted, with a clock and why", async ({
  page,
}) => {
  answers[SALE] = {
    ...(answers[SALE] as object),
    price: {
      amount: 2159,
      currency: "EUR",
      fetchedAt: Date.now() - 2 * DAY_MS,
    },
  };
  try {
    await addCard(page, SALE);
    await expect(
      card(page, "On sale").locator(".price .amount.stale"),
    ).toHaveAttribute("title", /^Price from .+\. Couldn't update it\.$/);
  } finally {
    answers[SALE] = {
      ...(answers[SALE] as object),
      price: {
        amount: 2159,
        currency: "EUR",
        originalAmount: 3599,
        fetchedAt: Date.now(),
      },
    };
  }
});

test("a Source with Include prices off shows no fetched Price, and on shows it", async ({
  page,
}) => {
  await page.getByRole("button", { name: "+ Create pile from source" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByRole("combobox", { name: "Kind" }).selectOption("fake");
  await dialog.getByRole("textbox", { name: "Rows" }).fill(SALE);
  await dialog.getByRole("textbox", { name: "Name" }).fill("Shop");
  const include = dialog.getByRole("checkbox", { name: "Include prices" });
  await expect(include).not.toBeChecked();
  await dialog.getByRole("button", { name: "Add source" }).click();
  await expect(dialog).toHaveCount(0);
  await expect(row(page, "On sale")).toBeVisible();
  await expect(row(page, "On sale").locator(".price")).toHaveCount(0);

  await page.getByRole("button", { name: "Pile menu: Shop" }).click();
  await page.getByRole("button", { name: "Settings…" }).click();
  await include.check();
  await dialog.getByRole("button", { name: "Save", exact: true }).click();
  await expect(dialog).toHaveCount(0);
  await expect(row(page, "On sale").locator(".price .amount")).toHaveText(
    "€21.59",
  );
});

test("the Store country can be chosen, and sets the Manual price's currency", async ({
  page,
}) => {
  await page.getByRole("button", { name: "Menu", exact: true }).click();
  const country = page.getByRole("combobox", { name: "Store country" });
  // Romania until the user picks one, whatever the browser's locale.
  await expect(country).toHaveValue("RO");
  await country.selectOption({ label: "United Kingdom" });
  await page.keyboard.press("Escape");

  await addCard(page, PLAIN);
  await card(page, "No price").locator(".details").dblclick();
  await expect(
    page.getByRole("dialog").getByRole("combobox", { name: "Currency" }),
  ).toHaveValue("GBP");
});

/** The settings' "Preferred currencies" row, in the open main menu. */
async function openPreferred(page: Page) {
  await page.getByRole("button", { name: "Menu", exact: true }).click();
  return page.getByRole("combobox", { name: "Add a preferred currency" });
}

/** Removes the default Preferred currencies, EUR and RON, in the settings, and closes the menu. */
async function removePreferred(page: Page): Promise<void> {
  await openPreferred(page);
  for (const currency of ["EUR", "RON"])
    await page.getByRole("button", { name: `Remove ${currency}` }).click();
  await expect(page.getByRole("button", { name: /^Remove / })).toHaveCount(0);
  await page.keyboard.press("Escape");
}

test("the Preferred currencies start as EUR and RON", async ({ page }) => {
  await addCard(page, PLAIN);
  await card(page, "No price").locator(".details").dblclick();
  const currency = page
    .getByRole("dialog")
    .getByRole("combobox", { name: "Currency" });
  await expect(currency).toHaveValue("EUR");
  await expect(currency.locator("option")).toHaveText([
    "EUR",
    "RON",
    "Show more currencies…",
  ]);
});

test("the Manual price's currency picker offers every currency, RON too, with a hint to set preferred ones", async ({
  page,
}) => {
  await removePreferred(page);
  await addCard(page, PLAIN);
  await card(page, "No price").locator(".details").dblclick();
  const dialog = page.getByRole("dialog");
  const currency = dialog.getByRole("combobox", { name: "Currency" });
  await expect(currency.locator("option[value=RON]")).toHaveCount(1);
  await expect(currency.locator("option[value=JPY]")).toHaveCount(1);
  await expect(
    dialog.getByTitle(
      "Set your preferred currencies in Settings to shorten this list.",
    ),
  ).toBeVisible();
  await expect(currency.getByText("Show more currencies…")).toHaveCount(0);
});

test("Preferred currencies shorten the picker, and Show more currencies reveals the rest, preferred first", async ({
  page,
}) => {
  await removePreferred(page);
  const add = await openPreferred(page);
  await add.selectOption("RON");
  await add.selectOption("GBP");
  await page.keyboard.press("Escape");
  // Those added in the settings survive a reload too.
  await page.reload();

  await addCard(page, PLAIN);
  await card(page, "No price").locator(".details").dblclick();
  const dialog = page.getByRole("dialog");
  const currency = dialog.getByRole("combobox", { name: "Currency" });
  // The Store country's currency isn't preferred, but is the price's own, so it stays.
  await expect(currency.locator("option")).toHaveText([
    "RON",
    "GBP",
    "EUR",
    "Show more currencies…",
  ]);
  await expect(dialog.getByTitle(/Set your preferred/)).toHaveCount(0);

  await currency.selectOption({ label: "Show more currencies…" });
  await expect(currency).toHaveValue("EUR");
  await expect(currency.locator("optgroup")).toHaveAttribute(
    "label",
    "★ Preferred",
  );
  await expect(currency.locator("optgroup option")).toHaveText(["RON", "GBP"]);
  await expect(currency.locator("option[value=JPY]")).toHaveCount(1);
  await expect(currency.getByText("Show more currencies…")).toHaveCount(0);
});

test("saving a Manual price makes its currency preferred, and undo keeps it", async ({
  page,
}) => {
  await removePreferred(page);
  await addCard(page, PLAIN);
  await typePrice(page, "No price", "12", "RON");
  await page.keyboard.press("Control+z");
  await expect(card(page, "No price").locator(".price")).toHaveCount(0);

  await card(page, "No price").locator(".details").dblclick();
  const currency = page
    .getByRole("dialog")
    .getByRole("combobox", { name: "Currency" });
  await expect(currency.locator("option")).toHaveText([
    "RON",
    "EUR",
    "Show more currencies…",
  ]);
  await page
    .getByRole("dialog")
    .getByRole("button", { name: "Cancel" })
    .click();

  // It survives a reload.
  await page.reload();
  await page.getByRole("button", { name: "Menu", exact: true }).click();
  await expect(page.getByRole("button", { name: "Remove RON" })).toBeVisible();
});

test("Preferred currencies can be removed in the settings, and Cancel adds none", async ({
  page,
}) => {
  const add = await openPreferred(page);
  await expect(add.locator("option[value=RON]")).toHaveCount(0);
  await page.getByRole("button", { name: "Remove RON" }).click();
  await expect(page.getByRole("button", { name: "Remove RON" })).toHaveCount(0);
  await expect(add.locator("option[value=RON]")).toHaveCount(1);
  await page.getByRole("button", { name: "Remove EUR" }).click();
  await page.keyboard.press("Escape");

  await addCard(page, PLAIN);
  await card(page, "No price").locator(".details").dblclick();
  const dialog = page.getByRole("dialog");
  await dialog.getByRole("textbox", { name: "Price" }).fill("5");
  await dialog.getByRole("button", { name: "Cancel" }).click();
  await page.getByRole("button", { name: "Menu", exact: true }).click();
  await expect(page.getByRole("button", { name: /^Remove / })).toHaveCount(0);
});

test("a Price kept after a failed fetch for a new Store country shows muted, with its country", async ({
  page,
}) => {
  const STEAM = "https://store.steampowered.com/app/620/";
  let failing = false;
  await page.route("**/api/previews", async (route) => {
    const { urls } = route.request().postDataJSON() as { urls: string[] };
    const previews = Object.fromEntries(
      urls.map((url) => [
        url,
        failing
          ? { error: "Down" }
          : {
              title: "Portal 2",
              site: "Steam",
              price: {
                amount: 999,
                currency: "USD",
                fetchedAt: Date.now(),
                country: "US",
              },
              country: "US",
              fetchedAt: Date.now(),
            },
      ]),
    );
    await route.fulfill({ json: { previews } });
  });
  await page.getByRole("button", { name: "Menu", exact: true }).click();
  const country = page.getByRole("combobox", { name: "Store country" });
  await country.selectOption("US");
  await page.keyboard.press("Escape");
  await addCard(page, STEAM);
  const amount = card(page, "Portal 2").locator(".price .amount");
  await expect(amount).toHaveText("$9.99");
  await expect(amount).not.toHaveClass(/stale/);

  failing = true;
  await page.getByRole("button", { name: "Menu", exact: true }).click();
  await country.selectOption({ label: "United Kingdom" });
  await page.keyboard.press("Escape");
  // The next load asks again for the new country; the failed fetch leaves the old Price.
  await page.reload();
  await expect(amount).toHaveClass(/stale/);
  await expect(amount).toHaveAttribute(
    "title",
    /^Price for United States from .+\. Couldn't update it\.$/,
  );
});

test("the Item editor fits its dialog, with no horizontal overflow, in every mode of the currency picker", async ({
  page,
}) => {
  /** The open dialog doesn't scroll sideways, and each of its fieldsets sits whole inside it. */
  async function expectFits() {
    const dialog = page.getByRole("dialog");
    const { scroll, client } = await dialog.evaluate((el) => ({
      scroll: el.scrollWidth,
      client: el.clientWidth,
    }));
    expect(scroll).toBeLessThanOrEqual(client);
    const box = await dialog.boundingBox();
    for (const fieldset of await dialog.locator("fieldset").all()) {
      const bounds = await fieldset.boundingBox();
      expect(bounds!.x + bounds!.width).toBeLessThanOrEqual(
        box!.x + box!.width,
      );
    }
  }

  // No Preferred currencies: the whole list.
  await removePreferred(page);
  await addCard(page, PLAIN);
  await card(page, "No price").locator(".details").dblclick();
  const currency = page
    .getByRole("dialog")
    .getByRole("combobox", { name: "Currency" });
  await expectFits();
  await page.keyboard.press("Escape");

  // A short list with "Show more currencies…", then the expanded one.
  const add = await openPreferred(page);
  await add.selectOption("RON");
  await page.keyboard.press("Escape");
  await card(page, "No price").locator(".details").dblclick();
  await expect(currency.getByText("Show more currencies…")).toHaveCount(1);
  await expectFits();
  await currency.selectOption({ label: "Show more currencies…" });
  await expect(currency.locator("optgroup")).toHaveCount(1);
  await expectFits();

  // A User tag with no break in it wraps inside its chip.
  const newTag = page
    .getByRole("dialog")
    .getByRole("combobox", { name: "New tag" });
  await newTag.fill("x".repeat(80));
  await page.getByRole("dialog").getByRole("button", { name: "Add" }).click();
  await expect(
    page.getByRole("dialog").getByRole("list", { name: "Your tags" }),
  ).toHaveCount(1);
  await expectFits();
});
