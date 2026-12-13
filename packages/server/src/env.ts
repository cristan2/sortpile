// Secrets come only from the environment (SPEC §12.6). Values are never logged or returned.

export const SECRET_NAMES = [
  "STEAM_API_KEY",
  "TWITCH_CLIENT_ID",
  "TWITCH_CLIENT_SECRET",
  "TMDB_TOKEN",
  "ITAD_API_KEY",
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
  if (!hasKey(name, env)) throw new MissingKeyError(name);
  return env[name] as string;
}

export class MissingKeyError extends Error {
  readonly keyName: SecretName;
  constructor(keyName: SecretName) {
    super(`${keyName} is not set`);
    this.name = "MissingKeyError";
    this.keyName = keyName;
  }
}
