// Secrets come only from the environment (SPEC §12.6). Values are never logged or returned.

export const SECRET_NAMES = [
  "STEAM_API_KEY",
  "TWITCH_CLIENT_ID",
  "TWITCH_CLIENT_SECRET",
  "TMDB_TOKEN",
] as const;

export type SecretName = (typeof SECRET_NAMES)[number];

export type Env = Readonly<Record<string, string | undefined>>;

/** True when the named secret is set to a non-blank value. */
export function hasKey(name: SecretName, env: Env = process.env): boolean {
  const value = env[name];
  return value !== undefined && value.trim() !== "";
}

/** The value of a secret, for the provider that needs it. Throws a message that names the key, never its value. */
export function requireKey(name: SecretName, env: Env = process.env): string {
  const value = env[name];
  if (value === undefined || value.trim() === "") {
    throw new MissingKeyError(name);
  }
  return value;
}

export class MissingKeyError extends Error {
  readonly keyName: SecretName;
  constructor(keyName: SecretName) {
    super(`${keyName} is not set`);
    this.name = "MissingKeyError";
    this.keyName = keyName;
  }
}
