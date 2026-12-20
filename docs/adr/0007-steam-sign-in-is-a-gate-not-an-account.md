# Steam sign-in is a gate, not an account

The app opens to people the owner doesn't know, so the shared password of §12.7 is no longer enough: it can't be handed to strangers, and it can't tell one person from another. Anyone with a Steam account may sign in through Steam's OpenID, and the shared password stays as a second way in for people without one. Signing in decides only who may use the server. The owner can turn Steam sign-in off with a deploy setting, which leaves only the password. It creates no account: Boards and Piles stay in the browser (ADR 0002), so signing in on another device shows an empty app, and a Backup is still how data moves.

A sign-in is kept in one signed cookie holding the steamID64 (or a mark for the password) and when it ends. The server stores no list of people. It uses the steamID64 only to check the cookie, to count requests against a limit in memory, and to fill in the profile field of a Steam Source.

## Considered Options

- **Sync Boards to the server per Steam account**: what people may expect of a sign-in, but it makes the server hold user data, with conflicts, deletion and backups to handle. Possible later behind the same storage interface, with an ADR that supersedes 0002.
- **A list of approved Steam ids**: needs no limits, but the owner must add every person by hand.
- **Sessions in SQLite**: one person could be signed out from the server, but it would be a store of who uses the app. A block list in a secret covers the case that matters.

## Consequences

- Strangers reach the server, its API keys and its cache, so request limits and a cap on the cache's size come before the app opens.
- A cookie can't be revoked one by one. Changing the session secret signs everyone out, changing the password signs out those who used it, a blocked steamID64 is refused on every request, and turning Steam sign-in off refuses everyone who came through it.
- Two people who share a browser profile see the same Boards, whoever signs in. Signing out deletes nothing.
- The landing page and the app must say where the data lives, because a sign-in suggests otherwise.
