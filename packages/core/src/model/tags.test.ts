import { describe, expect, it } from "vitest";
import {
  allUserTags,
  hasTag,
  mergeTags,
  sourceUserTags,
  splitTags,
  tagKey,
} from "./tags.ts";

describe("User tags", () => {
  it("compare without case and surrounding spaces", () => {
    expect(tagKey("  IMAX ")).toBe(tagKey("imax"));
    expect(hasTag(["Cinema"], " cinema")).toBe(true);
    expect(hasTag(["Cinema"], "cinemas")).toBe(false);
  });

  it("merge each once, in the spelling and order they first came, without blanks", () => {
    expect(
      mergeTags(["Cinema", " imax "], undefined, ["IMAX", "", "rewatch"]),
    ).toEqual(["Cinema", "imax", "rewatch"]);
  });

  it("split a comma-separated list", () => {
    expect(splitTags("cinema, imax")).toEqual(["cinema", "imax"]);
    expect(splitTags("comedy, w/ friends,")).toEqual(["comedy", "w/ friends"]);
    expect(splitTags("")).toEqual([]);
    expect(splitTags(undefined)).toEqual([]);
  });

  it("of an Item are its own, then its Sources'", () => {
    const item = {
      userTags: ["mine", "Cinema"],
      origins: [
        { sourceId: "a", receivedIndex: 0, userTags: ["cinema", "imax"] },
        { sourceId: "b", receivedIndex: 0 },
        { sourceId: "c", receivedIndex: 0, userTags: ["IMAX", "rewatch"] },
      ],
    };
    expect(allUserTags(item)).toEqual(["mine", "Cinema", "imax", "rewatch"]);
    expect(sourceUserTags(item)).toEqual(["cinema", "imax", "rewatch"]);
  });
});
