# Server, deploy and sync

Part of the [backlog](../BACKLOG.md). [WORKFLOW.md](../WORKFLOW.md) says how to plan, pick up, work and finish a step.

The server, who can reach it, and the same Boards in every browser. New steps' IDs start with `D`. SPEC: §7.10, §12, §13, §16, §17. ADR 0002, ADR 0007, ADR 0008, ADR 0011.

The app runs on fly.io for the owner and a few people they invited.

## Open steps

| ID | Step | Track | Owner | Depends on | Status |
|---|---|---|---|---|---|
| D9 | [Share links: the format, the encryption and the server's store](../build-log/D9.md) | Shared | Agent | — | In progress (step/D9-share-links-the-format) |
| D10 | [Share links: the read-only view](../build-log/D10.md) | Web | Agent | D9 | Blocked |
| D11 | [Share links: the share dialog](../build-log/D11.md) | Web | Agent | D9, D10 | Blocked |

## Ideas

Not planned, in no particular order.

**Sharing and people**

- After the first version of Share links (SPEC §13, D9 to D11):
  - Import a shared Board. The owner's idea (2026-12-30): it becomes a Pile of its own, so it would be a new kind of Source. To settle: whether its Lists come along or only its Items, what happens to an Item the receiver already has, and how someone who isn't signed in gets through sign-in without losing the link.
  - Update what an existing link shows, instead of making a new one. The delete token can prove the right to.
  - Keep links in Backups and Sync, so that every browser of the user lists them. Left out at first, since a link lasts a week at most (the owner may revisit it).
- Opening the app to everyone: a long way off (the owner's decision, 2026-12-28). [D7](../build-log/D7.md), now Closed, holds the checks to run then.
- User accounts (managed Postgres), which need an ADR that supersedes 0002.
- Separate data for each person who uses the same browser (the owner's request, 2026-12-27). Each has their own Boards, Piles, Settings and Sync, and the app lets them switch. It needs no account and nothing on the server, so ADR 0002 and ADR 0007 stand; user accounts, above, are a different idea.
  - It keeps the data apart, not private: anyone at that browser can open anyone's. The owner accepts this.
  - Until then there is one person per browser, and no step handles several people sharing Boards or Piles. Someone who needs it now can use a browser profile for each person.
  - A start: one IndexedDB database per person, since `IndexedDbStorage.open` already takes a name. What is kept outside it must be split too: the Dropbox link and sign-in, the `BroadcastChannel` and lock of Sync, the collapsed Lists and the column widths. If Sync is missed, one person's data could replace another's.
  - To settle: the word for it (not "profile", which here is a person's page at a Source, nor "account"); how a tab knows whose data it shows, and what an already open tab does on a switch; that the existing data becomes the first person's, with nothing lost; whether a Backup and a Restore are for one person or all; and deleting a person's data.

**Sync**

- Another provider behind the same `RemoteFile` interface: a file in a synced folder, or Google Drive.
- Merging edits made in two browsers, instead of asking which copy to keep. It needs a record of deletions, and a rule for two orders of one List.
- Sync through our server for signed-in people, which needs an ADR that supersedes 0002.

**Connection and offline**

- Connection indicators (the owner's idea, 2026-12-29): the app always shows whether it is connected to our server, and to the Dropbox that Sync uses. Perhaps in a footer under the Piles panel, which doesn't exist yet.
  - What is there: the server answers `/api/health`, but the web app never asks it. A message says when the session has ended (§7.10). Sync's status shows only in the open main menu (§17.6).
  - The server's states could be connected, not reachable and signed out. Dropbox's could follow `SyncStatus`: synced, changes waiting, a choice needed, failed, link refused, or Sync off.
  - To settle: where they go, on a phone and with the panel collapsed too; whether the server is asked now and then or judged by the app's own requests, as asking wakes a sleeping machine on fly.io; what a click does, such as opening Sync's choices; and whether Dropbox shows at all while Sync is off. Colour can't be the only cue (§14.4).
- An offline version, as a single HTML file (the owner's idea, 2026-12-29): Boards, Lists and Cards work with no server, and a pasted link gets a basic title from its address alone.
  - The data is already in the browser and most of the app works without the server, but opening the app needs it.
  - To settle: a file the user keeps, or the site itself opening offline through a service worker, which keeps the same data; whether browsers give a page opened from a file lasting storage; and how its data gets to and from the site, such as by a Backup.

**Debug tools**

- Try the Inspector on the deployed app with a temporary `SORTPILE_DEBUG_TOKEN` fly secret, to see how stores answer a datacenter IP, then remove the secret.
