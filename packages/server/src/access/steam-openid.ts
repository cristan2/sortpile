// Signing in through Steam (SPEC §12.7): OpenID 2.0, with no key and no library. Steam sends the person
// back with an answer in the address, which anyone can write, so nothing in it counts until every check
// here holds and Steam itself confirms it.
import { isSecret } from "./secrets.ts";

/** The one address sign-ins are sent to and confirmed at. Never one taken from a request. */
export const STEAM_OPENID_ENDPOINT = "https://steamcommunity.com/openid/login";
const OPENID_NAMESPACE = "http://specs.openid.net/auth/2.0";
/** Asks Steam to say who the person is, rather than to confirm a claim. */
const IDENTIFIER_SELECT = `${OPENID_NAMESPACE}/identifier_select`;
/** Who Steam says signed in: the whole text, so that nothing can come before or after it. */
const CLAIMED_ID = /^https:\/\/steamcommunity\.com\/openid\/id\/(\d{17})$/;

export const STEAM_RETURN_PATH = "/auth/steam/return";
const STATE_PARAM = "state";

/** How long Steam may take to confirm an answer: 10 seconds. */
const CONFIRM_TIMEOUT_MS = 10 * 1000;

/** The fields Steam's signature must cover. */
const SIGNED_FIELDS = [
  "op_endpoint",
  "claimed_id",
  "identity",
  "return_to",
  "response_nonce",
  "assoc_handle",
] as const;

/**
 * The fields passed on to Steam, and no others. PHP reads `openid_claimed_id` as `openid.claimed_id`, so
 * a stray parameter could have Steam confirm another value than the one read here.
 */
const CONFIRMED_FIELDS = ["ns", ...SIGNED_FIELDS, "signed", "sig"] as const;

/** The address Steam sends the person back to, which names this sign-in's random state. */
function returnTo(origin: string, state: string): string {
  return `${origin}${STEAM_RETURN_PATH}?${STATE_PARAM}=${state}`;
}

/** Steam's page that asks the person to sign in, for a sign-in with this state. */
export function steamSignInUrl(origin: string, state: string): string {
  return `${STEAM_OPENID_ENDPOINT}?${new URLSearchParams({
    "openid.ns": OPENID_NAMESPACE,
    "openid.mode": "checkid_setup",
    "openid.return_to": returnTo(origin, state),
    "openid.realm": origin,
    "openid.identity": IDENTIFIER_SELECT,
    "openid.claimed_id": IDENTIFIER_SELECT,
  })}`;
}

/** Whether an answer belongs to the sign-in this browser started, whose state its cookie holds. */
export function isOwnSignIn(
  answer: URLSearchParams,
  state: string | undefined,
): state is string {
  return (
    state !== undefined &&
    state !== "" &&
    isSecret(answer.get(STATE_PARAM) ?? undefined, state)
  );
}

/**
 * The steamID64 an answer proves, or undefined when any check fails. `origin` and `state` are those the
 * sign-in was sent with. Steam is asked only about an answer that passes every other check.
 */
export async function steamIdFrom(
  answer: URLSearchParams,
  origin: string,
  state: string,
  fetchFn: typeof fetch = fetch,
): Promise<string | undefined> {
  const names = [...answer.keys()].filter((name) => name.startsWith("openid."));
  if (new Set(names).size !== names.length) return undefined;
  // Steam signs one field a line, so a line break in one could pass for another field.
  if (names.some((name) => /[\r\n]/.test(answer.get(name) ?? "")))
    return undefined;
  const field = (name: string) => answer.get(`openid.${name}`);
  if (field("mode") !== "id_res") return undefined;
  if (field("op_endpoint") !== STEAM_OPENID_ENDPOINT) return undefined;
  if (field("return_to") !== returnTo(origin, state)) return undefined;
  const signed = new Set(field("signed")?.split(","));
  if (!SIGNED_FIELDS.every((name) => signed.has(name))) return undefined;
  const steamId = CLAIMED_ID.exec(field("claimed_id") ?? "")?.[1];
  if (steamId === undefined) return undefined;

  const body = new URLSearchParams({ "openid.mode": "check_authentication" });
  for (const name of CONFIRMED_FIELDS) {
    const value = field(name);
    if (value !== null) body.set(`openid.${name}`, value);
  }
  return (await isConfirmed(body, fetchFn)) ? steamId : undefined;
}

/** Whether Steam says that it gave the answer in `body`, which it says only once for each. */
async function isConfirmed(
  body: URLSearchParams,
  fetchFn: typeof fetch,
): Promise<boolean> {
  try {
    const response = await fetchFn(STEAM_OPENID_ENDPOINT, {
      method: "POST",
      body,
      redirect: "error",
      signal: AbortSignal.timeout(CONFIRM_TIMEOUT_MS),
    });
    if (response.ok)
      return (await response.text()).split("\n").includes("is_valid:true");
    logUnconfirmed(`HTTP ${response.status}`);
  } catch (error) {
    logUnconfirmed(error instanceof Error ? error.name : "unknown error");
  }
  return false;
}

/** Tells the owner that Steam is out of reach. Never the answer, which names the person. */
function logUnconfirmed(reason: string): void {
  console.error(`Steam could not be asked to confirm a sign-in: ${reason}`);
}
