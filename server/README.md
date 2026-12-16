# The app's server

Optional, and not part of the app: nothing in `src/` imports it, and GitHub Pages never serves it. It is TypeScript
that Node runs directly and `cf` bundles for Cloudflare (`tsconfig.server.json` checks it). It does two unrelated things, each in a module of its own:

- `proxy.ts`: the catalog proxy (`/proxy/<catalog>/...`), which lets the app's pages ask catalogs whose APIs don't
  answer web pages (AudiobookDB, Audible, BookBrainz, ISFDB). It only reaches those APIs, and your AudiobookDB API
  key, when the app sends one, goes only to the AudiobookDB paths that need it (`keyed`) and is never stored.
- `sync.ts`: sync (`/sync`), one encrypted copy of the catalog that devices sync with, in a D1 database (`SYNC_DB`)
  or, with `npm run serve`, a SQLite file (`sqlite-d1.ts`). It runs the same SQL in both.

The rest:

- `worker.ts`: the Cloudflare Worker. `handle` answers only the app's origins (`ALLOWED_ORIGINS`), only with the key
  (the `SERVER_KEY` secret, `X-Server-Key`), and routes the request to the proxy or sync; it is what the tests run
  (`tests/server.test.ts`) and what `serve.mjs` runs.
- `serve.mjs`: `npm run serve`, the app's pages from `public/` and the server beside them on this computer, with the
  key in `.dev.vars` and the synced copy in `.local/sync.sqlite` (both git-ignored). Node 22.18 or later.
- `../cloudflare.config.ts` sets the Worker's name, `ALLOWED_ORIGINS`, and the D1 binding by database name.
  `../vite.config.ts` enables Cloudflare's Vite plugin, which packages the Worker and the generated pages from `public/`.

Run these commands from the repository root. See [docs/server.md](../docs/server.md) for the full setup.

```sh
npm install
npx cf auth login
npm run deploy:server
npx cf workers secrets update SERVER_KEY --worker audiobook-catalog-proxy --type secret_text
```
