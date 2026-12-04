# Development

## Layout

```
templates/            the pages' HTML as Liquid templates, which make pages (build.mjs) writes into public/
  layout.liquid, nav-link.liquid    what every page shares: the <head>, the title, and the app's shell (the sidebar
                        with the nav, the phone's tab bar), whose links build.mjs's NAV lists
  pages/              one template per page (library.liquid becomes public/library.html); a page that moved
                        (books, authors, narrators, publishers) is moved-page.liquid, sending its address on (moved.ts)
src/                  the app's TypeScript, which make pages compiles into public/ (series.ts becomes public/series.js)
  home.ts             Home (index.html): the book you are listening to, the next books of your series, the books
                        missing from them, what you finished last and this year's listens; it reads only what it
                        shows; an empty catalog's Start your catalog
  insights.ts         Insights (insights.html): your listens and hours by year, and the narrators, authors and genres
                        you listened to (modules/catalog-stats.ts sums them from the indexes and the dated books)
  library.ts          the Library (library.html): the series as cards (or rows) and the books as a cover grid (or
                        cards), searched, filtered and sorted
  listening.ts        the book you are listening to, as its page and Home show it: the bar, Save place, Finished
                        today, Stop listening, + Start listening, + Listened today; each start and finish waits for
                        its Undo, then goes to your shelves on the other catalogs (shelf-updates.ts, loaded then)
  shelf-updates.ts    puts a start or a finish on your shelves on each catalog that takes it
                        (ShelfSync.updateListening), with your key saved and not turned off on Import & sync
  series.ts           a series' page (series.html): its band (covers fanned, where you are with it, Edit) and its
                        books as a tracklist, with the numbers it lacks; #standalone the books in no series
  book.ts             a book's page, as a sleeve: its cover, facts, Listened today, listening now, liner notes
                        (credits, dates listened, other catalogs), its editions as a table, Merge, and Edit (the Edit page)
  combo-box.ts        the Edit page's search combo boxes: the author, series, narrator and publisher names the catalog has, as they are typed
  book-list.ts        what the pages of books share: book cards and tiles, the drawn covers (modules/cover.ts draws
                        them) with the fetched ones over them, the lists grouped by series, the series' pills
  edit.ts             the Edit page, the Workbench: a series and its books, an author's books, one book or a new one, edited in place,
                        with what the other catalogs have (edit-catalogs.ts, loaded when asked) and Fill in
  import.ts           Import & sync: the last backup, sync and your server on top; a card per catalog: export file
                        imports (Audible, Goodreads) and exports (Goodreads), catalogs' shelves (Hardcover,
                        AudiobookDB); backups (Export / Restore / Merge), your server, Set up another device
  compare-sheet.ts    the comparison's sheet (full screen on a phone) (Import & sync's, and Tidy up's Box sets): its steps, title, buttons
  sync.ts             Import & sync's Sync between devices: the passphrase, and syncing with the copy on your server
  tidy.ts             Tidy up: the summary of what to look at, then its sections:
  tidy-duplicates.ts    find and merge books entered twice (tidy.html#merge=<id>,<id> from a book's Merge)
  tidy-checks.ts        Check, Box sets and the exclusions list
  tidy-gaps.ts          how complete the catalog is: what has each value, as bars, and ids per external catalog
                        (modules/catalog-stats.ts counts)
  places.ts, place.ts Places (places.html) as nested cards, and a place's page (place.html) with its breadcrumb, the
                        places within it and the books set there (place-tree.ts draws the cards)
  people.ts           People (people.html): the authors, narrators and publishers, a tab each, with their monograms
  credit.ts           one author's, narrator's or publisher's page: their monogram, bio, links, ids, the other kinds
                        they are, their books by series as covers, and the form behind Edit
                        (author.ts, narrator.ts and publisher.ts start credit.ts with their kind; credit-kinds.ts holds
                        what differs between the kinds)
  store.ts            shared by the pages: loads from IndexedDB what the page shows, and saves every edit there
  dom.ts              what every page draws with: elements, the page's own spelling, the status line; and the shell:
                        the theme switch, the phone's More sheet, Search's keys
  search.ts           Search, on every page (loaded when it is first opened): books, series, people, places and
                        actions, found through the catalog's indexes
  id-fields.ts        the forms' fields for external ids and links, and a catalog's icon (its mark, or its favicon)
  connections.ts      your keys for the catalogs and their clients, and your server
  sw.ts               the service worker, which makes the app installable (on a phone) and usable offline
  styles/             the stylesheet as partials in cascade layers, which make pages joins into public/styles.css (see Styles)
  modules/            the pipeline as classes, one per module: Catalog, Book, Edition, Series, Contributor, the external
                        catalogs (see below), merge, validation (no browser APIs, so the tests run them in Node)
  vendor/qrcode.d.mts the types of the QR code library make pages copies into public/vendor/
public/               the app, and all that a static server serves (make serve, GitHub Pages): the pages, scripts, styles.css
                        and fonts/ make pages writes (not committed), manifest.webmanifest and icons/ (icons/ui/: the
                        UI's icons)
fonts/                the app's fonts (Archivo and Inter, woff2) with their licenses, which make pages copies into public/fonts/
package.json          "type": "module" (every .js and .mjs file is an ES module), the tests' #app/ imports, Liquid
                        (the pages), TypeScript with Node's types (@types/node, for the tests), ESLint with
                        typescript-eslint, Prettier and TypeDoc
tsconfig.json, tsconfig.sw.json, tsconfig.server.json, tsconfig.tests.json    how TypeScript compiles the pages'
                        modules, the service worker on its own, and checks the server and the tests
api-docs/             TypeDoc's settings (typedoc.json); make docs writes the API documentation into api-docs/out/
server/               the optional server, never served from public/: worker.ts lets a request in and routes it to the
                        catalog proxy (proxy.ts, /proxy/...) or sync (sync.ts, /sync); a Cloudflare Worker (wrangler.toml,
                        deploy.mjs), or make serve on this computer (serve.mjs, with sync in SQLite: sqlite-d1.ts)
sample/               fictional demo data, used by the tests: the only data committed to git
tests/                node:test suites (*.test.ts), including the browser smoke test
```

## Pages

The pages' HTML is written from Liquid templates (`liquidjs`, a development dependency with one dependency of its
own), so the `<head>` and the app's shell are written once. `make pages` (`node build.mjs`) first compiles `src/`
into `public/` (see [Types](#types)), then renders each `templates/pages/<name>.liquid` into `public/<name>.html`;
`make test` and `make serve` run it first, and so do both workflows. It also joins the stylesheet's partials into
`public/styles.css` and copies the fonts into `public/fonts/` (see [Styles](#styles)). The written pages, scripts and
stylesheet are in `.gitignore`: edit the template, the TypeScript or the partial, never what is in `public/`. Last it writes
`public/sw-app.js` (git-ignored too): every file in `public/` (but `sw.js`, the source maps and the API docs), which the service worker
caches, and a hash of them, which it names its cache by. A file added to `public/` or taken out needs nothing more. It
serves the app from that cache, so a deploy is picked up because this file changes; the hash is put in `sw.js` too
(`importScripts('sw-app.js?v=<hash>')`), as a browser that compares only the worker's own script (Firefox) would
otherwise miss it. A new version takes over on a page's navigation when no other page of the app is open (the old
one answers it with an empty page that reloads, `Refresh: 0`), and otherwise waits for the others to close. On `localhost` it goes to the
network first, so an edit shows on reload.

A page's template starts by naming the layout and what it fills in, then holds the page's own HTML:

```liquid
{% layout 'layout' title: 'Library' nav: 'library.html' script: 'library.js' %}
	<p class="sub" id="subtitle">Loading&hellip;</p>
	...
```

`title` goes before "· Audiobook Catalog" in the tab (left out on Home and a series' page), `nav` is the nav link
marked current (a series', a book's and the Edit page mark the Library, a person's People), and `script` is the page's module. The page's own heading is in its
template (`<h1 class="pageTitle">Library</h1>`, then the `.sub` line), or drawn by its script where it is a name (a
series', a book's, a person's, a place's).

The layout is the app's shell: a sidebar (`<aside class="side">`: the app's mark and name, **Search**, the nav and a
foot with the last backup's age and the theme switch) beside the page's own content in `<main id="main">`, after a
_Skip to content_ link for the keyboard (`dom.js` moves the focus there without changing the address, whose hash
says what a page shows). Between 721 and 1080px wide the sidebar is an icon rail (each link's label its `title`);
at 720px and less it is hidden, and a tab bar at the bottom (`nav.tabBar`: Home, Library, Search, People, More)
takes its place, whose More opens the sidebar as a sheet with the pages the tab bar has no tab for. The nav is one
list, `NAV` in `build.mjs` (groups of links, each with its icon; `TABS` the tab bar's), which `navData()` hands the
layout: a page added to the nav is a line there, and a template in `pages/`. `dom.js` keeps the theme switch
(System, Light or Dark, localStorage `audiobook-catalog-theme`, which a small script in the `<head>` puts on `<html
data-theme>` before the page is first drawn), the More sheet (`showSheet`), the current link (`markNav`, which the
Edit page calls) and Search's keys (`/` outside a field, Ctrl K or ⌘K), which load `search.js` with `import()`.
`store.js` fills in Tidy up's badge (the possible duplicates) and the backup's age. Pages cross-fade into each other (CSS view
transitions), unless less motion is asked for.
The build is strict, so a misspelled variable fails it. Nothing is rendered in the browser: Liquid never reaches
`public/`.

## Styles

The stylesheet is written in partials, `src/styles/*.css`, which `make pages` joins in name order into
`public/styles.css` (`stylesheet()` in `build.mjs`, each after a comment naming it), clearing the one it wrote before.
The first, `00-layers.css`, names the cascade layers in their order, and every rule of every partial is inside one of
them (a smoke test checks both):

```css
@layer tokens, base, layout, components, pages, utilities;
```

A rule in a later layer wins over one in an earlier layer whatever its selector, so a page's own rules (`pages`) change
a component's without longer selectors, and the utilities (`[hidden]`, reduced motion) win over all.

| Partial                            | Layer      | What it holds                                                                          |
| ---------------------------------- | ---------- | -------------------------------------------------------------------------------------- |
| `10-tokens.css`                    | tokens     | the colors, type, radii and shadows as custom properties                               |
| `20-fonts.css`                     | tokens     | `@font-face` for Archivo and Inter                                                     |
| `30-base.css`                      | base       | elements: the page's ground and type, links, headings, form controls, `<button>`       |
| `35-layout.css`                    | layout     | the shell: sidebar, icon rail, tab bar and More sheet; the column, the page's heading  |
| `40-components.css`                | components | buttons, pills, chips, panels, notes, the search box and filters, fields, drawn covers |
| `42-lists.css`                     | components | the cards of series, people and places, series headings, books' cards, the place tree  |
| `45-icons.css`                     | components | `.icon` and `.i-<name>`                                                                |
| `47-search.css`                    | components | Search's dialog                                                                        |
| `48-compare-sheet.css`             | components | the full-screen comparison, and the ticks and groups of a comparison                   |
| `50-book.css` ... `58-library.css` | pages      | a page's own: the book, a series, Edit, Import & sync, Tidy up, people, Home, Library  |
| `90-utilities.css`                 | utilities  | `[hidden]`, `.visuallyHidden`, less motion                                             |

Colors come only from the tokens, each written `light-dark(<light>, <dark>)`, so the dark theme is the same rules: it
follows the system's setting (`color-scheme: light dark`), and `<html data-theme="light">` or `"dark"` picks one. The
accent (vermilion) is for the main action and the book you are listening to; everything else is ink on quiet grounds.
Archivo, narrowed, sets titles; Inter everything read, nothing below 12px. The classes the pages have drawn with keep
their names and take this look; the design's own (`.btn`, `.pill`, `.chip`, `.seg`, `.icon`) share their rules.

The fonts are served with the app: `fonts/` holds the woff2 files (latin and latin-ext, each a variable font) with
their OFL licenses and a README naming where they come from, and `make pages` copies the woff2 files into
`public/fonts/`. The icons are SVG files in `public/icons/ui/` (24×24, a 1.8 stroke with round ends), drawn as a mask
over the text's color: `<span class="icon i-search" aria-hidden="true"></span>` takes the size and color of the text
it sits in. Both are app files the service worker caches; the smoke test counts a file the stylesheet names with
`url()` as used, so one no rule names any more fails it.

## External catalogs

The pages and the Edit page's lookup know the external catalogs only through four base classes in `modules/`, and
the lists of them in `CatalogConnectors` (`catalog-connectors.ts`), so a catalog is added by writing a class for each
thing it does and listing it there:

| Base class                           | What it is                                            | Today                                                                                          | A subclass writes                                |
| ------------------------------------ | ----------------------------------------------------- | ---------------------------------------------------------------------------------------------- | ------------------------------------------------ |
| `FileImporter`                       | an export file to import (a CSV)                      | `AudibleImporter`, `GoodreadsImporter`                                                         | `CATALOG`, `LABEL`, `readRow`                    |
| `FileExporter`                       | a file for another catalog's import                   | `GoodreadsExporter`                                                                            | `CATALOG`, `LABEL`, `FILE_NAME`, `write`         |
| `ShelfSync` (with a `CatalogClient`) | your shelves there: Compare, then send what is ticked | `HardcoverSync`, `AudiobookdbSync`, `AudibleSync`                                              | `CLIENT`, `compare`, `summary`, `send`, `addIds` |
| `BookSource`                         | a catalog the Edit page's _Fill in_ asks              | `AudibleSource`, `AudiobookdbSource`, `HardcoverSource`, `OpenLibrarySource`, `WikidataSource` | `CATALOG`, `LABEL`, `NEEDS`, `answers`, `lookup` |

A `BookSource` whose catalog can be searched by title says `SEARCHES = true` and writes `titled(title, authors)`:
the books its search finds, as `Hit`s (what to look up, a book's or an edition's id, with the title and authors
there). `search` keeps those of that title by one of the authors typed, and `CatalogLookup` asks each such source
in turn, until one has exactly one.

A `BookSource` may also know series, authors, narrators and publishers: it lists the kinds in `ENTRIES` and writes
`entry(kind, id)` (the one with that id there) and `findEntries({kind, name, books})` (the one the entry's books
there name, `by: 'books'`, else those of that name, `by: 'name'`), each answer made with `answerOf`. `EntryLookup`
(`entry-lookup.ts`) asks the sources of `CatalogConnectors.SOURCES` that list the kind, by the id the entry has
there, else by its books and name, and then by the ids the sure answers gave for one another; `offers` lists what
the answers have that the entry lacks, and `apply` puts the picked ones in a copy. It changes nothing itself: the
forms' _Fill in from other catalogs_ (`entry-fill.ts`, loaded with `import()`) shows the offers with ticks and puts
only the ticked ones in the form, which its own Save keeps. Neither names a catalog.

A `CatalogClient` subclass asks the catalog's API and says what your key for it is: `KEY_NAME` (Hardcover calls its
key a token), `KEY_STORAGE` (where this browser keeps it), `KEY_HELP`, whether nothing works without it (`KEY_NEEDED`),
and whether it is asked through the catalog proxy (`VIA_PROXY`); `connections.ts` reads and saves every key the same way
(`savedKey`, `saveKey`, `catalogClient`). Besides the class:

- its ids and addresses go in `ExternalCatalog` (`external-catalog.ts`), with what its ids can do (below), and a
  proxied API's route in `server/proxy.ts`;
- its card on Import & sync is written by `make pages` from the classes themselves (`CatalogConnectors.panels()`,
  which `build.mjs` hands `templates/pages/import.liquid`): an importer's `SITES`, `VIA`, `PANEL_TITLE` and
  `PANEL_NOTE`, an exporter's `FORMAT`, `PANEL_TITLE` and `PANEL_NOTE`, a shelf sync's `PANEL_NOTE`, its client's
  `KEY_NAME` and `KEY_WORD` (the notes go behind the card's _How this works_; its one line, `summary`, is worked out
  from what it has). The card's ids start with the class's `CATALOG` (`<catalog>ImportBtn`, `<catalog>ExportBtn`,
  `<catalog>CompareBtn`, `<catalog>Key`, `<catalog>State`), which is how `import.ts` finds them; its mark is
  `catalogIcon` of its `CATALOG`. No template names a catalog.
- a catalog without shelves of yours can still compare a series: `AudibleSync` plans nothing (`plan` is null), its
  client has no `KEY_STORAGE` (so `CatalogConnectors.CLIENTS` leaves it out), `PARTS` says it compares only
  series, and `EVERY_BOOK` is false, so its card on Import & sync has no Compare shelves.
- a shelf sync listed in `SYNCS` is also asked by the Edit series page for each kind in its `PARTS`
  (`edit-catalogs.ts`, `BookReview`), with nothing more to write.

`tests/catalog.test.ts` has a made-up catalog, Shelfmark, written against the base classes alone (and Ledger,
a source of series).

### What a catalog's ids can do

Nothing outside `external-catalog.ts`, `catalog-connectors.ts` and a catalog's own classes (`*-client.ts`,
`*-source.ts`, `*-importer.ts`, `*-exporter.ts`, `*-sync.ts`) names a catalog: the rest of the app asks
`ExternalCatalog` what a catalog's ids can do, and the answer is data in its definition. So a catalog is added or
removed by editing `external-catalog.ts`, and, when the app reads or writes it, its classes and their line in
`catalog-connectors.ts` (a list of its own, as every page loads `external-catalog.ts` and only two load the classes).

| In the definition                                         | What it says                                                                          | Asked with                                                | Used by                                  |
| --------------------------------------------------------- | ------------------------------------------------------------------------------------- | --------------------------------------------------------- | ---------------------------------------- |
| a family's `sites` (`FAMILIES`)                           | its ids are one edition's on several sites (ASINs), shown as one part, a field a site | `siteFamily(key)`, `SITE_FAMILIES`, `Edition.siteIds()`   | `Edition`, `Validator`, `CatalogStats`   |
| a family's `idName`                                       | what one of its ids is called ("ASIN", "Goodreads id")                                | `idName(family)`                                          | the merge report, Check, lookups         |
| a family's `exclusion`                                    | its edition ids keep books out of imports, and how the list writes them               | `EXCLUDING`, `exclusionEntry(family, id)`                 | `Exclusions`, `Book.exclusionEntries`    |
| a family's `mark`                                         | what a "Keep separate" mark writes before its ids                                     | `markPrefix(family)`                                      | `Duplicates`                             |
| a catalog's `matchesBooks`                                | a book's own id there finds the book in an import                                     | `BOOK_MATCHING`                                           | `Merger`                                 |
| a catalog's `lookups`                                     | the kinds whose id its client can be asked for (`CatalogClient.lookupId`)             | `looksUp(key, kind)`, `CatalogConnectors.client(catalog)` | `connections.ts`, the forms' id fields   |
| a catalog's `cover`                                       | where its covers are: by an edition's id, by ISBN, or by a key the edition keeps      | `coverOf(key)`                                            | `Cover`                                  |
| a catalog's `alias`                                       | another word an edition's text names it by ("gr")                                     | `byLabel(label)`                                          | `Edition.parse`                          |
| a group's `mark`, `color`, `favicon`                      | its icon                                                                              | `groupOf(key)`                                            | the Edit page's `catalogIcon`            |
| `oldField` (a catalog's, a family's), a group's `oldLink` | where records from before ids were kept by catalog had its ids                        | `oldIds(record)`, `OLD_LINKS`                             | `CatalogRecords`, `Contributor.fixLinks` |

`BackupV1` (backups from before version 2) still names the catalogs of its time: it is the old format, kept apart
so it can be dropped whole. The server's proxy routes (`server/proxy.ts`) are its own list, as it is deployed apart.

## Tests

- `make test` runs `node --experimental-vm-modules --enable-source-maps --test tests/*.test.ts` on what `make pages`
  compiled into `public/` (so run that first when you run one suite by hand): the classes (`catalog.test.ts`), the server (`server.test.ts`: the catalog proxy, sync and `make serve`), the service worker (`service-worker.test.ts`),
  and the browser smoke test (`app.smoke.*.test.ts`, split by topic so they run side by side, sharing `smoke.ts`), which executes each page's real modules against a small fake DOM built from
  its HTML, with a fake `localStorage` holding the demo data, which the page moves into a fake IndexedDB
  (`tests/fake-indexeddb.ts`) as a browser would (running ES modules in `node:vm` is what needs the flag;
  Node prints an ExperimentalWarning for it, and for `node:sqlite`, which the server's tests use). With the source
  maps, a failure's stack trace names the line in `src/`. They need Node 22.18 or later, which runs the tests' and
  the server's TypeScript as it is.
- The tests are TypeScript, run as they are (like the server, below) and checked by `make typecheck`
  (`tsconfig.tests.json`, with Node's types from `@types/node`). They import the app as `#app/modules/book.js`
  (package.json's `imports`): Node loads what `make pages` compiled into `public/`, and the checker reads the types
  of `src/modules/book.ts`, so the tests run what the browser runs and are checked against the code as written.
  They import each other by their `.ts` names (`./smoke.ts`). `any` is fine for a record or a catalog's answer
  as stored, and `!` where a test reads what it expects to be there (an element on the page, a book it saved): if it
  isn't, the test fails.
- `.github/workflows/ci.yml` runs the same on GitHub Actions. The smoke test also fails when `public/`
  holds a file no page uses (a page, a module one imports, or what their `<head>`, their stylesheet's `url()`s or the manifest names), as the
  service worker caches all of it, so nothing ends up served by accident.
- `.github/workflows/pages.yml` publishes `public/` to GitHub Pages on pushes to `main`, and `.github/workflows/server.yml`
  deploys the server with `public/` as its static assets (`make deploy-server`), once the repository has its Cloudflare secrets.

## Types

The app is written in TypeScript, in `src/`, and `make pages` compiles it with `tsc` into `public/`, where the
browser loads it: each `src/<name>.ts` becomes `public/<name>.js` (and `src/modules/` becomes `public/modules/`),
with a source map beside it, `<name>.js.map`, which holds the TypeScript itself. Nothing is bundled or minified, and
a type error stops the build. The compiled files are in `.gitignore`, and `make pages` clears them out before it
compiles, so a module taken out of `src/` isn't still served.

```sh
npm install       # once: installs TypeScript, ESLint and typescript-eslint into node_modules/
make pages        # compile src/ into public/ (tsconfig.json, and tsconfig.sw.json for the service worker), then the pages
make typecheck    # check src/, server/ and tests/ without writing anything (tsconfig.server.json, tsconfig.tests.json)
```

- **Debugging.** DevTools (Chrome, Edge, Firefox, and a phone through `chrome://inspect`) reads the source maps, so
  Sources shows the files of `src/` under their own names, breakpoints go on their lines, and an error in the
  console names its line in `src/`. The compiled `.js` shifts lines (a line that held only a type is gone), so a
  line number from the compiled file alone, without its map, doesn't match `src/`. The service worker doesn't cache
  the maps: DevTools fetches them only while it is open.
- **The server** (`server/*.ts`) isn't compiled: Wrangler and Node (22.18 on) run TypeScript as it is, by stripping
  its types. So its files import each other by their `.ts` names (`allowImportingTsExtensions`) and use only
  TypeScript stripping can remove (`erasableSyntaxOnly`: no `enum`, `namespace` or parameter properties).
- **Imports.** The app's modules import each other by the names they are served under (`import {Book} from
'./book.js'`), which TypeScript finds as `book.ts`. A type alone comes in with `import type`
  (`verbatimModuleSyntax`), which the compiled file leaves out, so the browser loads nothing more for it.
- A class declares its fields with their types above its constructor; a type that isn't a class (a report of an
  import, a merge or a Hardcover run: `MergeReport`, `Picks`, ...) is an exported `interface` or `type` in the
  module that makes it.
- The checker only knows what the code says. A catalog read from the old localStorage, a backup or a CSV is
  `Unchecked` (any) until the code has checked it: `Backup.read()` (with `BackupV1`, for a backup
  from before version 2 and the old localStorage catalog) brings it to the current format, and `Validator.validate()` is what makes sure it describes `Book`s before `Book.fromJSON()` makes them.
- `byId(id)` and `fieldById(id)` in `dom.ts` get the page's elements; they throw when the page lacks
  one, so a typo in an id fails at once with its name.
- CI runs `make typecheck` as part of `make check` (below), and `make pages` checks the app again as it compiles it.

## API documentation

`make docs` writes the code's API documentation with [TypeDoc](https://typedoc.org/), from the code's doc comments
and its types: every page's module (`store.ts`, `book-list.ts`, `series.ts`, ...) and every class
in `modules/`, with what each exports. Open `api-docs/out/index.html` in a browser; the folder is in `.gitignore`.

```sh
npm install   # once: also installs TypeDoc
make docs     # write api-docs/out/ (make docs API_DOCS=<folder> for another one; .\make.ps1 docs -Out <folder>)
```

`make clean` (`.\make.ps1 clean`) deletes what `make pages` and `make docs` wrote: the pages, the compiled scripts and
their source maps, `public/sw-app.js`, `public/vendor/`, `api-docs/out/` and `public/api/`. The files committed in
`public/` stay. A folder you gave `make docs` with `API_DOCS=` is yours to delete.

- The settings are `api-docs/typedoc.json`: the entry points are `src/*.ts` (but `sw.ts`) and `src/modules/*.ts`,
  read with `tsconfig.json`. A comment shows up there as it is written, so the doc comments on exported functions and
  classes are what the documentation says about them.
- TypeDoc, like typescript-eslint, needs TypeScript's JavaScript API, which TypeScript 7 doesn't have yet, so the
  repository stays on TypeScript 6 until both support 7.
- `.github/workflows/pages.yml` writes the documentation into `public/api/` before publishing, so it is served at
  `<site>/api/` beside the app (on GitHub Pages, `https://<user>.github.io/audiobook-catalog/api/`). It is written
  only there: locally it stays in `api-docs/out/`, outside `public/`, so `make serve` and the tests never see it.
  CI runs `make docs` on every pull request too, so a change that breaks it fails there first.

## Lint

`make lint` runs ESLint with its recommended rules, and typescript-eslint's for the TypeScript (`eslint.config.js`),
over `src/`, `server/` and `tests/` (not `public/`, which is compiled). It looks
for likely mistakes, such as unused variables, needless escapes and invisible characters typed into the
source; it doesn't format, which is Prettier's job (below). The rules are ESLint's own, so:

- a catch that doesn't use the error leaves it out, `catch{ return null; }`, and one that does nothing says
  why, `catch{ /* the address just stays as it was */ }`;
- a parameter only named to document what an override gets starts with `_` (`FileImporter.readRow(_row, _result)`);
- `any` is allowed (`no-explicit-any` is off) where the code means "whatever this holds", a stored record or a
  catalog's answer, as the JSDoc types had it before the code was TypeScript;
- where a rule is wrong for one line, say why beside it:
  `// eslint-disable-next-line no-control-regex -- the separator controls are what it matches`.

## Format

Prettier lays out the code, JSON, Markdown and YAML (`.prettierrc.json`): tabs, single quotes and 120 columns,
except Markdown and YAML, which take two spaces. `sample/` (kept in the old data files' compact shape) and
`package-lock.json` (npm writes it) are left alone (`.prettierignore`), and so is everything `.gitignore` lists.
`npm install` points git at `.githooks/`, whose `pre-commit` hook formats the files you commit and stages the
result (of a file only partly staged, just the staged version is formatted and linted, and the working copy is
formatted apart, so what stays unstaged is only your unstaged edits), then lints the code you commit with ESLint and type
checks the project with TypeScript, stopping the commit on an error (a warning is shown but lets it through; `git commit --no-verify` skips the hook).
`make format` formats everything, and `make format-check` fails on a file that isn't formatted.

`make check` runs test, typecheck, lint and format-check, and stops at the first that fails; CI runs it on
every pull request, so running it first catches what CI would.

## Spelling

The code, its comments and these docs use American spelling. The pages are written that way too, and
are shown in British spelling to a browser whose first English language is a British one
(`Text.prefersBritish` in `modules/text.ts`, from `navigator.languages`; `en-GB`, `en-AU`, `en-IE`, `en-CA`, ...).
`dom.ts` respells the page's own HTML as it loads, and every text the code puts on the page goes through
`spell()`; book titles, names and other data never do. A sentence that holds such a value is one template,
with a marker where the value goes, and the values beside it:

```ts
spell('Removed {title}; imports will skip it.', {title: book.title});
spellParts('No books yet. {add} or restore a backup.', {add: buildElement('a', {href}, spell('Add one'))});
plural(count, 'book'); // "3 books", spelled
```

The template is respelled and the values are put in as they are, so a title with "Catalog" in it stays as
it is. Never build a sentence from pieces around a value (`'Removed ' + title + '.'`): a sentence that
changes with a count or a choice is a template for each case, so the whole sentence can one day be put in
another language. A value that is the app's own text (a count with its word) is spelled on its own first.

The classes in `modules/` don't touch the page, so they hand it their messages unspelled, as a `Phrase`: the
template and its values together, which `spell()` fills in like any other template (and a Phrase among the
values is spelled too). An error a page shows is a `PhraseError`, whose `phrase` `Text.errorPhrase()` gives;
any other error's message is put in as a value, as it is.

```ts
// in a module
warnings.push(Text.phrase('{title}: no author on Hardcover, skipped', {title}));
throw new PhraseError("{catalog} can't be searched by title", {catalog: this.label});
// on the page
messageList(compare.warnings.map(w => spell(w)));
showIoStatus(spell("Couldn't compare: {error}", {error: Text.errorPhrase(e)}), true);
```

`spelled()` knows only the words in `BRITISH_WORDS`
(now just catalog/catalogue), so a page that starts using another such word adds it there. Stored keys and
file names (`audiobook-catalog-device`, the backup's file name) are names, not text, and never change.
