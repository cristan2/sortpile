import {
  apply,
  emptyState,
  sequentialIds,
  toBackup,
  type Context,
  type Id,
  type Operation,
} from "@sortpile/core";
import { expect, test, type Locator, type Page } from "@playwright/test";
import { dragTo, startDrag } from "./pointer.ts";

/**
 * User flows of U33: the keyboard moves Cards and Pile Items (SPEC §7.5) and highlights the one it acts on
 * (§7.2). Each test restores a Backup of a Board of three Columns: "Next" (Ape, Bee, Cat), "Soon" (Dog) over
 * "Later" (Elk), and "Done" (Fox). My pile also holds Yak, Zebu and Zebra, which aren't Placed.
 */
function backup(custom: boolean): string {
  let time = Date.UTC(2026, 0, 1);
  const ctx: Context = { newId: sequentialIds("u33"), now: () => time++ };
  let state = emptyState();
  const step = (op: Operation): readonly Id[] => {
    const result = apply(state, op, ctx);
    state = result.state;
    return result.createdIds;
  };
  const boardId = step({ kind: "createBoard", name: "Animals" })[0]!;
  const add = (title: string, text: string) => {
    const listId = step({ kind: "addList", boardId, title })[0]!;
    step({ kind: "addItemsFromLines", text, listId });
    return listId;
  };
  const next = add("Next", "Ape\nBee\nCat");
  add("Soon", "Dog");
  const later = add("Later", "Elk");
  add("Done", "Fox");
  const toColumnId = state.boards[boardId]!.columns[1]!.id;
  step({ kind: "moveList", listId: later, toColumnId, toIndex: 1 });
  step({ kind: "addItemsFromLines", text: "Yak\nZebu\nZebra" });
  if (custom) {
    step({ kind: "setListColor", listId: next, color: "#202060" });
    const [ape, bee] = state.lists[next]!.cardIds;
    step({ kind: "editCard", cardId: ape!, color: "#ffe000" });
    step({ kind: "editCard", cardId: bee!, color: "red" });
  }
  return toBackup(state);
}

async function open(page: Page, custom = false): Promise<void> {
  await page.setViewportSize({ width: 1500, height: 900 });
  await page.goto("/");
  await page.getByRole("button", { name: "Menu", exact: true }).click();
  const chooser = page.waitForEvent("filechooser");
  await page.getByRole("button", { name: "Restore backup…" }).click();
  await (
    await chooser
  ).setFiles({
    name: "animals.json",
    mimeType: "application/json",
    buffer: Buffer.from(backup(custom)),
  });
  await page.getByRole("button", { name: "Replace all data" }).click();
  await expect(list(page, "Done")).toBeVisible();
}

const list = (page: Page, title: string) =>
  page.getByRole("region", { name: title, exact: true });
const card = (page: Page, title: string) =>
  page.locator(".board .card", { hasText: title });
const row = (page: Page, title: string) =>
  page.locator("li.item:visible", { hasText: title });
const popup = (page: Page) => page.getByRole("menu");
const press = (page: Page, ...keys: string[]) =>
  keys.reduce(
    (done, key) => done.then(() => page.keyboard.press(key)),
    Promise.resolve(),
  );

/** Each List's Cards, as "Next: Ape Bee". */
const layout = (page: Page) =>
  page
    .locator("section.list")
    .evaluateAll((lists) =>
      lists.map((list) =>
        [
          `${list.getAttribute("aria-label")}:`,
          ...[...list.querySelectorAll(".card .title")].map((title) =>
            title.textContent.trim(),
          ),
        ].join(" "),
      ),
    );
const START = ["Next: Ape Bee Cat", "Soon: Dog", "Later: Elk", "Done: Fox"];

/** The titles of the Cards and rows that look focused. */
const highlighted = (page: Page) =>
  page
    .locator(".board .card, li.item:visible")
    .evaluateAll((all) =>
      all
        .filter((one) => getComputedStyle(one).outlineStyle === "solid")
        .map((one) => one.querySelector(".title")!.textContent.trim()),
    );

for (const [name, up, down, left, right] of [
  ["the arrows", "ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight"],
  ["WASD", "w", "s", "a", "d"],
] as const) {
  // With Shift, a letter is typed as a capital.
  const shift = (key: string) => `Shift+${key}`;

  test(`${name} go through a Column's Cards, and with Shift from the open Pile across the Columns`, async ({
    page,
  }) => {
    await open(page);
    await card(page, "Ape").focus();
    await press(page, up);
    await expect(card(page, "Ape")).toBeFocused();
    await press(page, down, down, down);
    await expect(card(page, "Cat")).toBeFocused();
    await press(page, up);
    await expect(card(page, "Bee")).toBeFocused();

    // From List to List within a Column.
    await card(page, "Dog").focus();
    await press(page, down);
    await expect(card(page, "Elk")).toBeFocused();
    await press(page, up);
    await expect(card(page, "Dog")).toBeFocused();

    await press(page, shift(right));
    await expect(card(page, "Fox")).toBeFocused();
    await press(page, shift(right));
    await expect(card(page, "Fox")).toBeFocused();
    await press(page, shift(left), shift(left));
    await expect(card(page, "Ape")).toBeFocused();
    await press(page, shift(left));
    await expect(page.locator("li.item:focus")).toHaveCount(1);
    await row(page, "Yak").focus();
    await press(page, down);
    await expect(row(page, "Zebu")).toBeFocused();
    // Neither a Pile's order nor its place changes.
    await press(page, shift(down), shift(up), shift(left), left);
    await expect(row(page, "Zebu")).toBeFocused();
    await press(page, shift(right));
    // The one level with the row.
    await expect(list(page, "Next").locator(".card:focus")).toHaveCount(1);
    expect(await layout(page)).toEqual(START);
  });

  test(`${name} move a Card to the next Column and within its List, each undone in one step`, async ({
    page,
  }) => {
    await open(page);
    await card(page, "Fox").focus();
    // No Column there.
    await press(page, right);
    expect(await layout(page)).toEqual(START);

    await card(page, "Ape").focus();
    await press(page, shift(down));
    await expect(card(page, "Ape")).toBeFocused();
    const moved = ["Next: Bee Ape Cat", "Soon: Dog", "Later: Elk", "Done: Fox"];
    expect(await layout(page)).toEqual(moved);
    await press(page, shift(down), shift(down), shift(up));
    expect(await layout(page)).toEqual(moved);
    await press(page, "Control+z", "Control+z", "Control+z");
    expect(await layout(page)).toEqual(START);

    await card(page, "Elk").focus();
    await press(page, left);
    expect(await layout(page)).toEqual([
      "Next: Ape Bee Cat Elk",
      "Soon: Dog",
      "Later:",
      "Done: Fox",
    ]);
    // The List is empty: its title takes the focus, so that the key again moves nothing.
    await expect(
      list(page, "Later").getByRole("button", { name: "Later", exact: true }),
    ).toBeFocused();
    await press(page, left);
    await press(page, "Control+z");
    expect(await layout(page)).toEqual(START);
  });

  test(`${name} send a Pile's Items to the first Column one after the other`, async ({
    page,
  }) => {
    await open(page);
    await row(page, "Yak").focus();
    await press(page, right);
    await expect(row(page, "Zebu")).toBeFocused();
    await press(page, right);
    await expect(row(page, "Zebra")).toBeFocused();
    await press(page, right);
    expect((await layout(page))[0]).toBe("Next: Ape Bee Cat Yak Zebu Zebra");
    await expect(
      page
        .locator(".pile.open")
        .getByRole("button", { name: /My pile/ })
        .first(),
    ).toBeFocused();
    await press(page, right, "Control+z");
    expect((await layout(page))[0]).toBe("Next: Ape Bee Cat Yak Zebu");
  });

  test(`a Column of several Lists asks which, answered with ${name}`, async ({
    page,
  }) => {
    await open(page);
    await card(page, "Bee").focus();
    await press(page, right);
    await expect(popup(page)).toBeVisible();
    await expect(popup(page).getByRole("menuitem")).toHaveText([
      /1\s+Soon/,
      /2\s+Later/,
    ]);
    // Only the Card is highlighted, though the focus is in the popup.
    await expect(
      popup(page).getByRole("menuitem", { name: "Soon" }),
    ).toBeFocused();
    expect(await highlighted(page)).toEqual(["Bee"]);
    expect(await layout(page)).toEqual(START);

    await press(page, down);
    await expect(
      popup(page).getByRole("menuitem", { name: "Later" }),
    ).toBeFocused();
    await press(page, up, down, "Enter");
    await expect(popup(page)).toHaveCount(0);
    expect(await layout(page)).toEqual([
      "Next: Ape Cat",
      "Soon: Dog",
      "Later: Elk Bee",
      "Done: Fox",
    ]);
    await expect(card(page, "Cat")).toBeFocused();
    // The last of its List: the previous one takes the focus.
    await press(page, right, "1");
    await expect(card(page, "Ape")).toBeFocused();
    expect((await layout(page))[1]).toBe("Soon: Dog Cat");
    await press(page, "Control+z", "Control+z");
    expect(await layout(page)).toEqual(START);
  });
}

test("the popup is cancelled by Esc, Tab and a click outside, and takes a click", async ({
  page,
}) => {
  await open(page);
  const bee = card(page, "Bee");
  await bee.focus();
  for (const key of ["Escape", "Tab"]) {
    await press(page, "ArrowRight");
    await expect(popup(page)).toBeVisible();
    await press(page, key);
    await expect(popup(page)).toHaveCount(0);
    await expect(bee).toBeFocused();
  }

  // Outside, on what takes no focus.
  await press(page, "ArrowRight");
  await expect(popup(page)).toBeVisible();
  await page.mouse.click(1400, 850);
  await expect(popup(page)).toHaveCount(0);
  await expect(bee).toBeFocused();
  expect(await highlighted(page)).toEqual(["Bee"]);

  // On another Card's badge, which it neither checks nor gives the focus.
  const badge = card(page, "Ape").getByRole("checkbox");
  const at = (await badge.boundingBox())!;
  await press(page, "ArrowRight");
  await expect(popup(page)).toBeVisible();
  await page.mouse.click(at.x + at.width / 2, at.y + at.height / 2);
  await expect(popup(page)).toHaveCount(0);
  await expect(badge).not.toBeChecked();
  await expect(bee).toBeFocused();
  expect(await highlighted(page)).toEqual(["Bee"]);
  expect(await layout(page)).toEqual(START);

  await press(page, "ArrowRight");
  await popup(page).getByRole("menuitem", { name: "Later" }).click();
  expect((await layout(page))[2]).toBe("Later: Elk Bee");
  await expect(card(page, "Cat")).toBeFocused();
});

test("keys held down move one Card only and don't open the editor of the next", async ({
  page,
}) => {
  await open(page);
  await row(page, "Yak").focus();
  await page.keyboard.down("ArrowRight");
  // Each further `down` is a key repeat.
  await page.keyboard.down("ArrowRight");
  await page.keyboard.up("ArrowRight");
  expect((await layout(page))[0]).toBe("Next: Ape Bee Cat Yak");

  await card(page, "Ape").focus();
  await press(page, "ArrowRight");
  await page.keyboard.down("Enter");
  await expect(card(page, "Bee")).toBeFocused();
  await page.keyboard.down("Enter");
  await page.keyboard.up("Enter");
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await press(page, "Enter");
  await expect(page.getByRole("dialog")).toHaveCount(1);
  // In the editor, the keys are its own.
  await press(page, "ArrowRight", "ArrowDown");
  await press(page, "Escape");
  expect((await layout(page))[0]).toBe("Next: Bee Cat Yak");
});

test("Enter held down on the last Card's popup doesn't press the title that takes the focus", async ({
  page,
}) => {
  await open(page);
  await card(page, "Fox").focus();
  await press(page, "ArrowLeft");
  await page.keyboard.down("Enter");
  const title = list(page, "Done").getByRole("button", {
    name: "Done",
    exact: true,
  });
  await expect(title).toBeFocused();
  await page.keyboard.down("Enter");
  await page.keyboard.up("Enter");
  await expect(title).toBeFocused();
  // A press of its own renames the List.
  await press(page, "Enter");
  await expect(list(page, "Done").locator("header input")).toBeFocused();
});

test("a focused Card that an undo or a redo moves keeps the focus", async ({
  page,
}) => {
  await open(page);
  const bee = card(page, "Bee");
  await bee.focus();
  for (const key of ["Shift+ArrowUp", "Shift+ArrowDown"]) {
    for (const each of [key, "Control+z", "Control+y", "Control+z"]) {
      await press(page, each);
      await expect(bee).toBeFocused();
    }
    expect(await layout(page)).toEqual(START);
  }
  // To another List, where another element shows it.
  await card(page, "Elk").focus();
  await press(page, "ArrowRight");
  await card(page, "Elk").focus();
  await press(page, "Control+z");
  expect(await layout(page)).toEqual(START);
  await expect(card(page, "Elk")).toBeFocused();
});

test("an undo or a redo cancels the popup, whose Lists may no longer be beside the Card", async ({
  page,
}) => {
  await open(page);
  await card(page, "Ape").focus();
  await press(page, "Shift+ArrowDown", "ArrowRight");
  await expect(popup(page)).toBeVisible();
  await press(page, "Control+z");
  await expect(popup(page)).toHaveCount(0);
  await expect(card(page, "Ape")).toBeFocused();
  expect(await highlighted(page)).toEqual(["Ape"]);
  await press(page, "Enter");
  await expect(page.getByRole("dialog")).toHaveCount(1);
  await press(page, "Escape");
  expect(await layout(page)).toEqual(START);

  // A redo that locks the Board.
  await page.getByRole("button", { name: "Lock board" }).click();
  await press(page, "Control+z");
  await card(page, "Ape").focus();
  await press(page, "ArrowRight");
  await expect(popup(page)).toBeVisible();
  await press(page, "Control+y");
  await expect(popup(page)).toHaveCount(0);
  await press(page, "1");
  expect(await layout(page)).toEqual(START);
  await expect(page.getByRole("alert")).toHaveCount(0);
});

test("a search is respected: Shift+arrows pass the next Card shown", async ({
  page,
}) => {
  await open(page);
  const search = page.getByRole("searchbox", { name: "Search cards" });
  // Ape and Bee show, then Cat moves past Ape, over the hidden Bee.
  await search.fill("a");
  await expect(card(page, "Bee")).toHaveCount(0);
  await card(page, "Ape").focus();
  await press(page, "Shift+ArrowDown");
  await expect(card(page, "Ape")).toBeFocused();
  await search.fill("");
  expect((await layout(page))[0]).toBe("Next: Bee Cat Ape");
});

test("a collapsed List takes a Card and stays collapsed, and the focus passes it over", async ({
  page,
}) => {
  await open(page);
  await list(page, "Done")
    .getByRole("button", { name: "Collapse list" })
    .click();
  await card(page, "Dog").focus();
  await press(page, "Shift+ArrowRight");
  await expect(card(page, "Dog")).toBeFocused();
  await press(page, "ArrowRight");
  await expect(list(page, "Done").locator(".count")).toHaveText("(2)");
  await expect(
    list(page, "Done").getByRole("button", { name: "Expand list" }),
  ).toBeVisible();
});

test("a Placed row takes the focus but doesn't move, and is passed over after a move", async ({
  page,
}) => {
  await open(page);
  await page.getByRole("checkbox", { name: "Show placed" }).check();
  await row(page, "Fox").focus();
  await press(page, "ArrowRight");
  await expect(row(page, "Fox")).toBeFocused();
  expect(await layout(page)).toEqual(START);

  await press(page, "ArrowDown", "ArrowDown");
  await expect(row(page, "Zebu")).toBeFocused();
  await press(page, "ArrowRight", "ArrowUp");
  // Zebu stays, dimmed, and Zebra had the focus.
  await expect(row(page, "Zebu")).toBeFocused();
  await press(page, "ArrowUp", "ArrowRight");
  await expect(row(page, "Zebra")).toBeFocused();
  expect((await layout(page))[0]).toBe("Next: Ape Bee Cat Zebu Yak");
});

test("the keys work on the rows that the search of all Piles finds", async ({
  page,
}) => {
  await open(page);
  await page.getByRole("button", { name: "+ Create pile from source" }).click();
  const dialog = page.getByRole("dialog");
  await dialog
    .getByRole("combobox", { name: "Kind" })
    .selectOption("text-file");
  await dialog.getByLabel("one link or title per line").setInputFiles({
    name: "more.txt",
    mimeType: "text/plain",
    buffer: Buffer.from("Zorse\nZander"),
  });
  await dialog.getByRole("button", { name: "Add source" }).click();
  await expect(dialog).toHaveCount(0);

  await page.getByRole("searchbox", { name: "Search all piles" }).fill("z");
  await expect(page.locator(".results .item")).toHaveCount(4);
  await row(page, "Zebra").focus();
  // Into the next Pile's matches, and back.
  await press(page, "ArrowDown");
  await expect(row(page, "Zorse")).toBeFocused();
  await press(page, "w", "ArrowRight");
  await expect(row(page, "Zorse")).toBeFocused();
  await press(page, "d", "d");
  expect((await layout(page))[0]).toBe("Next: Ape Bee Cat Zebra Zorse Zander");
  await expect(row(page, "Zebu")).toBeFocused();
  await press(page, "Shift+D");
  await expect(page.locator(".board .card:focus")).toHaveCount(1);
  await press(page, "Shift+A");
  await expect(row(page, "Zebu")).toBeFocused();
  await press(page, "d");
  await expect(page.locator(".results")).toBeFocused();
});

test("on a locked Board the keys move the focus and no Card", async ({
  page,
}) => {
  await open(page);
  await page.getByRole("button", { name: "Lock board" }).click();
  await card(page, "Ape").focus();
  await press(page, "ArrowRight", "Shift+ArrowDown");
  await expect(popup(page)).toHaveCount(0);
  await press(page, "ArrowDown");
  await expect(card(page, "Bee")).toBeFocused();
  await row(page, "Yak").focus();
  await press(page, "ArrowRight");
  await expect(row(page, "Yak")).toBeFocused();
  expect(await layout(page)).toEqual(START);
  await expect(page.getByRole("alert")).toHaveCount(0);
});

test("the keys do nothing while typing, during a drag, with a modifier and in a row's question", async ({
  page,
}) => {
  await open(page);
  const box = page.getByRole("textbox", { name: "Add card to Next" });
  const boxes = [
    box,
    page.getByRole("textbox", { name: "Add to My pile" }),
    page.getByRole("searchbox", { name: "Search cards" }),
  ];
  for (const field of boxes) {
    await field.pressSequentially("wasdWASD");
    await expect(field).toHaveValue("wasdWASD");
    await field.fill("");
  }

  await card(page, "Fox").focus();
  await press(page, "Alt+ArrowLeft", "Control+ArrowLeft", "Control+d");
  await expect(popup(page)).toHaveCount(0);

  await startDrag(page, card(page, "Fox"));
  await press(page, "ArrowLeft", "a");
  await expect(popup(page)).toHaveCount(0);
  await press(page, "Escape");
  await page.mouse.up();

  await page.getByRole("checkbox", { name: "Show placed" }).check();
  const ape = row(page, "Ape");
  await ape.hover();
  await ape.getByRole("button", { name: "Delete item" }).click();
  const confirm = ape.getByRole("button", { name: "Delete", exact: true });
  await expect(confirm).toBeFocused();
  await press(page, "ArrowDown", "ArrowRight");
  await expect(confirm).toBeFocused();
  expect(await layout(page)).toEqual(START);
});

const css = (locator: Locator, property: string) =>
  locator.evaluate(
    (element, name) => getComputedStyle(element).getPropertyValue(name),
    property,
  );
/** The value a colour token has now. */
const color = (page: Page, token: string) =>
  page.evaluate((name) => {
    const probe = document.body.appendChild(document.createElement("i"));
    probe.style.color = `var(${name})`;
    const value = getComputedStyle(probe).color;
    probe.remove();
    return value;
  }, token);

for (const theme of ["light", "dark"] as const) {
  test(`the focused Card or row is highlighted, alone, and a Card keeps its colour, in the ${theme} theme`, async ({
    page,
  }) => {
    await page.emulateMedia({ colorScheme: theme });
    await open(page, true);
    const accent = await color(page, "--color-accent");
    const tint = await color(page, "--color-found-bg");

    // Yellow by a custom colour, red by a preset, and none, all on a dark blue List; then a row.
    for (const [one, title] of [
      [card(page, "Ape"), "Ape"],
      [card(page, "Bee"), "Bee"],
      [card(page, "Cat"), "Cat"],
      [row(page, "Yak"), "Yak"],
    ] as const) {
      const before = await css(one, "background-color");
      const textBefore = await css(one, "color");
      const coloured = title === "Ape" || title === "Bee";
      // A click, after which `:focus-visible` doesn't match.
      await one.click();
      await expect(one).toBeFocused();
      expect(await highlighted(page)).toEqual([title]);
      expect(await css(one, "outline-color")).toBe(
        title === "Ape" ? textBefore : accent,
      );
      // On a custom colour a band of it is left around the outline, which could vanish into the List.
      expect(await css(one, "outline-offset")).toBe(
        title === "Ape" ? "-5px" : "-3px",
      );
      expect(await css(one, "background-color")).toBe(coloured ? before : tint);
      expect(await css(one, "color")).toBe(textBefore);
      await page.mouse.move(0, 0);
      await page.evaluate(() => (document.activeElement as HTMLElement).blur());
      expect(await highlighted(page)).toEqual([]);
      expect(await css(one, "background-color")).toBe(before);
    }

    // The Card's popup keeps its outline, and its custom colour.
    const custom = await css(card(page, "Ape"), "background-color");
    const customText = await css(card(page, "Ape"), "color");
    await card(page, "Ape").focus();
    await press(page, "ArrowRight");
    await expect(popup(page)).toBeVisible();
    expect(await highlighted(page)).toEqual(["Ape"]);
    expect(await css(card(page, "Ape"), "background-color")).toBe(custom);
    expect(await css(card(page, "Ape"), "color")).toBe(customText);
    expect(await css(card(page, "Ape"), "outline-color")).toBe(customText);
  });
}

test("a found Card's highlight ends when the keys go to another Card", async ({
  page,
}) => {
  await open(page);
  await page.getByRole("checkbox", { name: "Show placed" }).check();
  await row(page, "Bee").click();
  await expect(card(page, "Bee")).toBeFocused();
  await expect(card(page, "Bee")).toHaveClass(/found/);
  // Found, it has the tint in place of its colour, which a focused Card keeps.
  const tint = await color(page, "--color-found-bg");
  expect(await css(card(page, "Bee"), "background-color")).toBe(tint);
  await press(page, "ArrowDown");
  expect(await highlighted(page)).toEqual(["Cat"]);
});

test("a Card dragged after the keys moved it still drops where it is let go", async ({
  page,
}) => {
  await open(page);
  await card(page, "Fox").focus();
  await press(page, "ArrowLeft", "2");
  expect((await layout(page))[2]).toBe("Later: Elk Fox");
  await dragTo(page, card(page, "Fox"), card(page, "Ape"), "before");
  expect((await layout(page))[0]).toBe("Next: Fox Ape Bee Cat");
});
