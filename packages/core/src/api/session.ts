// The shape of `GET /api/session` (SPEC §12.2), shared by the web app and the server.

export const SESSION_PATH = "/api/session";

/** How the person got in (§12.7): `open` while access control is off. */
export type SessionResponse =
  | { readonly access: "open" }
  | { readonly access: "steam"; readonly steamId: string }
  | { readonly access: "password" };
