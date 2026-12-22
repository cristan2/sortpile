# Sync goes through the user's own Dropbox, as one whole file

A person who uses sortpile in two browsers can turn on Sync in each. The browser then keeps one file, with the content of a Backup, in sortpile's own folder of their Dropbox, and talks to Dropbox directly. Our server takes no part, so ADR 0002 still holds: user data lives in the browser and the server keeps none. Sync is off until the user turns it on.

The file is replaced whole, never merged. When this browser and the file have both changed, the user picks which to keep, and the other is saved as a Backup first.

## Considered Options

- **Google Drive**: more people have an account, but Google gives a browser-only app no refresh token, and renewing access needs a click each time it expires. Staying linked would need our server to handle tokens.
- **Our server, per Steam account**: nothing to link, but the server would hold user data, with deletion, privacy and backups to handle, and people who use the password have no identity. It would supersede ADR 0002.
- **A file in a folder that Dropbox, Drive or OneDrive syncs on the computer**: no account to link, but it works only in Chrome and Edge on desktop, which may ask for permission again.
- **Merging records**: edits in two browsers would both survive, but deletions leave no trace today, so a deleted Card could come back, and two orders of one List need a rule. Much more work than one person moving between devices needs.

## Consequences

- The Dropbox app is registered by the owner. Until Dropbox approves it, it can link at most 500 people, and past 50 it must be approved within two weeks or no one new can link.
- Each browser stores a Dropbox refresh token that doesn't expire by itself. Dropbox's guide suggests that browser-only apps do without one, but then every few hours would need a new sign-in. The token reaches sortpile's own folder only, and the user can revoke it.
- The Dropbox app key is in the web app's code. It names the app, as any OAuth client id does, and is not a secret: the sign-in uses PKCE, with no app secret.
- The file is readable by anyone who can open the user's Dropbox. It is a valid Backup, so it can be restored by hand.
- Another provider only has to read and write one file and refuse to overwrite a newer one.
