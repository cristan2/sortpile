import { createHash } from "node:crypto";
import type { BrowserContext, Request, Route } from "@playwright/test";

/** What a browser may ask of any address, so that a test sees every attempt to reach the real Dropbox. */
const DROPBOX = /^https:\/\/([\w-]+\.)*dropbox(api)?\.com\//;

/** The headers Dropbox sends to pages of other origins. */
const CORS = {
  "access-control-allow-origin": "*",
  "access-control-allow-headers": "authorization,content-type,dropbox-api-arg",
  "access-control-expose-headers": "Dropbox-API-Result",
};

const contentHash = (text: string) =>
  createHash("sha256").update(text).digest("base64url");

/**
 * One user's Dropbox, answered by Playwright: nothing reaches the real one. Give it to the contexts of
 * several browsers with `answer`. It checks PKCE and revisions as Dropbox does.
 */
export class FakeDropbox {
  file: { text: string; rev: string } | null = null;
  /** The paths asked, in order. */
  readonly calls: string[] = [];
  /** Every token and code given out, and every verifier seen: none may show up elsewhere. */
  readonly secrets: string[] = [];
  /** The user presses Cancel on Dropbox's page. */
  cancels = false;
  /** Runs once, before the next upload is answered. */
  beforeUpload: (() => Promise<void>) | undefined;
  readonly #challenges = new Map<string, string>();
  readonly #refreshTokens = new Set<string>();
  /** Each access token's refresh token. */
  readonly #accessTokens = new Map<string, string>();
  #count = 0;

  async answer(context: BrowserContext): Promise<void> {
    await context.route(DROPBOX, (route) => this.#answer(route));
  }

  put(text: string): void {
    this.file = { text, rev: this.#next("rev") };
  }

  /** The user removes sortpile on Dropbox's own page. */
  revokeAll(): void {
    this.#refreshTokens.clear();
    this.#accessTokens.clear();
  }

  get linkedBrowsers(): number {
    return this.#refreshTokens.size;
  }

  #next(kind: string): string {
    return `${kind}-${++this.#count}`;
  }

  #secret(kind: string): string {
    const secret = this.#next(`secret-${kind}`);
    this.secrets.push(secret);
    return secret;
  }

  async #answer(route: Route): Promise<void> {
    const request = route.request();
    const { pathname, searchParams } = new URL(request.url());
    if (request.method() === "OPTIONS")
      return route.fulfill({ status: 200, headers: CORS });
    this.calls.push(pathname);
    if (pathname === "/oauth2/authorize") {
      const back = new URL(searchParams.get("redirect_uri")!);
      back.searchParams.set("state", searchParams.get("state")!);
      if (this.cancels) back.searchParams.set("error", "access_denied");
      else {
        const code = this.#secret("code");
        this.#challenges.set(code, searchParams.get("code_challenge")!);
        back.searchParams.set("code", code);
      }
      return route.fulfill({ status: 302, headers: { location: back.href } });
    }
    const json = (body: unknown, status = 200) =>
      route.fulfill({ status, json: body, headers: CORS });
    if (pathname === "/oauth2/token") return this.#token(request, json);

    const token = (await request.headerValue("authorization"))?.slice(7) ?? "";
    const refreshToken = this.#accessTokens.get(token);
    if (refreshToken === undefined)
      return json({ error_summary: "invalid_access_token/" }, 401);
    const arg = JSON.parse(
      (await request.headerValue("dropbox-api-arg")) ?? "{}",
    ) as { mode: { update?: string } };
    switch (pathname) {
      case "/2/auth/token/revoke":
        this.#refreshTokens.delete(refreshToken);
        this.#accessTokens.delete(token);
        return json(null);
      case "/2/files/get_metadata":
        return this.file === null
          ? json({ error_summary: "path/not_found/" }, 409)
          : json({ ".tag": "file", rev: this.file.rev });
      case "/2/files/download":
        return this.file === null
          ? json({ error_summary: "path/not_found/" }, 409)
          : route.fulfill({
              body: this.file.text,
              headers: {
                ...CORS,
                "content-type": "application/octet-stream",
                "dropbox-api-result": JSON.stringify({ rev: this.file.rev }),
              },
            });
      case "/2/files/upload": {
        const before = this.beforeUpload;
        this.beforeUpload = undefined;
        await before?.();
        if (this.file?.rev !== arg.mode.update)
          return json({ error_summary: "path/conflict/file/" }, 409);
        this.put(request.postData()!);
        return json({ rev: this.file!.rev });
      }
      default:
        return json({}, 404);
    }
  }

  #token(
    request: Request,
    json: (body: unknown, status?: number) => Promise<void>,
  ): Promise<void> {
    const form = new URLSearchParams(request.postData()!);
    let refreshToken = form.get("refresh_token")!;
    if (form.get("grant_type") === "authorization_code") {
      const code = form.get("code")!;
      const verifier = form.get("code_verifier")!;
      this.secrets.push(verifier);
      const isRight = this.#challenges.get(code) === contentHash(verifier);
      this.#challenges.delete(code);
      if (!isRight) return json({ error: "invalid_grant" }, 400);
      refreshToken = this.#secret("refresh");
      this.#refreshTokens.add(refreshToken);
    } else if (!this.#refreshTokens.has(refreshToken))
      return json({ error: "invalid_grant" }, 400);
    const accessToken = this.#secret("access");
    this.#accessTokens.set(accessToken, refreshToken);
    return json({ access_token: accessToken, refresh_token: refreshToken });
  }
}
