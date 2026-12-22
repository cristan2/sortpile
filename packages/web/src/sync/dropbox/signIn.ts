import {
  DROPBOX_APP_KEY,
  DropboxError,
  fieldsOf,
  post,
  RefusedTokenError,
  unexpected,
  type FetchFn,
} from "./http.ts";

/**
 * Dropbox's sign-in (§17.1.1): the authorization code flow with PKCE, which needs no app secret. The
 * browser leaves for Dropbox and comes back to `/` with a one-time code in the address. The code is
 * worth nothing without the verifier, which never leaves this browser but for Dropbox.
 */

const AUTHORIZE_URL = "https://www.dropbox.com/oauth2/authorize";
const TOKEN_URL = "https://api.dropboxapi.com/oauth2/token";
const REVOKE_URL = "https://api.dropboxapi.com/2/auth/token/revoke";

/** Where the sign-in under way is kept until the return: this tab's `sessionStorage`. */
export const SIGN_IN_KEY = "sortpile.dropboxSignIn";

const VERIFIER_BYTES = 32;
const STATE_BYTES = 16;
/** What the return may add to the address. */
const RETURN_PARAMETERS = ["code", "state", "error", "error_description"];

type TextStorage = Pick<Storage, "getItem" | "setItem" | "removeItem">;

/** A code to exchange, with what only the browser that asked for it knows. */
export interface SignInCode {
  readonly code: string;
  readonly verifier: string;
  readonly redirectUri: string;
}

export interface Tokens {
  /** Good for a few hours, and kept in memory only. */
  readonly accessToken: string;
  /** Good until revoked. */
  readonly refreshToken: string;
}

function base64Url(bytes: Uint8Array): string {
  return btoa(String.fromCharCode(...bytes))
    .replaceAll("+", "-")
    .replaceAll("/", "_")
    .replace(/=+$/, "");
}

const randomText = (bytes: number) =>
  base64Url(crypto.getRandomValues(new Uint8Array(bytes)));

const redirectUriOf = (origin: string) => `${origin}/`;

/** Prepares a sign-in and returns the address at Dropbox to open. */
export async function beginSignIn(
  origin: string,
  session: TextStorage,
): Promise<string> {
  const verifier = randomText(VERIFIER_BYTES);
  const state = randomText(STATE_BYTES);
  const hash = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(verifier),
  );
  session.setItem(SIGN_IN_KEY, JSON.stringify({ verifier, state }));
  const query = new URLSearchParams({
    client_id: DROPBOX_APP_KEY,
    response_type: "code",
    code_challenge: base64Url(new Uint8Array(hash)),
    code_challenge_method: "S256",
    token_access_type: "offline",
    redirect_uri: redirectUriOf(origin),
    state,
  });
  return `${AUTHORIZE_URL}?${query}`;
}

/**
 * What the page's address says of a return from Dropbox: a code, `"cancelled"` by the user, or `"failed"`,
 * also for a return that this tab didn't ask for. `undefined` when it isn't a return. Takes the return out
 * of the address and forgets the sign-in, so neither can be used twice.
 */
export function takeReturn(
  location: Pick<Location, "href" | "origin">,
  history: Pick<History, "state" | "replaceState">,
  session: TextStorage,
): SignInCode | "cancelled" | "failed" | undefined {
  const url = new URL(location.href);
  const { searchParams } = url;
  const [code, state, error] = ["code", "state", "error"].map((name) =>
    searchParams.get(name),
  );
  if (state == null || (code == null && error == null)) return undefined;
  for (const name of RETURN_PARAMETERS) searchParams.delete(name);
  history.replaceState(history.state, "", url);

  const pending = fieldsOf(session.getItem(SIGN_IN_KEY));
  session.removeItem(SIGN_IN_KEY);
  const { verifier } = pending;
  if (pending["state"] !== state || typeof verifier !== "string")
    return "failed";
  if (code == null) return error === "access_denied" ? "cancelled" : "failed";
  return { code, verifier, redirectUri: redirectUriOf(location.origin) };
}

/** Exchanges the code of a return for this browser's tokens. */
export async function exchangeCode(
  { code, verifier, redirectUri }: SignInCode,
  fetchFn: FetchFn,
): Promise<Tokens> {
  const answer = await post(fetchFn, TOKEN_URL, {
    body: new URLSearchParams({
      grant_type: "authorization_code",
      client_id: DROPBOX_APP_KEY,
      code,
      code_verifier: verifier,
      redirect_uri: redirectUri,
    }),
  });
  const { access_token: accessToken, refresh_token: refreshToken } = fieldsOf(
    answer.text,
  );
  if (typeof accessToken !== "string" || typeof refreshToken !== "string")
    throw unexpected(answer);
  return { accessToken, refreshToken };
}

/** A new access token. Rejects with a `RefusedTokenError` when the refresh token was revoked. */
export async function renewAccess(
  refreshToken: string,
  fetchFn: FetchFn,
): Promise<string> {
  const answer = await post(fetchFn, TOKEN_URL, {
    body: new URLSearchParams({
      grant_type: "refresh_token",
      client_id: DROPBOX_APP_KEY,
      refresh_token: refreshToken,
    }),
  });
  const { access_token: accessToken, error } = fieldsOf(answer.text);
  if (error === "invalid_grant") throw new RefusedTokenError();
  if (typeof accessToken !== "string") throw unexpected(answer);
  return accessToken;
}

/** Asks Dropbox to revoke this browser's tokens (§17.1.4). Those of other browsers stay good. */
export async function revoke(
  refreshToken: string,
  fetchFn: FetchFn,
): Promise<void> {
  let accessToken: string;
  try {
    accessToken = await renewAccess(refreshToken, fetchFn);
  } catch (error) {
    // Revoked already, as by the user on Dropbox's own page.
    if (error instanceof RefusedTokenError) return;
    throw error;
  }
  const answer = await post(fetchFn, REVOKE_URL, {
    headers: { authorization: `Bearer ${accessToken}` },
  });
  if (answer.status !== 200)
    throw new DropboxError("Dropbox did not end the link");
}
