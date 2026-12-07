import { describe, expect, it } from "vitest";
import { backupFileName, boardFileName } from "./files.ts";

describe("file names", () => {
  it("dates a Backup by the local date", () => {
    expect(backupFileName(new Date(2026, 0, 5, 23, 59))).toBe(
      "sortpile-backup-2026-01-05.json",
    );
  });

  it("names an Export after its Board, as a legal file name", () => {
    expect(boardFileName("Games: 2026/27?", "md")).toBe("Games 2026 27.md");
    expect(boardFileName(" ../ ", "txt")).toBe("board.txt");
    expect(boardFileName("Jocuri ținute", "txt")).toBe("Jocuri ținute.txt");
  });
});
