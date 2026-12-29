# Share links keep an encrypted copy of the Board on our server, for a week at most

A Share link opens a read-only copy of one Board for people who haven't signed in. The browser that makes the link compresses and encrypts the copy with a new random key, and uploads only the result. The server answers with an id, and the link is `/share/<id>#<key>`. A browser never sends the part after `#`, so the server never has the key and can't read the Board. Each link ends after the time its maker chose, a week at most, and the server then deletes the copy.

This narrows ADR 0002: the server now stores something that belongs to a user, but only a Board they chose to share, only encrypted, and only for a while. Everything else in ADR 0002 stands.

## Considered Options

- **The whole Board inside the link**: the server stores nothing. But a link with pictures runs to thousands of characters, more than some chat apps let a message hold, and it can never be deleted or end.
- **A short link the server can read**: simpler, and chat apps could show the Board's name. But the server, its backups and anyone who gets into them could read every shared Board.
- **A live view through the user's Dropbox**: viewers would see later changes, but only people who use Sync could share.
- **A live view on our server**: needs the server to know who owns a Board, which means accounts.

## Consequences

- Encryption protects what is stored. It doesn't protect against our own server serving a changed page that sends the key back: the person still trusts the code we deploy.
- Anyone who has the link can read the Board, and so can the chat app it is sent through. A lost key can't be recovered.
- The server can't tell what a link holds, so it can't check content. A link can only be deleted by its id.
- The server doesn't store who made a link. Deleting one takes a secret that only the browser that made it has, so another browser can't delete it.
- `/share/*` and the endpoint it reads are open to people who haven't signed in, so they have limits of their own.
- Shared copies are kept apart from the metadata cache, which can be thrown away at any time. They have no backup: if they are lost, people share again.
