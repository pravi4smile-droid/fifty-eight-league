# Fifty Six League — Thuruppu Game Tracker

Weekly score tracker for Thuruppu (28/56). Supports 4/6/8/10 players, a saved
roster with dropdown seat assignment, round-table view with team colours, team &
thani bid scoring, automatic 6-6 round resets, end-of-week points tally, and a
per-player season leaderboard.

Sign in with Google — only emails on the league list get in. When deployed and online, **every change is saved to a private
Vercel Blob store** and shared across all your friends' devices (it survives
refreshes and redeploys). If the server can't be reached it falls back to the
browser's local storage and syncs up when it's back online — the header badge
shows which state you're in.

## Using the app

The header shows who's signed in. The layout adapts to the screen: a bottom
dock on phones (slimmer when the phone is on its side), a wider column on
tablets, and a top nav with two-column cards on laptops and desktops.

Tabs:

- **New game** — pick how many are playing, assign seats (alternate seats =
  alternate teams), enter the bid, and save each game. Team scores auto-reset to
  6-6 when a round is won.
- **This week** — the current week's games, rounds won, and the end-of-week
  points tally entry.
- **Season** — leaderboard, season stats, a **per-week matchup summary** (who was
  on Team 1 vs Team 2 and the final score), **Add a past game day**, and
  **Edit points** on any past week.
- **Roster** — your regular players. Add once; tap ✎ to **rename** (the change
  propagates through all past games) or × to remove (history is kept).
- **Data** — **History** of every change, export/import a JSON backup, view raw
  data, set who this device is, sign out.

### Add a past game day

On the **Season** tab, "Add a past game day" lets you log a night you didn't
track live: pick the date (calendar), enter each team's score, and tap T1/T2 per
player. **The team score is given to every player on that team** for the
leaderboard; type a number in a player's box only to override that one player.

### Edit a previous week's points

Each week card on the **Season** tab has an **Edit points** button. For manually
entered weeks you can change the team scores (which re-apply to everyone, minus
any overrides); for live-tracked weeks you can adjust each player's tally.

### Rank movement

Once the latest week's points tally is entered, the leaderboard shows each
player's movement next to their name: **▲ green** for places gained, **▼ red**
for places lost, a grey dash for no change, and **NEW** for a first appearance.
The comparison is against the standings as they stood *before* that week, so it
answers "who moved after this week's games". Note a player can gain points and
still drop a place if newcomers land above them. The podium shows the same
movement by points; the table's arrows follow whichever column it's sorted by.

### King Maker & Joker badges (12-0 rounds)

In both the "Add a past game day" and "Edit points" forms you can record **12-0
rounds** (only when a round was actually won 12-0). For each one, pick the
winning team:

- 👑 **King Maker** — every player on the winning team gets a King Maker badge
  (tracked as a count, no points).
- 🃏 **Joker** — every player on the losing team gets a Joker (tracked as a
  count, no points).
- ❌🃏 **Lifted Joker** — tap any losing player who lifted their Joker away
  (tracked as a count, no points).

A week can have several 12-0 rounds (e.g. one 12-0 and one 0-12). The leaderboard
shows each player's total 👑 / 🃏 / ❌🃏 counts. Badges are for bragging rights
only — they do not affect points.

### History — who changed what

The **Data** tab has a **History** card listing every change, newest first,
grouped by day: a game day added, a week's points edited, a player added,
renamed or marked a guest. Each entry names what changed in plain language —
`Team score 12–6 → 14–4`, `Anand 12 → 14`, `Ravi lifted their Joker` — so you
can tell what a week looked like before someone touched it.

The log is built **on the server**, by diffing each save against what was
already stored. Nothing in the app can skip it, and it covers changes made on
anyone's phone, not just yours. The last 500 entries are kept.

Each person signs in with their own Google account, and the server takes the
name for each change from that sign-in (the roster name next to their email in
`ALLOWED_EMAILS`), so History shows who really made it.

## Deploy to Vercel (one time, ~5 minutes)

1. Push this repo to GitHub (already set up — just `git push`)
2. Go to https://vercel.com → **Add New → Project** → import `fifty-eight-league`
3. Framework preset: **Other**. No build settings needed. Click **Deploy**
4. Open the project → **Storage** tab → **Create Database → Blob** → set access to
   **Private** → create the store and **Connect** it to this project
   (this auto-adds the `BLOB_READ_WRITE_TOKEN` environment variable)
5. Set up Google sign-in (see below), then **Deployments → Redeploy** the
   latest deployment so the new env vars take effect
6. Done. Open your Vercel URL and sign in.

> The store must be **Private** — the API reads it server-side via the Blob
> SDK's `get()` and never exposes a public URL. A store's access mode is fixed at
> creation, so choose Private when you create it.

### Sign in with Google

1. **Google Cloud Console** (https://console.cloud.google.com) → create a project
   → **APIs & Services → OAuth consent screen**: User type **External**, fill in
   the app name and your email, and **Publish** it (in Testing mode only listed
   test users can sign in).
2. **APIs & Services → Credentials → Create credentials → OAuth client ID** →
   type **Web application**. Under **Authorised JavaScript origins** add
   `https://fifty-eight-league.vercel.app` and `http://localhost:3000`
   (no redirect URIs needed). Copy the **Client ID**.
3. In Vercel → Settings → Environment Variables add:
   - `GOOGLE_CLIENT_ID` — the client ID from step 2
   - `SESSION_SECRET` — a long random string
     (`node -e "console.log(require('crypto').randomBytes(32).toString('base64url'))"`)
   - `ALLOWED_EMAILS` — `anand@gmail.com=Anand, bobby@gmail.com=Bobby R, …`
4. Redeploy.

### Letting friends in

Friends open the app and **Sign in with Google**. If they're not on the list
yet, they enter their league name and tap **Request access**. The organiser
sees a "wants to join" banner on the home page (and a red dot on their header
chip), then approves or declines on the **Data → Members** card, picking which
roster name the person's changes show under. Approved people can sign in
straight away; tap × on someone to remove their access.

- The organiser is the first email in `ALLOWED_EMAILS`, or whoever is listed in
  the optional `ADMIN_EMAILS` (comma separated).
- `ALLOWED_EMAILS` is the fixed list (at minimum, the organiser). People
  approved in the app are stored in a private `access.json` blob
  (`data/access.json` locally).
- Without `GOOGLE_CLIENT_ID`, `SESSION_SECRET` and `ALLOWED_EMAILS` the APIs
  return a 500 "Not configured" error.

> Google blocks sign-in inside some in-app browsers (WhatsApp, Instagram…). If
> the button errors there, open the link in Safari or Chrome.

## Auto-deploy

Vercel's built-in Git integration deploys automatically on every push to `main`
once the repo is imported. No GitHub Actions workflow is needed. App secrets
(`GOOGLE_CLIENT_ID`, `SESSION_SECRET`, `ALLOWED_EMAILS`, `BLOB_READ_WRITE_TOKEN`) live in Vercel's Environment
Variables, never in the repo.

## Push to GitHub

```bash
git add -A
git commit -m "your message"
git push
```

## Run locally

```bash
cp .env.example .env    # then set GOOGLE_CLIENT_ID, SESSION_SECRET, ALLOWED_EMAILS
node server.js          # no npm install needed for local dev
```

Open http://localhost:3000 — locally, data is saved to `data/thuruppu-data.json`
(the local dev server uses file storage; Vercel Blob is only used in production).

## How storage works

| Where | Storage | Persists? |
|---|---|---|
| Vercel (production) | Private Vercel Blob via `/api/data` | Yes — shared across all devices |
| Local dev | `data/` folder on disk | Yes |
| Browser | localStorage fallback | Yes, per device; syncs up when the server is reachable |

### Blob layout (production)

For easier management, the data is split into separate blobs rather than one big
file:

- `roster.json` — the player names
- `season.json` — an index that references each week (`{ id, week, date, key, hash }`)
- `weeks/week-<id>.json` — one blob per game week
- `access.json` — access requests and people approved in the app
- `audit.json` — the change history (`{ at, actor, action, lines }`), read back
  with `GET /api/data?audit=1`

The `/api/data` function assembles these into the single `{ season, roster }`
object the app uses, and on save it splits them back out — rewriting only the
weeks whose contents changed (tracked by a hash in the index) and cleaning up
weeks that were removed. Data from the older single-blob format
(`thuruppu-data.json`) is migrated automatically on first save.

Export/Import JSON from the Data tab any time for an extra backup.

## Styling

All styles live in **`styles.css`** (no `<style>` blocks or inline colours in
`index.html`). It opens with the design tokens, and everything else reads them:

- **Colours** — every colour is a token in the light/dark theme blocks. Roles:
  jade (`--btn-*`, `--primary`, `--select-*`) for actions and selection, gold
  (`--gold`, `--medal-*`, `--kasavu-*`) for winners only, blue/red for Team 1 /
  Team 2, green/red for points gained/lost, ink (`--text`, `--muted`) for the rest.
  Don't use a raw hex/rgb value outside the token section.
- **Fonts** — `--font` (Plus Jakarta Sans) for text, `--display` (Bricolage
  Grotesque) for headings and scores, `--mono` for raw data; sizes come from the
  type scale `--fs-4xs` … `--fs-3xl`.
- **Controls** — buttons, pickers and inputs share `--r-control` /
  `--r-control-sm` / `--r-pill`, `--control-hover`, `--select-*` and `--focus-ring`.
  Button tiers: `.btn` (primary, solid jade), `.btn.subtle` (outline),
  `.btn.ghost` (text), `.btn.danger` (red outline).

## Scoring rules

| Scenario | Bidding team | Opposite team |
|---|---|---|
| Bid 28-40 made | +1 | -1 |
| Bid 28-40 lost | -2 | +2 |
| Bid >40 made | +2 | -2 |
| Bid >40 lost | -3 | +3 |
| Thani made | +3 | -3 |
| Thani lost | -4 | +4 |

Teams start each round at 6-6. When a team drops below 0, the other team wins the
round and scores reset to 6-6. Multiple rounds can happen in one game week.
The season leaderboard ranks players by their end-of-week tally totals, with round
wins as the tiebreaker.
