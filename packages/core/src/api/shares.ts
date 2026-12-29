// The shapes of the Share link endpoints (SPEC §12.2, §13.3), shared by the web app and the server.
import type { Timestamp } from "../model/types.ts";

/** `POST` makes a Share link; `GET` and `DELETE` on `SHARES_PATH/<id>` read and delete one. */
export const SHARES_PATH = "/api/shares";

/** Where a Share link's page is (§13.4): `<SHARE_PAGE_PATH>/<id>`, with the key after `#`. */
export const SHARE_PAGE_PATH = "/share";

/** Carries the delete token of a `DELETE`: a header, since a URL may end up in a log. */
export const DELETE_TOKEN_HEADER = "x-sortpile-delete-token";

/** Length of a Share link's id *(default, §13.3.1)*: 60 bits of randomness. */
export const SHARE_ID_LENGTH = 10;

/** Largest encrypted copy, in bytes *(default, §13.3.6)*. */
export const MAX_ENCRYPTED_COPY_BYTES = 1024 * 1024;

const HOURS_PER_DAY = 24;

/** How long a Share link may work, in hours (§13.5.2): 1 hour, 12 hours, 1 day, 3 days or 1 week. */
export const shareLifetimes = [
  1,
  12,
  HOURS_PER_DAY,
  3 * HOURS_PER_DAY,
  7 * HOURS_PER_DAY,
] as const;
export type ShareLifetime = (typeof shareLifetimes)[number];

/** How long a Share link works unless its maker chooses otherwise *(default, §13.5.2)*. */
export const DEFAULT_SHARE_LIFETIME: ShareLifetime = 12;

export interface NewShareRequest {
  /** The encrypted copy, in base64url without padding. */
  readonly encryptedCopy: string;
  readonly lifetimeHours: ShareLifetime;
  /** The SHA-256 of the delete token's text, in lowercase hex. */
  readonly deleteTokenHash: string;
}

export interface NewShareResponse {
  readonly id: string;
  readonly expiresAt: Timestamp;
}

export interface ShareResponse {
  /** The encrypted copy, in base64url without padding. */
  readonly encryptedCopy: string;
  readonly createdAt: Timestamp;
  readonly expiresAt: Timestamp;
}
