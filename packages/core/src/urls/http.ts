// Rules about web URLs that the web app and the server share.

/** Whether a URL's `protocol` is `http:` or `https:`, the only schemes sortpile previews or links to. */
export function isHttpProtocol(protocol: string): boolean {
  return protocol === "http:" || protocol === "https:";
}

/** A host as a site's name: lower-case, without a trailing dot or a leading `www.` (§5.2). */
export function siteOfHost(hostname: string): string {
  return hostname
    .toLowerCase()
    .replace(/\.$/, "")
    .replace(/^www\./, "");
}
