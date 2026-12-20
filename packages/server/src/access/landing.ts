// The landing page as this server shows it (SPEC §7.10).
import type { AccessSettings } from "../config.ts";

/** `html` without the parts of a way in, which `landing.html` marks with a pair of comments. */
function without(html: string, way: "steam" | "password"): string {
  return html.replace(
    new RegExp(`<!-- way-in:${way} -->.*?<!-- /way-in:${way} -->`, "gs"),
    "",
  );
}

/**
 * The built landing page with only the ways in that are on, and its picture's whole address, as many
 * chats show no picture for a path. The password's form is open when it is the only way in. Without
 * access control the page stays as it was built.
 */
export function landingPage(html: string, access?: AccessSettings): string {
  if (access === undefined) return html;
  let page = html;
  if (!access.steamSignIn)
    page = without(page, "steam").replaceAll("<details>", "<details open>");
  if (access.password === undefined) page = without(page, "password");
  return page.replace(
    /(<meta\s+property="og:image"\s+content=")(?=\/)/,
    (tag) => tag + access.origin,
  );
}
