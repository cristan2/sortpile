/**
 * A Card shows its image as a CSS background, not an `<img>` (T10): with `content-visibility` on Cards,
 * Edge lays out every skipped Card holding an `<img>` one at a time a few seconds after load, freezing
 * the page for about 400 ms on the 1,000-Card Board. A background fires no `error`, so `watchImage`
 * loads the image once more off the page to learn whether it broke.
 */

/** `url` as a CSS `url()` value, quoted so that no character in it can end the value early. */
export function cssUrl(url: string): string {
  const escaped = url.replace(/["\\\n\r\f]/g, (char) =>
    char === '"' || char === "\\"
      ? `\\${char}`
      : `\\${char.codePointAt(0)!.toString(16)} `,
  );
  return `url("${escaped}")`;
}

export interface WatchedImage {
  /** The image to check, or undefined when there is none. */
  url: string | undefined;
  /** Called with the URL that failed to load. */
  onbroken: (url: string) => void;
}

/**
 * A Svelte action for a Card: once the Card is first rendered (not skipped by `content-visibility`), it
 * loads `url` off the page and calls `onbroken` if that fails. Cards never shown load nothing, as with
 * a lazy `<img>`; the browser's cache serves the background the same file.
 */
export function watchImage(
  node: Element,
  watched: WatchedImage,
): { update: (next: WatchedImage) => void; destroy: () => void } {
  let current = watched;
  let shown = false;
  let probe: HTMLImageElement | undefined;

  const stop = (): void => {
    if (probe !== undefined) probe.onerror = null;
    probe = undefined;
  };
  const start = (): void => {
    stop();
    const url = current.url;
    if (url === undefined) return;
    const image = new Image();
    image.onerror = () => current.onbroken(url);
    image.src = url;
    probe = image;
  };
  const onstatechange = (event: Event): void => {
    if (shown || (event as ContentVisibilityAutoStateChangeEvent).skipped)
      return;
    shown = true;
    start();
  };

  node.addEventListener("contentvisibilityautostatechange", onstatechange);
  return {
    update(next) {
      const changed = next.url !== current.url;
      current = next;
      if (shown && changed) start();
    },
    destroy() {
      stop();
      node.removeEventListener(
        "contentvisibilityautostatechange",
        onstatechange,
      );
    },
  };
}
