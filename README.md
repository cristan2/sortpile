# sortpile

Gather things from anywhere (your Steam wishlist and library, GOG, Letterboxd, IMDb, Goodreads, Open Library, text and CSV files, any URL, plain text) into **Piles**, then sort them into **Lists** on your **Boards** by dragging. Local-first: your data stays in your browser, unless you turn on Sync, which copies it to your own Dropbox, or share a Board with a link, for which our server keeps an encrypted copy it can't read, for a limited time.

Status: scaffold in place, implementation starting.

## Commands

Needs Node 26 or later.

```
npm install
npm run dev     # the web app
npm run dev:debug  # the same, in debug mode: the server's POST /api/inspect is on
npm run check   # typecheck, lint, tests
npm run e2e     # browser tests (downloads a headless Chromium the first time)
```

What is left to build is in [docs/BACKLOG.md](docs/BACKLOG.md).

Non-commercial. This product uses the TMDB API but is not endorsed or certified by TMDB.

## Deploy

A deploy to [fly.io](https://fly.io) that opens only to people who sign in: with one shared password, and, when you turn it on, with any Steam account. It takes a fly.io account with a payment method, and `flyctl`. Run these in PowerShell from the repository root, on an up-to-date `main`.

### Set up, once

Update `flyctl` and sign in:

```powershell
fly version upgrade
```

```powershell
fly auth login
```

Create the app. Its name becomes the address, `https://<name>.fly.dev`, and must be free across fly.io. Set the same name as `app` and in `SORTPILE_ORIGIN` in [fly.toml](fly.toml) before going on.

```powershell
fly apps create <name>
```

Set the session secret, which signs the cookies of the people who signed in. This makes a random one and never shows it:

```powershell
"SORTPILE_SESSION_SECRET=$([guid]::NewGuid().ToString('N') + [guid]::NewGuid().ToString('N'))" | fly secrets import --stage
```

Set the password, a long random one of letters and digits. It is typed at a prompt, which keeps it out of the shell's history:

```powershell
fly secrets set --stage "SORTPILE_PASSWORD=$(Read-Host 'Password')"
```

Set the API keys from `.env`, only those that have a value, and check the names:

```powershell
Get-Content .env | Select-String '^(STEAM_API_KEY|TWITCH_CLIENT_ID|TWITCH_CLIENT_SECRET|TMDB_TOKEN|ITAD_API_KEY)=.+' | ForEach-Object Line | fly secrets import --stage
```

```powershell
fly secrets list
```

### Release a new version

Each version has an entry in the [changelog](CHANGELOG.md), a tag, a [GitHub release](https://github.com/cristan2/sortpile/releases) and a deploy. It takes `gh` and `flyctl`, both signed in.

1. In Claude Code, run `/release`. It drafts the changelog's entry from what was merged since the last release, and opens a pull request. `/release` or `/release patch` raises the last number of the version (0.1.3 → 0.1.4), `/release minor` the middle one (0.2.0), and `/release major` the first (1.0.0). To choose the version yourself, name it: `/release 0.4.0`.
2. Edit the entry as you like, and merge the pull request.
3. Publish it:

```powershell
npm run release
```

It shows the version, its changelog and what it will do, and asks before it does anything. It works on the release's own commit in a temporary folder, so your branch and your changes don't matter. If it stops halfway, run it again: it continues where it stopped.

### Deploy by hand

For the first deploy, which also creates the volume that keeps the preview cache and the Share links' encrypted copies, or to repair a deploy without a new version. `--ha=false` keeps the app to one machine, which the single volume needs.

```powershell
fly deploy --ha=false
```

Check that there is one machine, and that the address shows the landing page in a private window:

```powershell
fly status
```

The machine stops when idle, so the first page after a pause is slower. `fly logs` shows why a deploy doesn't start: a server stops on purpose without `SORTPILE_SESSION_SECRET`, `SORTPILE_ORIGIN` or any way to sign in, and the message names what is missing.

### Change who gets in

Signing in only lets a person use the server. Their Boards stay in their browser, and none of these changes deletes any.

**Turn Steam sign-in on or off**: set `SORTPILE_STEAM_SIGN_IN` to `"on"` or `"off"` in [fly.toml](fly.toml), and deploy. On lets in anyone with a Steam account. Off signs out everyone who came in through Steam, and leaves only the password. Turned on again within 30 days, it lets their old sessions back in, unless you also set a new session secret.

**Block a Steam account**: set every blocked steamID64, separated by commas. Each is refused from its next request. Setting the list replaces the old one, and `fly secrets unset SORTPILE_BLOCKED_STEAM_IDS` empties it.

```powershell
fly secrets set "SORTPILE_BLOCKED_STEAM_IDS=$(Read-Host 'steamID64s, separated by commas')"
```

**Change the password**: it signs out everyone who used the old one, and nobody else. Without `--stage`, the machine restarts with it at once:

```powershell
fly secrets set "SORTPILE_PASSWORD=$(Read-Host 'Password')"
```

**Sign everyone out**: set a new session secret.

```powershell
"SORTPILE_SESSION_SECRET=$([guid]::NewGuid().ToString('N') + [guid]::NewGuid().ToString('N'))" | fly secrets import
```
