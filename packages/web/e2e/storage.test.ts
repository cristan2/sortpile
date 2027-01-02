import { expect, test, type Page } from "@playwright/test";
import { STARTER_LIST_TITLE } from "../src/names.ts";
import { boardPicker } from "./start.ts";

test("the first run stores the browser's answer on persistence", async ({
  page,
}) => {
  await page.goto("/");
  await expect
    .poll(() =>
      page.evaluate(
        () =>
          new Promise<string>((resolve, reject) => {
            const open = indexedDB.open("sortpile");
            // The app has not made the database yet: leave that to it.
            open.onupgradeneeded = () => open.transaction?.abort();
            open.onerror = () => resolve("no database");
            open.onsuccess = () => {
              const get = open.result
                .transaction("meta")
                .objectStore("meta")
                .get("persisted");
              get.onerror = () => reject(get.error);
              get.onsuccess = () => {
                open.result.close();
                resolve(typeof get.result);
              };
            };
          }),
      ),
    )
    .toBe("boolean");
});

test.describe("two tabs of one browser (§11.6)", () => {
  const titles = (page: Page) => page.locator(".card .title");
  const heading = (page: Page) => page.getByRole("heading", { level: 1 });
  const editor = (page: Page) =>
    page.getByRole("dialog", { name: "Edit card" });

  async function add(page: Page, text: string): Promise<void> {
    const box = page.getByRole("textbox", {
      name: `Add card to ${STARTER_LIST_TITLE}`,
    });
    await box.fill(text);
    await box.press("Enter");
    await expect(box).toHaveValue("");
  }

  /** Two tabs on the starter Board, with a Card "One", and the names of the pages loaded since. */
  async function open(one: Page): Promise<{ two: Page; loads: string[] }> {
    await one.goto("/");
    await add(one, "One");
    const two = await one.context().newPage();
    await two.goto("/");
    await expect(titles(two)).toHaveText(["One"]);
    const loads: string[] = [];
    one.on("load", () => loads.push("one"));
    two.on("load", () => loads.push("two"));
    return { two, loads };
  }

  test("a Card added in each shows in both, and the open Boards stay", async ({
    page: one,
  }) => {
    const { two, loads } = await open(one);
    await add(two, "Two");
    await expect(titles(one)).toHaveText(["One", "Two"]);
    await add(one, "Three");
    await expect(titles(two)).toHaveText(["One", "Two", "Three"]);

    const name = await heading(one).innerText();
    await boardPicker(two).click();
    await two.getByRole("button", { name: "+ New board" }).click();
    const newBoard = two.getByRole("textbox", { name: "New board name" });
    await newBoard.fill("Films");
    await newBoard.press("Enter");
    await two.keyboard.press("Escape");
    await expect(heading(two)).toHaveText("Films");
    await add(one, "Four");
    await expect(titles(one)).toHaveText(["One", "Two", "Three", "Four"]);
    await expect(heading(one)).toHaveText(name);
    await expect(heading(two)).toHaveText("Films");
    await boardPicker(two).click();
    await two.getByRole("button", { name, exact: true }).click();
    await expect(titles(two)).toHaveText(["One", "Two", "Three", "Four"]);

    for (const page of [one, two])
      await expect(page.getByRole("alert")).toHaveCount(0);
    expect(loads).toEqual([]);
    await one.reload();
    await expect(titles(one)).toHaveText(["One", "Two", "Three", "Four"]);
  });

  test("an open Card editor keeps what was typed, and closes when its Card goes", async ({
    page: one,
  }) => {
    const { two } = await open(one);
    await one.locator(".card").first().dblclick();
    const note = editor(one).getByLabel("Note");
    await note.fill("half a th");
    await add(two, "Two");
    await expect(titles(one)).toHaveText(["One", "Two"]);
    await expect(note).toHaveValue("half a th");
    await expect(note).toBeFocused();
    await note.pressSequentially("ought");
    await editor(one).getByRole("button", { name: "Save" }).click();
    await expect(two.locator(".card .note")).toHaveCount(1);

    await one.locator(".card").first().dblclick();
    await expect(editor(one).getByLabel("Note")).toHaveValue("half a thought");
    await two.locator(".card").first().focus();
    await two.keyboard.press("Delete");
    await expect(titles(one)).toHaveText(["Two"]);
    await expect(editor(one)).toHaveCount(0);
    // It doesn't open again when the Card comes back.
    await two.keyboard.press("Control+z");
    await expect(titles(one)).toHaveText(["One", "Two"]);
    await expect(editor(one)).toHaveCount(0);
    await expect(one.getByRole("alert")).toHaveCount(0);
  });

  test("a message of what was done goes when it couldn't be stored", async ({
    page: one,
  }) => {
    // Neither tab hears of the other.
    await one.context().addInitScript(() => {
      BroadcastChannel.prototype.postMessage = () => {};
    });
    await one.goto("/");
    const pile = one.getByRole("textbox", { name: "Add to My pile" });
    await pile.fill("Later");
    await pile.press("Enter");
    const { two } = await open(one);
    await add(one, "Two");

    await two.getByRole("button", { name: "Add 1 to list…" }).click();
    await two.getByRole("menu").getByRole("menuitem").first().click();
    await expect(two.getByText(/was not saved, because/)).toBeVisible();
    await expect(titles(two)).toHaveText(["One", "Two"]);
    await expect(two.getByText(/^Added 1 Item/)).toHaveCount(0);
  });
});
