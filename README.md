# sortpile

Gather things from anywhere (your Steam wishlist and library, GOG, Letterboxd, text and CSV files, any URL, plain text) into **Piles**, then sort them into **Lists** on your **Boards** by dragging. Local-first: your data stays in your browser.

Status: scaffold in place, implementation starting.

## Commands

Needs Node 26 or later.

```
npm install
npm run dev     # the web app
npm run dev:debug  # the same, in debug mode: the server's POST /api/inspect is on
npm run check   # typecheck, lint, tests
npm run e2e     # browser tests (Microsoft Edge)
```

The build plan is in [docs/BUILD_PLAN.md](docs/BUILD_PLAN.md).

Non-commercial. This product uses the TMDB API but is not endorsed or certified by TMDB.

## Deploy

A private deploy to [fly.io](https://fly.io), behind one shared password (any username). It takes a fly.io account with a payment method, and `flyctl`. Run these in PowerShell from the repository root, on an up-to-date `main`.

### Set up, once

Update `flyctl` and sign in:

```powershell
fly version upgrade
```

```powershell
fly auth login
```

Create the app. Its name becomes the address, `https://<name>.fly.dev`, and must be free across fly.io. Set the same name as `app` in [fly.toml](fly.toml) before going on.

```powershell
fly apps create <name>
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

### Deploy, every time

The first deploy also creates the volume that keeps the preview cache. `--ha=false` keeps the app to one machine, which the single volume needs.

```powershell
fly deploy --ha=false
```

Check that there is one machine, and that the address asks for the password in a private window:

```powershell
fly status
```

The machine stops when idle, so the first page after a pause is slower. `fly logs` shows why a deploy doesn't start: a server without `SORTPILE_PASSWORD` stops on purpose.

To change the password, which shuts everyone out until they have the new one, set it without `--stage`, which restarts the machine:

```powershell
fly secrets set "SORTPILE_PASSWORD=$(Read-Host 'Password')"
```
