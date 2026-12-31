// The part of the WHATWG URL API that `core` uses. Browsers and Node both provide it as a global, but
// `core`'s own typecheck loads neither one's types (SPEC §14.2), so it is declared here. The web app and
// the server typecheck `core` against their own, complete declarations, which never see this file.

declare class URL {
  constructor(url: string, base?: string | URL);
  readonly protocol: string;
  readonly username: string;
  readonly password: string;
  readonly host: string;
  readonly hostname: string;
  readonly port: string;
  readonly pathname: string;
  readonly search: string;
  readonly hash: string;
  readonly href: string;
}
