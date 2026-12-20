import { expect, it } from "vitest";
import { landingPage } from "./landing.ts";

it("gives the picture its whole address, as the build leaves it a path", () => {
  const tag = (content: string) =>
    `<meta property="og:image" content="${content}" />\n<meta property="og:image:width" content="1920" />`;
  const access = {
    sessionSecret: "made-up-session-secret-of-40-characters!",
    origin: "https://sortpile.example",
    steamSignIn: true,
    blockedSteamIds: new Set<string>(),
  };
  const built = tag("/assets/board.png");
  expect(landingPage(built, access)).toBe(
    tag("https://sortpile.example/assets/board.png"),
  );
  expect(landingPage(built)).toBe(built);
});
