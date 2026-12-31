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

## Install it for good in Firefox

Normal Firefox keeps only an extension that Mozilla has signed. It is signed without being listed on their site, with a Mozilla account of your own:

1. Raise `version` in `packages/extension/package.json`, unless this version was never uploaded, run `npm install` so that the lockfile follows, and commit both.
2. Run `npm run package:extension`. It makes `sortpile-<version>.zip` and `sortpile-<version>-source.zip` in `packages/extension/dist`.
3. The first time, open <https://addons.mozilla.org/developers/addon/submit/> and choose "On your own". Later, open the add-on under "My Submissions" there and upload a new version of it.
4. Upload `sortpile-<version>.zip`. Asked about source code, say yes, as the build joins files, and upload `sortpile-<version>-source.zip`. In the notes for reviewers, write "Build steps: packages/extension/README.md".
5. Mozilla sends an email once it is signed. Download the `.xpi` file from "My Submissions".
6. In Firefox, open `about:addons`, click the cog, choose "Install Add-on From File…" and pick the `.xpi` file.

No key is needed for this, and none belongs in the repository.

**An update** is the same again: it doesn't come by itself. Installed over the old one, it keeps the settings and the waiting pages, as the add-on's id stays the same.

### Build it from the source file

For Mozilla's reviewers. It needs Node 26 or later with its npm, on any system. From the root of the unpacked file:

```
npm ci
npm run build:extension
```

`packages/extension/dist/firefox` then holds the same files as the zip file that was uploaded.

## Load it

- **Firefox**, to try a build: open `about:debugging#/runtime/this-firefox`, choose "Load Temporary Add-on…" and pick `dist/firefox/manifest.json`. Firefox forgets it when it closes.
- **Chrome**: open `chrome://extensions`, turn on "Developer mode", choose "Load unpacked" and pick the `dist/chromium` folder.
- **Opera**: the same, at `opera://extensions`.

After a new build, press the extension's reload button on that page: that is also how to update it. Don't move or delete the folder, as the browser reads it each time it starts. Then click the puzzle icon in the toolbar and pin sortpile, so that its icon always shows.

## The shortcut

**Alt+Q** does what a click on the icon does. To change it, in Firefox open `about:addons`, click the cog and choose "Manage Extension Shortcuts"; in Chrome open `chrome://extensions/shortcuts`, and in Opera `opera://extensions/shortcuts`.

## Test it

- `npm run check` covers its types, its lint and its unit tests.
- `npm run e2e:extension` tries a build in Playwright's full Chromium, which it downloads the first time, with a sortpile of its own.
- Nothing tests it in Firefox automatically: try a change there by hand.
