import { describe, expect, it } from "vitest";
import { scrollersFor } from "./autoscroll.ts";

describe("scrollersFor", () => {
  // Elements as paths: a scroller holds a container when the container's path starts with its own.
  const holds = (scroller: string, container: string) =>
    container.startsWith(scroller);
  const board = "board";
  const listOne = "board/one/cards";
  const listTwo = "board/two/cards";
  const menu = "menu/boards";
  const scrollers = [board, listOne, listTwo];

  it("scrolls the Board and every List for a Card", () => {
    expect(scrollersFor(scrollers, [listOne, listTwo], holds)).toEqual([
      board,
      listOne,
      listTwo,
    ]);
  });

  it("scrolls only the Board for a List, whose zone is the Board itself", () => {
    expect(scrollersFor(scrollers, [board], holds)).toEqual([board]);
  });

  it("scrolls nothing on the Board for a Board row in the menu", () => {
    expect(scrollersFor(scrollers, [menu], holds)).toEqual([]);
  });
});
