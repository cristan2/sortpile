// The session a sign-in opens (SPEC §12.7): one signed value, kept in the person's cookie. The server
// stores no sessions, so everything that can end one is checked each time its value is read.
import { createHmac } from "node:crypto";
import type { AccessSettings } from "../config.ts";
import { isSecret } from "./secrets.ts";

/** How long a session lasts after it is opened or renewed: 30 days *(default, §12.7)*. */
export const SESSION_MS = 30 * 24 * 60 * 60 * 1000;

/** How a person got in. */
export type Person =
  | { readonly way: "steam"; readonly steamId: string }
  | { readonly way: "password" };

export interface Session {
  readonly person: Person;
  /** When it ends, in milliseconds since 1970. */
  readonly endsAt: number;
}

/** `steam.<steamID64>.<endsAt>.<signature>` or `password.<endsAt>.<signature>`. */
const VALUE =
  /^(?<signed>(?:steam\.(?<steamId>\d{17})|password)\.(?<endsAt>\d{1,15}))\.(?<signature>[\w-]{43})$/;

export class Sessions {
  readonly #settings: AccessSettings;
  readonly #now: () => number;

  /** `now` is the clock in milliseconds since 1970, replaceable in tests. */
  constructor(settings: AccessSettings, now: () => number = Date.now) {
    this.#settings = settings;
    this.#now = now;
  }

  /** The value of a new session's cookie. */
  open(person: Person): string {
    const who = person.way === "steam" ? `steam.${person.steamId}` : "password";
    const signed = `${who}.${this.#now() + SESSION_MS}`;
    return `${signed}.${this.#signature(signed, person.way)}`;
  }

  /**
   * The session a cookie's value holds. Undefined when the value was changed, the session has ended, or
   * its person may no longer come in: their way in was turned off, or their steamID64 blocked.
   */
  read(value: string | undefined): Session | undefined {
    const parts = VALUE.exec(value ?? "")?.groups;
    if (parts === undefined) return undefined;
    const { signed = "", steamId, signature } = parts;
    const person: Person =
      steamId === undefined ? { way: "password" } : { way: "steam", steamId };
    if (!this.allows(person)) return undefined;
    // As text: decoded, two different last characters could be the same bytes.
    if (!isSecret(signature, this.#signature(signed, person.way)))
      return undefined;
    const endsAt = Number(parts["endsAt"]);
    return endsAt > this.#now() ? { person, endsAt } : undefined;
  }

  /** Whether `person` may have a session now. */
  allows(person: Person): boolean {
    const { steamSignIn, blockedSteamIds, password } = this.#settings;
    return person.way === "steam"
      ? steamSignIn && !blockedSteamIds.has(person.steamId)
      : password !== undefined;
  }

  /** Whether less than half of a session's time is left, so that one in use never ends. */
  isRenewalDue(session: Session): boolean {
    return session.endsAt - this.#now() < SESSION_MS / 2;
  }

  /** The password is part of what its sessions' signatures cover, so changing it ends them. */
  #signature(signed: string, way: Person["way"]): string {
    const { sessionSecret, password = "" } = this.#settings;
    const hmac = createHmac("sha256", sessionSecret).update(signed);
    if (way === "password") hmac.update(`\n${password}`);
    return hmac.digest("base64url");
  }
}
