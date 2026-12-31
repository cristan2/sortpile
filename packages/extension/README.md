# The sortpile browser extension

Saves the page you are on to sortpile (SPEC §19, ADR 0009, ADR 0010). It is for Firefox 140 or later, and for Chrome, Opera and other Chromium browsers from version 127.

It reads a page only when you click its icon or choose "Save with options…" in the icon's right-click menu, hands it to the sortpile you have open, or keeps it until you open sortpile, and sends nothing to any server.

## Build it

From the repository's root:

```
npm install
npm run build:extension            # works with https://sortpile.fly.dev
npm run build:extension -- --dev   # works with a sortpile on this computer (npm run dev)
```

It makes one folder for each kind of browser in `packages/extension/dist`: `firefox` and `chromium`, or `firefox-dev` and `chromium-dev`.

## Load it

- **Firefox**: open `about:debugging#/runtime/this-firefox`, choose "Load Temporary Add-on…" and pick `dist/firefox/manifest.json`. Firefox forgets it when it closes.
- **Chrome**: open `chrome://extensions`, turn on "Developer mode", choose "Load unpacked" and pick the `dist/chromium` folder.
- **Opera**: the same, at `opera://extensions`.

After a new build, press the extension's reload button on that page. Then click the puzzle icon in the toolbar and pin sortpile, so that its icon always shows.

## Test it

- `npm run check` covers its types, its lint and its unit tests.
- `npm run e2e:extension` tries a build in Playwright's full Chromium, which it downloads the first time, with a sortpile of its own.
- Nothing tests it in Firefox automatically: try a change there by hand.
