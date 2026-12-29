# Pages from outside the app come in through a neutral entry point

The browser extension has to add Items to data that lives in the web app's IndexedDB (ADR 0002). The app gets a small entry point: a message interface on its own page that names the Boards and their Lists, and adds one page as an Item. The app does the adding, with an ordinary operation. It doesn't know who calls: neither its interface nor its code mentions an extension, and every setting of the extension stays in the extension.

The entry point works only while sortpile is open in a tab. A page saved while none is waits in the extension, which says clearly that it isn't in sortpile yet, and is handed over when sortpile next opens.

## Considered Options

- **The extension writes to IndexedDB itself**: it can do so only from an open sortpile tab anyway. That tab would not notice the change, and its next one could undo it. Every change of the data's shape would break the extension.
- **The extension opens a sortpile tab for each save**: nothing would wait, but every save would load the app and disturb the user.
- **Saving works only while sortpile is open**: simplest, but it refuses the user at the moment they want to save.
- **Our server passes the pages on**: it would hold user data, against ADR 0002.

## Consequences

- A waiting page is in neither Sync nor a Backup, and is lost if the extension is removed.
- The extension and the app are updated apart, so the entry point carries a version, and the app keeps answering the versions still in use.
- The extension lives in this repository, as `packages/extension`, and shares `core`. The web app may not import from it.
