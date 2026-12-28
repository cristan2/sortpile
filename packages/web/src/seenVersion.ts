import { version } from "@sortpile/core";

// The last version whose notes the user has seen (SPEC §7.1): kept in this browser in one `localStorage` key,
// never in Settings, so no Backup or Sync carries it and marking it is no change (§17.3).

export const SEEN_VERSION_KEY = "sortpile.seenVersion";

/** The project's releases on GitHub, with the notes of every version (§12.9). */
export const RELEASES_URL = "https://github.com/cristan2/sortpile/releases";

/**
 * Whether the app has notes to announce, given the `stored` version. With nothing stored, a user with data
 * had sortpile before this was kept, so there are; a new user has none to catch up on.
 */
export function isNews(
  stored: string | null,
  current: string,
  isNewUser: boolean,
): boolean {
  return stored === null ? !isNewUser : stored !== current;
}

/**
 * Reads whether there is news as the app opens, and stores the version for a new user. `isNewUser` says that
 * the browser had no data. None when the storage can't be read or written, as it could never be marked seen.
 */
export function loadNews(isNewUser: boolean): boolean {
  try {
    const stored = localStorage.getItem(SEEN_VERSION_KEY);
    if (stored === version) return false;
    // Written even when there is news, and then put back: the only way to know that it can be.
    localStorage.setItem(SEEN_VERSION_KEY, version);
    if (!isNews(stored, version, isNewUser)) return false;
    if (stored === null) localStorage.removeItem(SEEN_VERSION_KEY);
    else localStorage.setItem(SEEN_VERSION_KEY, stored);
    return true;
  } catch {
    return false;
  }
}

export function saveSeenVersion(): void {
  try {
    localStorage.setItem(SEEN_VERSION_KEY, version);
  } catch {
    // Storage went off or full since the app opened: the news stays away until the reload.
  }
}
