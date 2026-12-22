import { describe, expect, it, vi } from "vitest";
import { DropboxFile, SYNCED_COPY_PATH } from "./dropboxFile.ts";
import { DROPBOX_APP_KEY, RefusedTokenError, type FetchFn } from "./http.ts";
import {
  forgetLink,
  LINK_KEY,
  readLink,
  refuseLink,
  saveLink,
} from "./link.ts";
import {
  beginSignIn,
  exchangeCode,
  revoke,
  SIGN_IN_KEY,
  takeReturn,
} from "./signIn.ts";

const ORIGIN = "https://sortpile.example";

function memory(): Storage {
  const values = new Map<string, string>();
  return {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => void values.set(key, value),
    removeItem: (key: string) => void values.delete(key),
  } as Storage;
}

/** Answers in order, and keeps the requests. */
function answering(...answers: (Response | Error)[]) {
  const requests: Request[] = [];
  const fetchFn: FetchFn = async (input, init) => {
    requests.push(new Request(input as string, init));
    const answer = answers.shift();
    if (answer === undefined) throw new Error("An unexpected request.");
    if (answer instanceof Error) throw answer;
    return answer;
  };
  return { requests, fetchFn };
}
const access = (token = "fresh") => Response.json({ access_token: token });
const error = (summary: string, status = 409) =>
  Response.json({ error_summary: summary, error: {} }, { status });
const formOf = async (request: Request) =>
  Object.fromEntries(new URLSearchParams(await request.text()));

describe("the sign-in (§17.1.1)", () => {
  /** Begins a sign-in and comes back with `query`, given the state sent. */
  async function comeBack(query: (state: string) => string, origin = ORIGIN) {
    const session = memory();
    const address = new URL(await beginSignIn(origin, session));
    const href = `${origin}/?${query(address.searchParams.get("state")!)}`;
    const history = { state: null, replaceState: vi.fn() };
    const result = takeReturn({ href, origin }, history, session);
    return { address, session, history, href, result };
  }

  it("asks for a code with PKCE and a token that lasts, and keeps the verifier here", async () => {
    const { address, result } = await comeBack((s) => `code=c1&state=${s}`);
    expect(address.origin + address.pathname).toBe(
      "https://www.dropbox.com/oauth2/authorize",
    );
    expect(Object.fromEntries(address.searchParams)).toEqual({
      client_id: DROPBOX_APP_KEY,
      response_type: "code",
      code_challenge: expect.stringMatching(/^[\w-]{43}$/),
      code_challenge_method: "S256",
      token_access_type: "offline",
      redirect_uri: `${ORIGIN}/`,
      state: expect.stringMatching(/^[\w-]{22}$/),
    });
    const { code, verifier, redirectUri } = result as Exclude<
      typeof result,
      string | undefined
    >;
    expect({ code, redirectUri }).toEqual({
      code: "c1",
      redirectUri: `${ORIGIN}/`,
    });
    expect(address.href).not.toContain(verifier);
    const hash = await crypto.subtle.digest(
      "SHA-256",
      new TextEncoder().encode(verifier),
    );
    expect(address.searchParams.get("code_challenge")).toBe(
      Buffer.from(hash).toString("base64url"),
    );
  });

  it("takes the return out of the address, and can't use it twice", async () => {
    const { session, history, href } = await comeBack(
      (s) => `debug&code=c1&state=${s}`,
    );
    expect(String(history.replaceState.mock.calls[0]![2])).toBe(
      `${ORIGIN}/?debug=`,
    );
    expect(session.getItem(SIGN_IN_KEY)).toBeNull();
    expect(takeReturn({ href, origin: ORIGIN }, history, session)).toBe(
      "failed",
    );
  });

  it("refuses a return it didn't ask for, and tells a cancelled one from a failed one", async () => {
    const result = async (query: (state: string) => string) =>
      (await comeBack(query)).result;
    expect(await result(() => "code=c1&state=other")).toBe("failed");
    expect(await result((s) => `error=access_denied&state=${s}`)).toBe(
      "cancelled",
    );
    expect(await result((s) => `error=server_error&state=${s}`)).toBe("failed");
  });

  it("leaves an address that isn't a return alone", () => {
    const history = { state: null, replaceState: vi.fn() };
    for (const query of ["", "?debug", "?code=1", "?state=1"])
      expect(
        takeReturn(
          { href: `${ORIGIN}/${query}`, origin: ORIGIN },
          history,
          memory(),
        ),
      ).toBeUndefined();
    expect(history.replaceState).not.toHaveBeenCalled();
  });

  it("exchanges the code with the verifier and no secret", async () => {
    const { requests, fetchFn } = answering(
      Response.json({ access_token: "a", refresh_token: "r" }),
    );
    const code = { code: "c1", verifier: "v1", redirectUri: `${ORIGIN}/` };
    expect(await exchangeCode(code, fetchFn)).toEqual({
      accessToken: "a",
      refreshToken: "r",
    });
    expect(requests[0]!.url).toBe("https://api.dropboxapi.com/oauth2/token");
    expect(await formOf(requests[0]!)).toEqual({
      grant_type: "authorization_code",
      client_id: DROPBOX_APP_KEY,
      code: "c1",
      code_verifier: "v1",
      redirect_uri: `${ORIGIN}/`,
    });
  });

  it("names neither the code nor the answer when the exchange fails", async () => {
    const { fetchFn } = answering(
      Response.json({ error_description: "secret-code" }, { status: 400 }),
    );
    const code = { code: "secret-code", verifier: "v", redirectUri: "/" };
    await expect(exchangeCode(code, fetchFn)).rejects.toThrow(
      /^Dropbox answered with the error 400$/,
    );
  });

  it("revokes the tokens, and is content when they were revoked already", async () => {
    const { requests, fetchFn } = answering(access(), new Response("null"));
    await revoke("r", fetchFn);
    expect(requests[1]!.url).toMatch(/\/2\/auth\/token\/revoke$/);
    expect(requests[1]!.headers.get("authorization")).toBe("Bearer fresh");
    const refused = answering(
      Response.json({ error: "invalid_grant" }, { status: 400 }),
    );
    await revoke("r", refused.fetchFn);
  });
});

describe("the link", () => {
  it("is kept, forgotten, and refused only for the token that was refused", () => {
    const storage = memory();
    expect(readLink(storage)).toEqual({ kind: "none" });
    saveLink("r2", storage);
    refuseLink("r1", storage);
    expect(readLink(storage)).toEqual({ kind: "linked", refreshToken: "r2" });
    refuseLink("r2", storage);
    expect(readLink(storage)).toEqual({ kind: "refused" });
    expect(storage.getItem(LINK_KEY)).not.toContain("r2");
    forgetLink(storage);
    expect(readLink(storage)).toEqual({ kind: "none" });
  });

  it("reads anything else as none", () => {
    const storage = memory();
    for (const text of ["", "{", "null", "[]", '{"refreshToken":1}']) {
      storage.setItem(LINK_KEY, text);
      expect(readLink(storage)).toEqual({ kind: "none" });
    }
  });
});

describe("the synced copy in Dropbox", () => {
  const file = (...answers: (Response | Error)[]) => {
    const { requests, fetchFn } = answering(...answers);
    return { requests, file: new DropboxFile("refresh", fetchFn, "given") };
  };
  const argOf = (request: Request): unknown =>
    JSON.parse(request.headers.get("dropbox-api-arg")!);

  it("gives its revision, or null when there is none", async () => {
    const { requests, file: copy } = file(
      Response.json({ ".tag": "file", rev: "0123456789" }),
      error("path/not_found/..."),
    );
    expect(await copy.revision()).toBe("0123456789");
    expect(await copy.revision()).toBeNull();
    expect(await requests[0]!.json()).toEqual({ path: SYNCED_COPY_PATH });
    expect(requests[0]!.headers.get("authorization")).toBe("Bearer given");
  });

  it("downloads the text with its own revision, or null when it is gone", async () => {
    const { requests, file: copy } = file(
      new Response("żółw", {
        headers: { "dropbox-api-result": '{"rev":"r5"}' },
      }),
      error("path/not_found/"),
    );
    expect(await copy.download()).toEqual({ text: "żółw", revision: "r5" });
    expect(await copy.download()).toBeNull();
    expect(argOf(requests[0]!)).toEqual({ path: SYNCED_COPY_PATH });
  });

  it("uploads only over the revision expected", async () => {
    const { requests, file: copy } = file(
      Response.json({ rev: "r1" }),
      Response.json({ rev: "r2" }),
      error("path/conflict/file/"),
    );
    expect(await copy.upload("a", null)).toEqual({ revision: "r1" });
    expect(await copy.upload("b", "r1")).toEqual({ revision: "r2" });
    expect(await copy.upload("c", "r1")).toBe("changed");
    const rest = {
      path: SYNCED_COPY_PATH,
      autorename: false,
      strict_conflict: true,
      mute: true,
    };
    expect(argOf(requests[0]!)).toEqual({ ...rest, mode: { ".tag": "add" } });
    expect(argOf(requests[1]!)).toEqual({
      ...rest,
      mode: { ".tag": "update", update: "r1" },
    });
    expect(await requests[1]!.text()).toBe("b");
  });

  it("renews an expired access token once, then uses the new one", async () => {
    const { requests, file: copy } = file(
      error("expired_access_token/", 401),
      access(),
      Response.json({ rev: "r1" }),
      Response.json({ rev: "r1" }),
    );
    await copy.revision();
    await copy.revision();
    expect(await formOf(requests[1]!)).toEqual({
      grant_type: "refresh_token",
      client_id: DROPBOX_APP_KEY,
      refresh_token: "refresh",
    });
    expect(requests.map((r) => r.headers.get("authorization"))).toEqual([
      "Bearer given",
      null,
      "Bearer fresh",
      "Bearer fresh",
    ]);
  });

  it.each([
    [
      "the refresh token is",
      [Response.json({ error: "invalid_grant" }, { status: 400 })],
    ],
    ["the new token is too", [access(), error("invalid_access_token/", 401)]],
  ])("says that the link is refused when %s", async (_what, answers) => {
    const { file: copy } = file(
      error("invalid_access_token/", 401),
      ...answers,
    );
    await expect(copy.revision()).rejects.toThrow(RefusedTokenError);
  });

  it.each([
    [new TypeError("Failed to fetch"), "Dropbox could not be reached"],
    [error("path/insufficient_space/"), "your Dropbox is full"],
    [error("too_many_requests/", 429), "Dropbox is busy"],
    [
      new Response("oops", { status: 503 }),
      "Dropbox answered with the error 503",
    ],
    [Response.json({ ".tag": "folder" }), /no revision/],
  ])("says what went wrong (%#)", async (answer, message) => {
    await expect(file(answer).file.upload("a", "r1")).rejects.toThrow(message);
  });

  it("gives up on an answer that never ends", async () => {
    const timeout = vi
      .spyOn(AbortSignal, "timeout")
      .mockImplementation(() => AbortSignal.abort());
    const waiting: FetchFn = (_input, init) =>
      new Promise((_resolve, reject) => {
        if (init!.signal!.aborted) reject(init!.signal!.reason as Error);
      });
    await expect(new DropboxFile("r", waiting, "a").download()).rejects.toThrow(
      "could not be reached",
    );
    expect(timeout).toHaveBeenCalledWith(60_000);
    timeout.mockRestore();
  });
});
