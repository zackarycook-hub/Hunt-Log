# Hunt Log

Bird dog GPS hunt log. Import Dogtra Pathfinder 2 GPX exports, log points and flushes in the field (works with no signal), label likely points, and track each dog's coverage, range, casts, pace, wind work and finds over time.

Plain static files: no build step. Hosted at `hunt.legacyuplands.com`.

## Pieces

| File | What it is |
|---|---|
| `index.html`, `app.js` | The app |
| `core.js` | Track analysis (no dependencies) |
| `config.js` | Supabase URL and publishable key |
| `sw.js`, `manifest.webmanifest`, `icons/` | Installs to the home screen and opens offline |
| `schema.sql` | Database table and row-level security |
| `vendor/` | supabase-js 2.120.0 and mapbox-gl 3.37.0, served locally so the app shell works offline |

## Setup

1. **Supabase.** Create a project, then run `schema.sql` in the SQL editor. Under Authentication → URL Configuration, set Site URL to `https://hunt.legacyuplands.com` and add the same address to Redirect URLs.
2. **config.js.** Paste the project URL and the publishable key (Project Settings → API Keys).
3. **Mapbox.** Create a public token restricted to `https://hunt.legacyuplands.com` and store it in the `app_config` table under the key `mapbox_token` (see the end of `schema.sql`). It stays out of this public repository and only signed-in users can read it.
4. **Hosting.** Publish the folder with GitHub Pages (the `CNAME` file sets the domain) or Netlify.
5. **DNS.** In GoDaddy, add a CNAME record: name `hunt`, value `<github-username>.github.io` (or the Netlify site address).

## Data

Each signed-in person sees only their own rows. Everything is stored in one table, `docs`, keyed by `path`:

- `config/settings`, `config/dogs`
- `hunts/<id>`: hunt metadata
- `tracks/<huntId>_<name>_<chunk>`: delta-encoded track points
- `events/<id>`: logged and labeled events

## Updating

Edit, then push. Phones pick up the new version the next time the app opens online.
