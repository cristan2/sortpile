# Sync

Part of the [build plan](../BUILD_PLAN.md), whose rules say how to pick up, work and finish a step.

Its steps' IDs start with `Y`.

The same Boards and Piles in every browser a person uses. All work on Sync belongs here. The first version is simple on purpose: one whole file in the user's own Dropbox, with no merging. SPEC: §17, §7.1, §7.10, §11. ADR 0002, ADR 0008.

Planned on 2026-12-22 with the owner, who chose Dropbox over Google Drive, our own server and a synced folder (ADR 0008).

Y1 builds the rules against a fake remote file, and the user sees nothing new. Y2 adds Dropbox and the interface. It needs the app key of a Dropbox app that the owner registers, as described in its file, which can be done at any time.

| ID | Step | Track | Owner | Depends on | Status |
|---|---|---|---|---|---|
| Y1 | [Sync rules, tested on a fake remote file](../build-log/Y1.md) | Shared | Agent | — | In progress (step/Y1-sync-rules-tested-on) |
| Y2 | [Sync with Dropbox](../build-log/Y2.md) | Web | Agent | Y1 | Blocked |

Ideas for later, none of them planned:
- Another provider behind the same `RemoteFile` interface: a file in a synced folder, or Google Drive.
- Merging edits made in two browsers, instead of asking which copy to keep. It needs a record of deletions, and a rule for two orders of one List.
- Sync through our server for signed-in people, which needs an ADR that supersedes 0002.
