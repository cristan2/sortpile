import { MY_PILE_ID, type HandedPage } from "@sortpile/core";
import { describe, expect, it } from "vitest";
import { editedPage, fieldsOf, type PageFields } from "./edited.ts";

const page: HandedPage = {
  id: "a",
  targetUrl: "https://shop.example/lamp",
  pile: MY_PILE_ID,
  preview: {
    title: "Desk lamp",
    site: "Shop",
    imageUrl: "https://shop.example/lamp.png",
    price: { amount: 3999, currency: "EUR", fetchedAt: 1 },
    fetchedAt: 1,
  },
  pageType: "Product",
  note: "Brushed steel",
};

const edited = (change: Partial<PageFields>, of = page) =>
  editedPage(of, { ...fieldsOf(of), ...change }, undefined);

describe("fieldsOf", () => {
  it("fills in what the page gives", () => {
    expect(fieldsOf(page)).toEqual({
      title: "Desk lamp",
      imageUrl: "https://shop.example/lamp.png",
      note: "Brushed steel",
      type: "product",
      userTags: [],
      amount: "39.99",
      currency: "EUR",
    });
  });

  it("takes the Type from the address first, and leaves it empty when nothing says", () => {
    const steam = "https://store.steampowered.com/app/620/";
    expect(fieldsOf({ ...page, targetUrl: steam }).type).toBe("game");
    expect(fieldsOf({ ...page, pageType: "Recipe" }).type).toBe("");
  });
});

describe("editedPage", () => {
  it("sends an unchanged page as it was read", () => {
    expect(edited({})).toEqual(page);
    const unread: HandedPage = {
      id: "b",
      targetUrl: "https://shop.example/",
      pile: MY_PILE_ID,
    };
    expect(edited({}, unread)).toEqual(unread);
  });

  it("sends each changed field, and only that, as the user's", () => {
    expect(edited({ title: " My\nlamp " })).toEqual({
      ...page,
      manualPreview: { title: "My lamp" },
    });
    const imageUrl = "https://shop.example/side.png";
    expect(edited({ imageUrl })).toEqual({
      ...page,
      manualPreview: { title: "", imageUrl },
    });
    expect(edited({ type: "other" })).toEqual({ ...page, type: "other" });
    expect(edited({ userTags: ["desk", "Desk "] })).toEqual({
      ...page,
      userTags: ["desk"],
    });
    expect(edited({ amount: "20,5" })).toEqual({
      ...page,
      manualPrice: { amount: 2050, currency: "EUR" },
    });
    expect(edited({ currency: "RON" })).toEqual({
      ...page,
      manualPrice: { amount: 3999, currency: "RON" },
    });
    expect(edited({ note: "Mine" })).toEqual({ ...page, note: "Mine" });
  });

  it("leaves out what the user took away", () => {
    expect(edited({ imageUrl: undefined }).preview).not.toHaveProperty(
      "imageUrl",
    );
    expect(edited({ amount: "" }).preview).not.toHaveProperty("price");
    expect(edited({ amount: "" })).not.toHaveProperty("manualPrice");
    expect(edited({ type: "" })).not.toHaveProperty("pageType");
    expect(edited({ note: " " })).not.toHaveProperty("note");
  });

  it("keeps the page's title when the user's is blank", () => {
    expect(edited({ title: " " })).toEqual(page);
  });

  it("keeps a type that only sortpile may know", () => {
    const recipe = { ...page, pageType: "Recipe" };
    expect(edited({}, recipe)).toEqual(recipe);
  });

  it("names the destination", () => {
    expect(
      editedPage(page, fieldsOf(page), { listId: "l" }).destination,
    ).toEqual({ listId: "l" });
  });
});
