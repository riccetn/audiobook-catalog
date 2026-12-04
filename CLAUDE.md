# CLAUDE.md

Guidance for Claude Code working in this repository. The README and `docs/` are the user-facing manual;
read them for workflows and the data format. This file covers what you need to change the code safely.

## What this is

A personal audiobook catalog: static pages (`index.html` (Home), `library.html`, `series.html`, `book.html`, `edit.html`, `tidy.html` (Tidy up), `import.html` (Import & sync), `people.html`,
`author.html`, `narrator.html`, `publisher.html`, `places.html`, `place.html`, `insights.html`, sharing `styles.css`; and `books.html`, `authors.html`, `narrators.html`, `publishers.html`, `duplicates.html` and `stats.html`, pages that moved, which send their address on) that run entirely in the browser and keep the catalog in IndexedDB. There is
no server code in the app and no command line: any static server (`make serve`, GitHub Pages) serves the pages, and
Node is only used to write the pages, run the tests and run `make serve`.

Everything that is served lives in `public/` (pages, modules, `styles.css`, the PWA files, `icons/` (with `icons/ui/`, the UI's icons), `fonts/` and `vendor/`, the fonts and the QR code library `make pages` copies; the published site adds the API docs at `api/`),
and nothing else goes there: `src/`, `docs/`, `templates/`, `tests/`, `api-docs/`, `server/` and the root's `fonts/` stay outside it, so they are never served.
The one piece that runs elsewhere is the optional server (`server/`, below: the catalog proxy and sync), a Cloudflare Worker the user deploys
themselves, or `make serve` on their computer; the app never needs it.
The app is TypeScript in `src/`, compiled into `public/`; the module names below are the names they are served and
imported under (`store.js` is `src/store.ts`, `modules/book.js` is `src/modules/book.ts`).

`make pages` (`build.mjs`) builds `public/`: it compiles `src/` with `tsc` (`tsconfig.json`, and `tsconfig.sw.json` for `sw.ts`
with the worker's globals) into `public/*.js` and `public/modules/*.js`, each with a source map (`.js.map`, the TypeScript inside
it, so DevTools shows `src/`; not in `sw-app.js`, so not cached when the app installs, though `sw.js` keeps a copy of any file of its origin it fetches, a map DevTools asked for too), after clearing out what it built before (`builtBefore`: the scripts, `styles.css` and `fonts/`; not `vendor/` or the API docs' own in `api/`); a type error stops it.
Then it renders `templates/pages/<name>.liquid` with
[Liquid](https://liquidjs.com/) into `public/<name>.html`, each filling in `templates/layout.liquid` (the `<head>` with its theme script, the title, and the app's shell: the
sidebar with the nav, whose links are `nav-link.liquid` includes, and the phone's tab bar; the nav is one list, `NAV` in `build.mjs`, below), joins the stylesheet's partials `src/styles/*.css` in name order into `public/styles.css` (`stylesheet()`, below),
and copies the fonts (`fonts/*.woff2`, with their licenses and a README naming their source and version) into `public/fonts/`.
The written pages, scripts and stylesheet are in `.gitignore`: **edit the templates, `src/` and `src/styles/`, never `public/*.html`, `public/*.js` or `public/styles.css`**.
An author's, narrator's and publisher's pages are one include, `templates/credit-page.liquid`, given the kind. A page's template starts with `{% layout 'layout' title: 'Library' nav: 'library.html' script: 'library.js' %}` (`title` left out
on Home and a series' page; `nav` is the link marked current, `aria-current` only on that page itself: a series', a book's and the Edit page mark the Library, a person's People); the page's own heading is in its
content (`<h1 class="pageTitle">`, then `.sub`), or `#pageTitle` (`.author-name` on a person's or place's page) that its script fills in with the name it shows, and a book's page draws the title as its `h1`. The build is strict (an
unknown variable or filter fails it).
The shell (`layout.liquid`, `35-layout.css`): a sidebar `aside.side#side` (the brand, a Search button `.find.openSearch`, `nav.pages` with the groups of `NAV`
(`build.mjs`: `{label, links: [{href, label, icon, badge?}]}`, what you browse, then _Manage_; `TABS` the phone's tab bar, `navData()` hands both to the
layout as `nav_groups`/`tab_bar`; a link in the tab bar is `li.inTabs`), Tidy up's badge `#dupCount` (the possible duplicates), and `.sideFoot`: `#backupAge` with `#backupAgeText`, and the theme switch
`.themeSwitch` with a button per `data-pick` `system`/`light`/`dark`, `aria-pressed`) beside `<main id="main">`; an icon rail from 721 to 1080px (the labels said,
not shown, each link's `title` its tooltip); at 720px and less `nav.tabBar` (fixed, safe-area padded; `--tabbar` is what it covers, which the Edit page's
change pill and Import's sticky buttons stay above) whose `#moreBtn` opens the sidebar as a sheet (`.side.open`, `#sheetShade`, `main` `inert`). Cross-page view
transitions (`@view-transition`, only under `prefers-reduced-motion: no-preference`; the sidebar and tab bar named so they stay still). `make test` and `make serve` build first, and so do both workflows.

- TypeScript (strict), compiled by `tsc` alone: no framework, no bundler, no minifying, **no npm packages in the app or the tests** but one: the QR code
  library `qrcode-generator` (a dependency, which the user allowed for _Set up another device_), which `build.mjs` copies from `node_modules/`
  into `public/vendor/qrcode.mjs` (git-ignored, not linted; its types are `src/vendor/qrcode.d.mts`, from the package's) and `import.js` loads with `import()` when a code is shown.
  `package.json` says `"type": "module"` and its devDependencies are tools only, never served or imported by the app or tests:
  Liquid (`liquidjs`, `make pages`), TypeScript with Node's types (`@types/node`, for the tests) (`make pages`, `make typecheck`), ESLint with `@eslint/js`, `globals` and `typescript-eslint` (`make lint`), Prettier (`make format`)
  and TypeDoc (`make docs`); don't add others, use Node built-ins in tests. TypeScript is 6, not 7: typescript-eslint and TypeDoc need its JS API, which 7 lacks.
- `tsconfig.json`: `strict`, `verbatimModuleSyntax` (a type alone comes in with `import type`, which the compiled file leaves out), `rootDir` `src`, `outDir` `public`,
  `sourceMap` with `inlineSources`. Modules import each other by their served names (`'./book.js'`), which TypeScript finds as `.ts`.
- The tests are TypeScript (`tests/*.ts`), run as they are, as the server's are (Node strips the types: `erasableSyntaxOnly`), and checked by `make typecheck`
  (`tsconfig.tests.json`, strict, with `@types/node`); they import each other by their `.ts` names (`./smoke.ts`). They import the app as `#app/modules/book.js`
  (package.json's `imports`): Node loads what `make pages` compiled into `public/`, and the checker reads the types from `src/modules/book.ts`. `any` is fine for a
  record or a catalog's answer as stored (and a fake's state), `!` where a test reads what it expects to be there (an element, a book it saved).
  `build.mjs` stays JavaScript (`.mjs`).
- ES modules everywhere (`import`/`export`, never `require`/`module.exports`). Each page loads only
  its own script with `<script type="module">`; that imports `store.js` (with `dom.js`, `id-fields.js` and `connections.js`, what it shares that isn't the catalog) and the classes in `modules/`.
- A page loads only the modules it needs. `store.js` and `Catalog` (which every page loads) import no connector, `Backup`, `Merger`
  or `Validator`; what only Import & sync uses stays there (the smoke test's `IMPORT_PAGE_ONLY` checks it), but for what
  Tidy up loads too (`Merger` and `Comparison`, for Box sets: `TIDY_TOO`; and `Validator`, for Check and merging), and what a page
  needs only for one action is loaded with `import()` when used (the Edit page's _Fill in_ and other catalogs, the Hardcover lookups, the old
  localStorage catalog's move). `modules/` imports stay static.
- Node 22.18+ for the tests and `make serve` (`node:sqlite`, and the tests' and the server's TypeScript run as it is; CI uses 24).

## Commands

```sh
make pages      # node build.mjs: compile src/ into public/ with tsc, write public/*.html from templates/ and public/styles.css from src/styles/, copy fonts/ (needs `npm install` once)
make test       # make pages, then node --experimental-vm-modules --enable-source-maps --test tests/*.test.ts  (all suites, incl. the browser smoke test)
make typecheck  # tsc --noEmit -p tsconfig.json and -p tsconfig.sw.json, and tsc -p tsconfig.server.json and -p tsconfig.tests.json; needs `npm install` once
make lint       # eslint . with the recommended rules and typescript-eslint's (eslint.config.js; public/ is ignored); needs `npm install` once
make format     # prettier --write . (.prettierrc.json, .prettierignore); needs `npm install` once
make format-check  # prettier --check ., what make check runs
make check      # test, typecheck, lint and format-check, what CI runs; run it before a PR
make docs       # TypeDoc: the API documentation from the doc comments, into api-docs/out/ (git-ignored; API_DOCS=<folder> for another)
make clean      # delete what make pages and make docs wrote (the git-ignored pages, scripts, styles.css, public/vendor/, public/fonts/, public/api/ and api-docs/out/)
make deploy-server  # node server/deploy.mjs: deploy the server (proxy and sync) with its sync D1 database, found by name the first time; the id only in the git-ignored server/wrangler.deploy.toml, which later deploys read it from
make serve      # make pages, then node server/serve.mjs: public/ and the server on http://127.0.0.1:8000/ (PORT=, HOST=; key in server/.dev.vars, sync in server/.local/sync.sqlite)
node --test tests/catalog.test.ts             # one suite (it runs the compiled public/, so make pages after editing src/ or a template) (the smoke test needs --experimental-vm-modules too)
node --test --test-name-pattern='merge' tests/catalog.test.ts    # one test
```

On Windows, where make is usually missing, `.\make.ps1 test` (`check`, `pages`, `typecheck`, `lint`, `docs` (`-Out`), `clean`, `serve` (`-Port`, `-Bind`), `deploy-server`, `help`) runs the same commands;
keep `make.ps1` in step with the `Makefile` when a command changes.

ESLint looks for mistakes, not formatting, with its recommended rules as they are: a catch that doesn't use the error is
`catch{`, an empty one holds a comment saying why failing is fine, and an unused parameter starts with `_`; `any` is allowed (`no-explicit-any` off) where the code means whatever a stored record or a catalog's answer holds; where a rule is wrong for one line, `// eslint-disable-next-line <rule> -- <why>`. Prettier formats (`.prettierrc.json`: tabs, single quotes, 120 columns, no spaces inside braces, the CSS partials included; Markdown and YAML
with two spaces, as `.editorconfig` says; `sample/` and `package-lock.json` are left alone, `.prettierignore`). `npm install` points git at
`.githooks/` (the `prepare` script), whose `pre-commit` formats and restages the staged files, then runs ESLint on the staged code and, when there is any, the type check, and stops the commit on an error; `make format-check` fails on anything unformatted.
CI (`.github/workflows/ci.yml`) runs `npm ci`, `make check` and `make docs` on pull requests and on pushes to `main`; `.github/workflows/pages.yml`
publishes `public/` to GitHub Pages on pushes to `main`, with `make docs API_DOCS=public/api` first, so the API documentation is served at `/api/`;
`.github/workflows/server.yml` does the same and deploys the server with them (`make deploy-server`), once the repository has its Cloudflare secrets.
The docs are written into `public/` only in those workflows: locally they stay in `api-docs/out/` (`sw-app.js` would list them, and the smoke test fails on files in `public/` no page uses).

TypeDoc (`api-docs/typedoc.json`: `src/*.ts` but `sw.ts`, and `src/modules/*.ts`, with `tsconfig.json`). The doc comments on exports are the API docs.

## Architecture

- `modules/`: the data pipeline as ES6 classes, one class per module (file names are the class in kebab case:
  `Book` in `book.js`, `GoodreadsImporter` in `goodreads-importer.js`). Keep them free of Node and DOM APIs (they only import
  each other), so the tests run them in Node as they are. Each class holds descriptive fields in memory and reads/writes the
  stored short keys with `fromJSON`/`toJSON` (so `JSON.stringify(catalog)` is the stored shape); a value it doesn't know or
  that is malformed is kept as it was (`extra`), so Check still reports it. Migrations and Check work on the stored JSON.
  - `Catalog`: books, `series` (`Map` of id -> `Series`), `authors`, `narrators`, `publishers` (`Map`s of id -> `Contributor`), `places` (`Map` of id -> `Place`; `NamedKind` `'places'`: `placeInfo`, `placeAncestors` (a place implies what it is within), `placeChildren`, `placeDescendants`, `placeCircle`; `namesOf` takes in the places' parents and creators, and `renameEntry`/`removeEntry` keep them in step, a removed place's places becoming part of its parents), `exclusions`,
    `marks` ("Not duplicates" and "Keep separate", by id: `markNotDuplicates`, `markKeepSeparate`, `markTexts`/`addMarkTexts`, `resolveMarks`),
    `nameIds` (the ids series and people are known by, by name, each an entry of its own: `idFor` (gives a new name one), `nameOf`, `namesOf`, `booksOf`, `removeEntry`/`removeProblem`, `seriesInfo`,
    `infoByName`/`replaceInfo` for the name-keyed backup shape; `renameEntry` renames a series or person on every book and keeps their id), `assignIds` (before every save);
    `fromBackup`/`toJSON`/`clone`/`replaceWith`, `book(id)`, `saveBook(id, book)`,
    `duplicates()`, `addExclusions`, `renameEntry`, `seriesBooks`, `works(kind, name)` (an
    author's, narrator's or publisher's books, by `namesOn`: `authorsOf`/`narratorsOf`/`publishersOf`). It is the data alone: reading a backup into one is
    `Backup.toCatalog`, an import `Merger.into(catalog, books, opts)` (box sets `Merger.boxSets`), and the Check `Validator.check(catalog)` (`Validator.bookErrors`:
    its errors but the series info's, which stop an import, a merge or the box sets), so pages that only show the catalog don't load them.
  - `Book` (`id title authors series number genres places read reading external links editions`; `places` the names of where its story takes place, stored key `pl`; `reading` the book you are listening to now, stored key `cr`, `{since, at}` (a start date, the place in seconds: `Text.parseTimecode`/`formatTimecode`), `isReading`, `oneLength` (its editions' one length, `static oneLength(minutes)`, which Insights' hours use too), `progress` (by it), `firstReading` (no date listened yet: exports and shelf syncs leave it off Read); `links` other pages about it, which name nothing imports match by): `idOn`/`ids`, `exclusionEntries`, `isCollection`/`boxRange`, `static storedEditions` (a stored book's editions that are objects),
    `lookupKeys`, `alternativeTitles(shared)` (its editions' own titles; a box set's edition's, which `shared` (`sharedEditionTest`) tells, only on the set's own book), `hasTitle`/`static sameTitle`/`titleForms` (a title's short forms: Audible's series part, "Book 2", a subtitle but "Books 1-3"), `useTitle` (an edition's title made the book's, the old one going to the others; `keys`, `lookupKeys` and `exclusionEntries` take `shared` too), `static bySeriesNumber`/`merge`, `tidyJSON` (tidy text, one edition per ISBN), `sortEditions` (by release date, earliest first, undated last; `Catalog.assignIds` runs it on every load and before every save), `mergeEditions`/`splitEdition`/`removeEdition` (the Edit series page's) and `fixSeriesTitle` (imports' titles with the series in them).
  - `Edition` (`id title external isbn narrators publishers released minutes description links`; `publishers` a list like `narrators`, parted only by commas in a field (`Text.splitPublishers`, as "&" is part of many a name); `title` only when it was released under another title than the book's): `idOn`/`ids`/`idKeys`/`idAndIsbnKeys` (its ids and "isbn 978…", what finds it and its box set's copies), `sameAs`/`conflictsWith`/`fillFrom`,
    `joinable`/`join`, `format`/`parse` and `fields`/`fromFields` (the Edit page's edition cards; both also return the book's ids found), `siteIds`/`siteIdsText`/`parseSiteIds` (the ids several sites share, ASINs, by site), `idFromAddress`, `splitIsbns`.
  - **No module, page or template names an external catalog** outside `external-catalog.ts`, `catalog-connectors.ts`, a
    catalog's own classes (`*-client.ts`, `*-source.ts`, `*-importer.ts`, `*-exporter.ts`, `*-sync.ts`) and `backup-v1.ts`
    (comments and examples aside): a catalog is added or removed by editing `external-catalog.ts` and its classes'
    list. Ask `ExternalCatalog` what a catalog's ids can do instead (`docs/development.md`, _What a catalog's ids can do_):
    `siteFamily`/`SITE_FAMILIES` (ids several sites share: ASINs; `FamilyDefinition`, `FAMILIES`), `idName`, `EXCLUDING`/`exclusionEntry`,
    `markPrefix`, `BOOK_MATCHING` (`matchesBooks`), `looksUp` (`lookups`, with `CatalogClient.lookupId`), `coverOf` (`CoverDefinition`),
    `byLabel` (`alias`), a group's `mark`/`color`/`favicon`, `oldIds`/`OLD_LINKS` (records from before ids were kept by catalog).
  - `ExternalCatalog` (the external catalogs as plain data, `ALL`: each Audible and Amazon site, Goodreads, Hardcover, AudiobookDB, Open Library, ISFDB, BookBrainz and Wikidata, with a
    description and, per kind (`book edition series author narrator publisher`), the id's pattern and its page's address; `GROUPS` (one form
    field each), families (every ASIN is family `asin`, so they match across sites)): `url` (id to address), `fromAddress`/`readId` (address or
    typed text to id), `siteOf`, `fieldText`, `order`, `tidy`, `problems` (Check's errors and warnings), `ASIN_SITES`.
  - `Series` (series info `total status reading note external links`; `status` is whether the author means to write more, `reading` where you are with it (`READINGS`: `reading waiting paused planned finished dropped`, `isReading`), and series numbers, all read by `NUMBER`: `bounds`, `range`, `wholeRange` (a box set's), `owned`, `missingNumbers`, `numberList` ("#5–7"), `numbersText` ("5–7"), `parseTitle`; `moveSites` gives an old series' site (`url`) to its one author or publisher, else its note), `Contributor` (an author's, narrator's or publisher's info, `bio url external links`: `KEYS`, `ONE`, `KINDS`, `tidy`, `fixLinks`),
    `Exclusions` (`parse`, `covers`, `entries`; `Edition …` entries keep out one edition, not its book: `coversEdition`, `editionEntries`, which `Merger` drops from an incoming book before matching; `remove`, `Catalog.removeExclusion`, Tidy up's _Excluded_ list), `Text` (tidying, names, dates in words in the languages asked for (`dateInWords`, as much of a date as is kept: "February 2024"; `listInWords`; `languages` passes over a tag Intl refuses), the stored values' checks `nonEmpty`/`isNameList` and `setStored` (`Book.set` and `Edition.set` read a stored key by a table of `StoredField`s), dates, links (`tidyLink`/`tidyLinks`: trimmed, `https://` added, each once; `parseLinks` one per line; `linkLabel` the site), `spelled`/`prefersBritish`/`BRITISH_WORDS`, `filled`/`templateParts` (a `{marker}` template respelled, its values put in as they are), `Phrase` (a module's message: `phrase`, `counted`, `joinPhrases`, `firstThreePhrase`, `isPhrase`; `PhraseError` an error whose message is one, `errorPhrase` any error's), `errorText`, `plural` for a count with its word, `firstThree` for a long list, `matchRank`/`matchParts` for Search),
    `Place` (where stories take place: a world or a place in one, `parents` the places it is part of (`in`), `creators` the authors who created it (`by`, names of authors), `owner` its rights holder, `note`, `external`, `links`; `KEYS`, `fromJSON`, `toJSON`, `tidy`), `Cover` (`drawn(DrawnBook)`: the cover drawn for every book, a `DrawnCover` `{bg, fg, motif, x, y, number, title, author}`: its `palette` (`PALETTES`, ten, each fg on bg at 4.5:1 or more) by the FNV-1a `hash` of its series' id (so a series' books match), else of the book's id, its circle's place in `POSITIONS` by its number mod 6 (a range's first), else by the hash; `addresses`: a book's cover addresses, first by the cover keys its editions keep (`img`, `Edition.covers`; `CATALOGS`, `isKeys`, `keyOf` reads one from the address a catalog's answer gives, `AudiobookdbClient.coverKey`), then by their ids and ISBNs in the catalogs that have covers (`ExternalCatalog.coverOf`), nothing stored; `isCover`; `initials(name)` and `monogram(name)`, a person's picture: their initials (the first and last words', a suffix left out) on the palette `palette(name)` picks, `{initials, bg, fg}`, a `Monogram`), `Isbn`, `Csv`, `Validator` (`validate`, `validateContributors`, `checkLinks`; its messages Phrases named by a label, `labelOf`/`unlabeled`, `SERIES_LABEL`, `EDITION_LABEL`, `PAGE_ON_CATALOG`), `Merger` (the matching order below), `Duplicates` (`groups`, `splitEditions`),
    `Backup` (`write` (version 6; 5 is 6 without `places` and books' `placeIds`; 4 is 5 without books', editions' and series' `links`; 3 had one `publisherId` on an edition, which `records` reads as a list of one; 2 is 3 without editions' titles), `read` (any version), `readRecords`, `readFiles` for Restore of a backup or the old `data/` files, `mergeInto`, which matches series and people by uid too: `renamed`; `NewerBackup`),
    `BackupV1` (everything about backups before version 2, which `Backup.read` hands anything without a `version`: `read` (the catalog by name, a plain list of books, or several
    files) gives a `BackupInit`, `readIds`, `fromFiles` (the old `data/` files picked together), and the migrations of old book and edition shapes: `fixBooks`, `fixReadDates`,
    `fixEditions`, `fixBookIds`, `fixEditionIds`, `fixPeople`/`fixNames`). Nothing else imports it: dropping version 1 is deleting `backup-v1.js` and that one line in `Backup.read`.
    Keep anything only the old format needs there, not in `Backup`, `Book`, `Edition` or `Text`. (`Contributor.fixLinks` and `Series.moveSites` stay
    where they are: IndexedDB's older records need them too.)
  - `DeviceSetup` (the settings kept in each browser only, your server, the sync passphrase and your keys, handed to another device in one link,
    `import.html#setup=<base64url JSON>`: `link`, `fromHash` (a value that isn't what its setting holds is left out), `isEmpty`).
  - `CatalogSync` (syncing devices through your server's `/sync`: `keyFor` (PBKDF2 from the passphrase), `seal`/`open` (a version 5 backup, gzipped
    (`squeeze`) and encrypted with AES-GCM, with a `copy` id; `WrongPassphrase`), `combine(base, mine, theirs, prefer)` (`CatalogRecords.merge` of the backups'
    records (`Backup.records`) against the copy this device last synced; `prefer` `mine`/`theirs` settles conflicts, `replace` takes the synced copy (but keeps the exclusions);
    `UnrelatedCatalogs` when the two name a series or person under other ids, `Backup.checkNames`)).
  - `CatalogRecords` (the catalog as IndexedDB records and back: `STORES` with their indexes, `fromCatalog`/`toCatalog`,
    `unstorable`, `snapshot`/`changes` for saving only what changed, `merge` (`DERIVED`) for taking in another tab's save; `bookRecord`/`seriesRecord`/`contributorRecord`/`creditsOf`, which a save
    also uses from inside its transaction) and `CatalogDatabase` (`open`, `load`, `read(fn)` with a `CatalogReader` (`get`, `all`, `under`,
    `page`, `keys`, `count`: by index, a page at a time), `save` with the revision check that throws `CatalogConflict`, which works the
    derived fields out from the stored records so a page holding a slice can save (`SaveTransaction`), `setAside`, the kept count of possible duplicates (Tidy up's badge);
    the browser's `indexedDB` is passed in). `MemoryReader` answers a `CatalogReader`'s questions from records in memory.
  - The external catalogs, which the pages and `CatalogLookup` reach only through four base classes and the lists of them in
    `CatalogConnectors` (`IMPORTERS`, `EXPORTERS`, `SYNCS`, their `CLIENTS`, `SOURCES`, in the order they are asked), so a catalog is added by writing a class per
    role and listing it there (`docs/development.md`, _External catalogs_); a class says what it is in statics (`CATALOG`, its ExternalCatalog key and its
    panel's prefix on Import & sync; `LABEL`), and the pages read them, never a catalog's name:
    - `FileImporter` (reads an export file a row at a time into books, `readRow`; `EDITIONS_YOURS`; `EDITION_TITLES` (its titles are its editions', so Compare offers "Released as": `MergeOptions.editionTitles`, also set by `AudibleSync`); a site picked by the panel's `<CATALOG>ImportSite`) with
      `AudibleImporter` and `GoodreadsImporter`; `FileExporter` (`write` gives `{text, books, notes}`; `FORMAT`, `FILE_NAME`, `TYPE`) with `GoodreadsExporter`.
    - `CatalogClient` (fetch, key and pause passed in, `waitTurn` between requests, `each` for progress; your key: `KEY_NAME` (Hardcover's is a token,
      no other difference), `KEY_STORAGE`, `KEY_HELP`, `KEY_NEEDED`, `cleanKey`; `VIA_PROXY`, `PAUSE_MS`, `ID`) with `HardcoverClient` (GraphQL `ask`;
      queries, `parseUrl`/`bookId`, `idBySlug`) and `AudiobookdbClient` (through the catalog proxy; the key goes only with `keyed` asks (`whoAmI`, `shelves`,
      `addToShelf`); waits on a 429's `Retry-After`; `book`, `byAsin`, `series`, `person`, `asins` of a release; `withRole`/`peopleIn`/`namesIn` read an answer's people by role).
    - `ShelfSync` (your shelves on a catalog: `CLIENT`, `PARTS` (the kinds the Edit page compares it for), `EVERY_BOOK` (it compares the whole catalog: a Compare row on Import & sync; not `AudibleSync`), `compare(catalog, step, part)` gives a `ShelfComparison` with a `SyncPlan` (`name`, `add`, `reads`,
      `otherShelf`, `unknown`, `inexact`), `summary`, `push` (the plan's entries in turn, each by the subclass's `send`; stops after `STOP_AFTER` failures in a row), `FOUND` (what Apply saves besides books: AudiobookDB's "ids and covers"),
      `part` (a series' or author's id there), `UPDATES_LISTENING`/`updateListening(book, change)` (a start or finish of `listening.js`'s, put on your shelves there: Hardcover `update_user_book`'s status Currently Reading or Read, with the date as a read; AudiobookDB `listeningShelf` or `readShelf`; null for a book without an id there), `addIds`/`setInfoIds`, `notAdded`, `NOT_FOUND`, `SENDS_READS`, `inScope`, `sameName`; the comparison's `notAudio`, editions yours or on your shelves there the catalog has as something else, shown as _Maybe not audiobooks_, each of yours with an `EditionFix` when it can be put right (`editionFix`: the values it shares with that edition, `Edition.sharedValues`, and the book's audiobook edition there to fill in from; `fixEdition`, on box set copies too, which Import & sync's `fixOut`/`fixIn` picks run, unticked at first, and the Edit page's `fixOffers` with Take, through `CatalogRun.fixEdition`)) with `HardcoverSync`
      (`editionFixes`, in every book's Compare and a part's: the print or ebook editions and `HardcoverClient.audioEditionsOf`; `comparePart`: reads only that part of the shelves, by the series' or author's Hardcover ids (`partIds`; Hardcover refuses `_ilike`), `shelfOf`/`shelfOfBooks`;
      both read the shelf's books with `readShelfBooks` and plan with `planFor`, which never sends an edition `HardcoverClient.notAudio` (`reading_format_id`) calls a print book or an ebook and lists yours with `yourNotAudio`; `bookRecord`, which `HardcoverSource` uses too, `read`, `lookups`/`addIds`, `planExport`)
      and `AudiobookdbSync` (finds your books (`find`: by their AudiobookDB id, else their own editions' ASINs), then with the key your Read shelf (`readShelf`) as
      incoming books (`incoming`: the release that is yours, else a lone one; none of several, so not `addable`); for a series or an author only that part
      (`partId`); `addIds`/`infoIds`/`setInfoIds` (book, release, series and people ids, and a release's ASINs by site where the edition has none there), `planExport` (every book on Read, as everything in the catalog counts as
      read; a book on another exclusive shelf, To Listen or Currently Listening, is left alone; Read is the Listened shelf); add-only: never takes a book off a
      shelf, makes a shelf or edits AudiobookDB's catalog), and `AudibleSync` (a series only, `PARTS`: no shelves or key, so `plan` is null and
      nothing is sent; reads the series on its books' Audible site (`siteOf`), by the series' ASIN there or `findSeries`, its `relationships`
      children, then their products `AudibleClient.BATCH` (50) at a time; every edition Audible sells is listed, so a book takes the one with its
      ASIN (`yours`, ticked at first), else its number's only one; placeholders, box sets and unnumbered ones aren't missing books; `setInfoIds`
      keeps the series' ASIN under the site and its `total`; `unsold`: your ASINs under that Audible site it doesn't sell, as maybe not audiobooks; `siteOf` and both count only Audible sites' ASINs). `AudibleClient` (no key, through the proxy's `audible/<site>/catalog/` route; `product`,
      `products`). Comparing only reads the catalog; sending only adds.
    - `BookSource` (a catalog the Edit page's _Fill in from another catalog_ asks: `read` (an address or bare id only it reads), `answers(pasted)` (`own`, `also`,
      `fallback` or null), `lookup`, `search(title, authors)` (with `SEARCHES`: the `Hit`s of the subclass's `titled` of that title (`Book.sameTitle`), by one of the authors when any are given), `NEEDS` (`proxy` or `key`, with `CLIENT`'s key name) and `available`/`needsText`, `FILLS_IN`
      (asked for narrators and length by the found edition's ASIN or ISBN); `json`/`proxied`/`answer`, `date`; for series and people:
      `ENTRIES` (the kinds it knows), `entry(kind, id)`, `findEntries({kind, name, books})` (the one its books there name, `by` 'books', else its namesakes, `by` 'name', `NAMESAKES` at most), `answerOf` (an `EntryAnswer`: its `info` an `EntryInfo`, ids no catalog takes for the kind left out), `sameName`, `paragraphs`) with `AudibleSource` (Audible's catalog API through the
      proxy, by an Audible site's ASIN on that site, `isSite`; a typed title on audible.com, its products editions; an Amazon site's ASIN is that site's alone, so never asked of Audible; a product without a title is one the site doesn't sell), `AudiobookdbSource` (through the
      proxy: releases, books, by ASIN beside Audible, a typed title; a release's ASINs under the sites its links name (`category.url`, `AudiobookdbClient.asinsBySite`);
      `book`, `minutes`), `HardcoverSource` (with the token: its books, a typed title by its `search` (`searchBooks`), and the ASINs (when no other has them), ISBNs and Goodreads editions it knows),
      `OpenLibrarySource` (works, editions, ISBNs, a typed title's works; `seriesOf`) and `WikidataSource` (items; a typed title's items that name an author). `CatalogLookup` (`read` names what was pasted; `find(text, authors)` asks the
      sources, with the fetch, the clients whose key is saved and the catalog proxy passed in: the candidates in order own, also, fallback (a fallback only when
      none found it; one asked beside others has its failure noted, not thrown), then the `FILLS_IN` ones by the edition; text that is none of those is a title, `search(title, authors)`: each source that `SEARCHES` in order until one has exactly one book of it, else the first one's several or `notFound`; `unavailable` says what to save;
      `fill` (gaps only; `fillEdition`), `editionIds`). `EntryLookup` (the same for a series, author, narrator or publisher: `find(kind, name, info, books)`
      asks each source that lists the kind in `ENTRIES`, by the id the entry has there, else `findEntries`, then by the ids the sure answers gave for each other;
      a source that can't be asked is a note; `offers(current, answers)`: the values the entry lacks, each once, the first sure one of a `key` ticked, never a link or
      one found by name alone; `apply(current, picked)`: a copy with the picked in its gaps. It changes nothing: the forms show the offers and add only what is ticked).
  - `Comparison` (`compare`: each incoming book's `kind`, `gains`, `editionGains` and `differences` beside the catalog, from
    `Merger`'s report `matches`; `apply`: imports the books picked by place, their editions only where picked (`MergeOptions.withEditions`;
    Goodreads' and Hardcover's are unticked at first, as an edition picked there may not be the user's), and puts in the values picked by `Difference.key`; a series' name picked renames the series on all its books when the other
    catalog agrees on them, `seriesRenames`/`patchAll`, returned as `renamed` for the page to rename on `CATALOG` too; a title that is
    one of the book's (`Book.hasTitle`) is no difference, and with `editionTitles` a new one is also offered as "Released as", the
    edition's `t` (key `<at>:t:<edition>`), beside renaming the book (`useTitle`); `differences` takes `DifferenceOptions`).
    `MultiComparison` (several shelf syncs' `ShelfComparison`s side by side: `compare` gives `differing` (per book, each
    field's values once with the sources that have them, `Comparison.differences` with `gaps` so a value the catalog lacks counts too), `fresh` (new books
    once, matched across sources by merging them in turn) and `gains`; `noPicks` (nothing picked, so Apply changes nothing), `pickedCount`, `apply`
    (each source's picked books merged in turn, then the picked values patched; ids found are kept by the page)).
    `BookReview` (the Edit page's view of them, book by book: `compare(catalog, sources, ids)` gives per book id the `fields` with each catalog's
    values (`FieldChoices`, an edition's by its id), `entries` (a catalog's book that is yours: `url`, `gains`, `edition`, its `excluded` editions),
    `notFound` and `notAudio`, then `fresh`, `missing` (each once, without the `fresh` ones) and `infoIds`; editions an `Edition …` exclusion covers offer nothing (`without`);
    `take(book, theirs, exclusions, opts, withEdition)` merges a catalog's book into a copy, `withIds` its sync's `addIds`, `urlOf`).
    Typedefs that aren't a class (`Unchecked` for data not yet checked, `MergeReport`, `Picks`, ...) live in the module that makes them;
    others bring them in with `import type {MergeReport} from './merger.js'`. A class declares its fields, with their types and doc comments, above its constructor.
- `store.js`: shared by the pages: the one `CATALOG` (a `Catalog`, exported; pages change its fields or call `replaceWith`),
  loading (`startPage(init, page)`: a page holds **only what it shows**, but for the places, which every page holds all of (`holdPlaces`, and `readWanted` reads them all with their creators each time): `CATALOG` starts empty, `loadRecords(want)` brings in books
  (and what they need) by id, series or edition key, `queryCatalog(ask)` asks the database with a `CatalogReader` (`storedBookId`, `storedContributorId`: what an address names, by id or an older link's title or name), and
  `wholeCatalog()` (or `startPage`'s `{whole: true}`, Tidy up) holds every record from then on (`WHOLE`); `afterSaving(task)`
  runs a read once the saves are done, and `whenSaved` waits for those reads too. Reading all of it (`CatalogDatabase`, `CatalogRecords.toCatalog`); with none
  it starts **empty**, never with the demo data; one that can't be read is set aside (meta `unreadable`); when nothing was saved
  yet, the catalog localStorage kept (`audiobook-catalog-device`, backup-shaped, plus `audiobook-catalog-not-duplicates`) is read through `Backup.toCatalog` (loaded with `import()` only then), saved, and its keys renamed `….moved-to-indexeddb`;
  without IndexedDB the page shows that catalog and saves nothing),
  `persist` (async, queued; writes only the records that changed, with the ids `fromCatalog` gives; when another tab saved
  since this page last read or wrote (`SEEN_REVISION`), first takes in what it changed (`catchUp`: `CatalogRecords.merge`, then
  the page's `refresh(before)` from `startPage`), and refuses when both changed the same record, or when `CatalogRecords.unstorable` names values a record can't hold;
  `whenSaved`, `storedRevision`),
  the page links
  (`placePageHref(id)`, `namedPlacePageHref(name)`, `pageHref(file, hash)`, only the hash on that page itself; `bookPageHref`, `seriesPageHref` and `standalonePageHref` (`series.html`); `creditPageHref(kind, id)`, and `authorPageHref`/`narratorPageHref`/`publisherPageHref`, which write the id the page holds for the name, else the name, never a new id; `valueFromPageHash` and `idFromAddress` read an address back, taking an id or, from older links, a name), the address helpers every page reads and writes its `#a=1&b` with (`hashValue` encodes a value, spaces as `+`; `hashParts` is the one decoder, which `valueFromPageHash` and `hashText` read through: a value ends at `&`, so a name holding one is written `%26`; `hashOf`, `setAddress`), the last backup (`noteBackup`, `backupAge`, `needsBackup`, `backupAgeText` for the Backups panel and `backupFootText` for the sidebar's foot, which `showBackupAge` fills in after the page's init and every save, `.due` amber, `.done` after one; localStorage `audiobook-catalog-last-backup`), Tidy up's badge, the count of possible duplicates (`updateNav`, `showDuplicateCount`),
  what `sync.js` needs of the stored catalog, so the database and the saves stay its own (`syncedCopies`, the database's `syncBase`/`keepSyncBase`, throwing when this browser keeps no catalog;
  `savesDone`; `takeInSynced(catalog, replace)`, which saves the synced catalog in place of the page's and draws the page again), `openWithStatus` and the run banner of a catalog's shelves (`showCatalogJob`, `#bgTask`, a `CatalogJob` naming its catalog).
  Each page script ends with `export const READY = startPage(init, {refresh})` (`init` may be async; the import page also passes `onCatalogJob`;
  a person's page ends with `startCreditPage(kind)`, which calls it; a page that moved (`moved.js`) only sends its address on).
  Pages keep what they show by id (books by `Book.id`, series and people by `CATALOG.idFor(kind, name)`), and so do their
  addresses (`series.html#series=<id>`, `book.html#book=<id>`, `#a=<id>`, `#merge=<id>,<id>`); an address with a name or title still opens it.
  Pairs marked "Not duplicates" (and editions marked "Keep separate") are `CATALOG.marks` by book (and edition) ids, so they
  survive a retitle; backups carry them as text (`markTexts`/`addMarkTexts`), and a text that matches no book stays a text mark.
- `dom.js`: what every page draws with: `spell(template, values)` (and respelling the page's own HTML as it loads), `spellParts` (a template whose values may be elements), `plural`/`firstThree` (`Text`'s, spelled), `hoursText` ("33 hours", "under an hour"), `scrollBehavior` (smooth, but `auto` under reduced motion, for `scrollIntoView`), `emptyCatalog` (an empty catalog's one sentence, pointing to Home's _Start your catalog_; `book-list.js`'s `showEmptyCatalog` shows it), `dateText`/`datesText` (dates in words in the browser's languages, `Text.dateInWords`/`listInWords`), the status line (`showIoStatus`, with an optional Undo for `STATUS_TIME`), `byId`/`fieldById` (the page's elements; they throw on a missing id), `buildElement`/`fillElement`/`joined` (building elements, below), and on load the shell: _Skip to content_ (focuses `<main id="main">` without touching the hash), `markNav(href)` (the current link in the sidebar and tab bar, More when the tab bar has none; the Edit page of an author's books marks People), the theme (`savedTheme`, `setTheme`, `applyTheme`: `data-theme` on `<html>`, the theme-color metas, the switch's `aria-pressed`; localStorage `audiobook-catalog-theme`, `THEME_KEY`, no key for the system's, which the `<head>`'s inline script reads before first paint; another tab's choice followed by `storage`), the phone's More sheet (`showSheet`, `sheetOpen`; closed by Esc, the shade, More, a link in it, or a window made wider) and Search (`openSearch()`, which loads `search.js` with `import()` the first time and resolves to it; the `.openSearch` buttons, `/` outside a field, Ctrl K or ⌘K).
- `search.js` (loaded by `dom.js` with `import()`, never by a page): Search, a `<dialog>` opened with `showModal()` (`aria-modal`; `#searchDialog`, `#searchInput` a combobox, `#searchResults` a listbox of `.pgroup` groups and `a.pr` options `searchOption<n>`, `aria-activedescendant`), asking `queryCatalog` with `findAll(r, q)`: by the indexes' keys alone, the books whose `byTitle` key holds what was typed (`CatalogRecords.sortKey`, ranked by `Text.matchRank`; else those the books' `search` text matches, `searchMatches`, by title), the series', contributors' and places' `byName` keys, at most `SHOWN` of each, then only those records and the names their lines give; the `ACTIONS` (by a word's start); the matched part `<mark>`ed (`Text.matchParts`). Arrow keys, Enter (`location.assign`), Esc, a click beside it; `runSearch` and `SEARCHING` (which tests await); a person's line is their kind's `CreditKind.texts.found`.
- `id-fields.js`: the external id fields of the book, series and info forms (`externalFields`/`fillExternalFields`/`readExternalFields`, one per
  `ExternalCatalog` group, `marks` putting its mark in a label; `externalFieldToId` turns a pasted address into its id, or moves it to its catalog's field, on focusout;
  on the Edit page and in the person and place forms (`cf_ext_`, `sf_ext_`, their `IDS_SHOWN`) only those that hold an id, or that a set the page keeps names, show, `showFilledIds`, with `idMenu`, _+ Add an id_ (`<prefix>add`, a `details` of a button per other catalog, `<prefix>add-<group>`, each showing its field; a field typed into joins the set)) and `externalLinks`, the links fields (`linksField`, a textarea, one per line; on focusout `moveCatalogLinks` moves a catalog's page to its empty id field), `webLinks` (shown by site), `catalogIcon(catalog, favicon)` (a catalog's icon, by a site's key or its group's (`audible`): its site's `favicon.ico`, `ExternalCatalog.home` (its group's `favicon` where that one is broken), else, on an error or without `favicon`, its group's `mark` in its `color`, which CSS draws as `.catIcon`; the Edit page shows favicons, a book's and a person's page only marks) and `catalogChip(catalog, kind, id, label)` (an id as an `a.cat` chip with its catalog's mark, linking to its page there: a book's _Elsewhere_ and a person's ids).
- `connections.js`: what reaches beyond the browser: your key for each catalog (Hardcover's token, localStorage `audiobook-catalog-hardcover-token`, only ever sent to
  Hardcover; AudiobookDB's API key, `audiobook-catalog-audiobookdb-key`, sent only through the proxy, with the requests that need it): `savedKey(Client)`,
  `saveKey(Client, key)`, `catalogClient(Client, key)` (asking directly, or through the proxy for `VIA_PROXY`), `keyedClients(Clients)`, your server (localStorage `audiobook-catalog-proxy`, its name from when it was only the proxy, `{url, key}`: `savedServer`, `saveServer` (writes what `savedServer` reads, the address tidied; null removes it),
  `serverAddress` (https, or http on this computer), `fetchFromServer(path, server, {key, body})` with the `X-Server-Key` header (and `X-Catalog-Key` for a catalog key, a POST for a body), and `fetchViaProxy(route, ...)`, the same under `proxy/`; set on Import & sync's _Your server_, `showServer`/`saveServerTyped`/`checkServer`, which asks `ping` and says a server from before `/proxy/` is out of date), `lookupBookId(group, text)` and `lookupIdField`/`lookupIdFields` (for a catalog that `ExternalCatalog.looksUp`, Hardcover: a book's id from its page's address, a series' or person's id from the name in its address, asked through `CatalogConnectors.client(group)`'s `lookupId`, loaded with `import()`; the name is kept when the catalog can't be asked).
- `src/styles/`: the stylesheet, as partials that `make pages` joins in name order into `public/styles.css` (`build.mjs`'s `stylesheet()`, each after a comment naming it).
  `00-layers.css` declares the cascade layers `@layer tokens, base, layout, components, pages, utilities;` and **every rule sits in one of them**
  (a later layer wins whatever the selectors, so a page's rule needs no extra specificity; the smoke test checks it): `10-tokens.css` (the custom properties below),
  `20-fonts.css` (`@font-face` for Archivo and Inter, `public/fonts/`), `30-base.css` (elements: the ground, type, links, form controls and the default `<button>`),
  `35-layout.css` (the shell, above: `.shell`, `.side`, `.brand`/`.mark`, `.find`, `.pages`, `.badge`, `.navHead`, `.sideFoot`, `.backupAge`, `.themeSwitch`, `main`, `.pageTitle`, `.pageHead` (the heading in a row with a view's switch and the main action), `.sub`, the rail, `.tabBar`/`.tab`, the sheet, view transitions), `40-components.css` (`.btn` and its `primary`/`accent`/`ghost`/`small`, which `.iconbtn2`,
  `.addbtn`, `button.save`, `.removeBook`, `.readToday`... share; `.pill` with a hue per series listening status, which `.status`/`.status.mine-<reading>`, `.tag` and `.editPill` share; `.chip`, `.seg`,
  `.panel` (and the forms), notes, the search box and filters, fields, the combo box, the drawn covers (`.cover.drawn` from `--cover-bg/--cover-fg/--cover-motif/--cover-x/--cover-y`, `.coverNumber`/`.coverTitle`/`.coverAuthor` sized in container query units, only the number at 80px or less; the fetched `<img>` over it; sizes `.card`, `.track`, `.fanned`, `.sleeveCover`; `view-transition-name: book-cover` on `.cover.moving` and `.sleeveCover`, not under reduced motion), `.catIcon`, `.chip.pick` (a select as a chip), `.searchField`, `.avatar`, `.pageSection` (a part of a page's heading), `.lede` (its one line), `.state` (how something stands), `details.more` (_How this works_: a long note behind one line), the listening controls (`.readingText`, `.scrub`, `.times`, `.readingControls`; `--scrub-ground` behind the bar's knob) and `.cats`/`.cat`), `42-lists.css` (series headings, `.cards` of `.book` cards, `.tiles` of `.tile`s,
  the places' nested cards, `.placeCards`), `45-icons.css` (`.icon` and `.i-<name>`), `47-search.css` (Search's dialog), `48-compare-sheet.css` (the comparison's sheet, `.compareSheet`, its `.steps`, and a comparison's groups and ticks, `.cmpGroup`, `.cmpPick`, ...), a partial per page (`50-book.css`, the sleeve; `51-series.css`, the band and tracklist; `52-edit.css`, the Workbench, `53-import.css` (the tiles, the catalogs' cards, the panels), `54-tidy.css` (the summary's rows, the duplicates, Check, the exclusions, Gaps' bars `.gapRow`/`.gapTrack` and the table),
  `55-insights.css` (the figures, the years' bars, the narrators', authors' and genres' bars), `56-people-places.css` (People, a person's header, a place's page, a moved page), `57-home.css` (with _This year_ and _Start your catalog_), `58-library.css`) and `90-utilities.css` (on a touch screen (`pointer: coarse`) every control and link standing on its own at least 44px tall, here as a component's own size would win over the base's; `[hidden]`, `.visuallyHidden`, reduced motion).
- `public/icons/ui/<name>.svg`: the UI's icons, 24×24 strokes (`stroke-width` 1.8, round caps): `home library people place insights tidy sync search plus more back next check edit down x grid list gear sun moon monitor external trash mic building`.
  A page shows one as a CSS mask over the text's color, `<span class="icon i-home" aria-hidden="true">`, never an SVG element.
- `manifest.webmanifest` (its `background_color` and `theme_color` the light `--bg`, as the theme-color meta), `sw.js` (`src/sw.ts`, a classic worker script), `icons/`: the installable app (`icon.svg`, the brand's mark: an ink rounded square holding a vermilion circle, also the tab's icon; `icon-192.png` and `icon-512.png` drawn from it with Chromium, and `icon-maskable-512.png`, the ink filling the square, for a phone's own shape: redraw them when the mark changes). `sw.js` is cache-first (network-first on localhost) and caches
  the app's own files: `sw-app.js`, written by `build.mjs` (git-ignored), lists them (`APP_FILES`, every file in `public/` but `sw.js`, the `.map` files and `api/`: the fonts and icons too)
  and names the cache (`APP_VERSION`, their hash), so a deploy installs a whole new cache in the background and no list is kept by hand (the smoke
  test checks that every page and module a page imports is listed, and fails on a file in `public/` no page uses: one its `<head>` links, a module it imports, or one the stylesheet names with `url()`).
- `book-list.js`: what the pages of books share (Home, the Library, a series', a book's, a person's, a place's): a book's card (`bookCard`: its cover, a link too, and only its title, authors and
  narrators (`byLine`, each edition's apart), dates listened in words (`datesText`) and `readingText`; `seriesLine` "{series}, book {number}" when listed with its series) and cover (`coverImage(b, size, cls)`:
  always its drawn one, `drawnCover` (`Cover.drawn` by the series' id) as `coverStyle`'s custom properties and spans, `aria-hidden`; over it an `<img>` that tries each of `Cover.addresses` in turn
  and fades in once one loads (`loaded`; `missing` hides it), unless _Covers from other catalogs_ is off, `coversShown`/`watchCoversBox`, localStorage `audiobook-catalog-covers`;
  `movingCover`, a link's click handler: that cover, alone on the page, takes the view-transition name the book page's cover has), `lengthText` ("10 h 42 m"), `bookMinutes`, `seriesOrder`,
  `BookList` (the ids listed, `PAGE_SIZE` = 50 loaded at a
  time, `more`, and `showMore(render)` for the Show more button, `showMoreButton`), `readOrdered` (series order from the indexes alone), `bookGroups` (books grouped by series with their headings, or
  `sorted` as one list, as `.cards` of `bookCard`s or, `layout` `'grid'` (a `Layout`), `.tiles` of `listTile`s), a book's tile (`bookTile(b, lines)`: its cover and title over the lines given; `listTile`: its series when sorted, authors and `listenedLine`, "Listened Jun 2, 2023" or "Listening now, 57%" after the on-air dot), `showEmptyCatalog`, `nameLinks` (and `authorLinks`/`narratorLinks`), `statusTag`, `readingTag`/`readingOptions`/`READING_CHOICES` (a series' reading: its tag, a select's options, their texts),
  `readingPill`/`statusPill` (a series' card's pills: "Listening" in its hue, "Ongoing") (the address helpers, `hashParts` and the rest, are `store.js`'s).
- `listening.js`: the book you are listening to, as a book's page and Home show and change it: `onAirLine` ("Listening now, since …"), `listeningProgress` (`.scrub` and `.times` when its length is known, else "At …"),
  `listeningControls(id, b, page, key)` (`#readingAt<key>` with Save place, Finished today and Stop listening, `#readingSave<key>`, `#readingDone<key>`, `#readingStop<key>`), `readingNow` (the book page's `section.readingNow` of the three),
  and the changes, each saved at once with Undo: `startReading`, `saveReadingPlace`, `finishReading`, `stopReading`, `listenedToday` (the book page's + Listened today) (by `changeReading`), each given the page's `Redraw` (`render` at once, `refresh` once saved).
  A start or a finish (a `ListeningChange`) waits for its Undo (`WAITING`, `STATUS_TIME`; Undo drops it, a later change of the book takes its place, Stop listening sends nothing), then `shelf-updates.js` (loaded with `import()` only then) sends it;
  `sendShelfUpdates()` sends what waits at once (on `pagehide`, and in the tests), `SHELF_UPDATES` what was sent.
- `shelf-updates.js`: `updateShelves(book, change)`: each `CatalogConnectors.SYNCS` that `UPDATES_LISTENING`, with its key saved (and your server, for `VIA_PROXY`) and not turned off (`connections.js`'s `shelfUpdatesOn`/`setShelfUpdates`, localStorage `audiobook-catalog-shelf-updates-off`, Import & sync's `<CATALOG>ShelfUpdates` switch, shown with the key saved), its `updateListening`; one status line of what was done, or the errors.
- `entry-fill.js`: _Fill in from other catalogs_ of a series (the Edit page's series panel, `fillSeries`, box `sf_fill`, run by _Ask the catalogs_ with the books) and of an author, narrator or
  publisher (their form, `credit.js`'s `fillCredit`, box `cf_fill`), loaded with `import()` when asked (only it loads `EntryLookup` and the connectors there):
  `fillEntry({kind, name, current, books, box, still, onAdd})` asks, lists each answer's offers with a tick (`<box>-pick-<n>`; one tick per `key`), and
  `<box>Add` hands the page `EntryLookup.apply` of the form as it is then, which the page puts in its fields; only the form's Save keeps them. `addedText`.
- `combo-box.js`: a search combo box (`comboBox(input, list, {names, multiple, onPick})`, `comboField` builds one): an
  `<input>` listing the names matching what is typed (`matchingNames`; in a field of several names, the one the cursor is in, `namePart`),
  picked with a click or the arrow keys and Enter, and a note below it naming what is new (`newNames`, `refreshNewNotes`). The Edit page's
  authors and series fields and each edition's narrators and publishers use it (`NAME_FIELDS`; `comboField` gives the list `<id>List`
  and the note `<id>New`), over `FORM_NAMES` (`loadFormNames`, from the contributors' `kindName` and the series' `name` index, when the page opens).
- `home.js` (`index.html`, _Home_): reads the series records and the indexes' keys (`readHome`, a `HomeView`), then only the books it shows (and, for `#homeYear`, _This year: 3 listens, 12 hours_ under the subtitle, a link to Insights, `yearLine`, this year's books and editions: `CatalogStats.readYear`; hidden without a date listened): `listeningNow` (the books `readYears`' `CatalogRecords.READING` names, each a `section.nowCard` on its cover's `--tint`:
  `.nowCover`, `onAirLine`, `h2.nowTitle`, `.nowMeta` lines, `listeningProgress` and `listeningControls` with ids ending `-<n>`; none: `.nowCard.idle`, pointing to the Library), `upNext` (each series whose `reading` is `reading`: `nextInSeries`, the first numbered title after the latest
  one with a date or listened to now, by `bySeries` and `byLastRead` keys; a `.homeRow` with + Start listening, `.startNext`), `missingBooks` (series `reading` or `waiting` with `missing` numbers, the note, or without a total; a `.slot`, Ask the catalogs linking to the Edit page) and `recentlyFinished`
  (the last `RECENT` (10) of `byLastRead`, `bookTile`s in `.shelf` with the date in words; All you listened to). An empty catalog shows _Start your catalog_ (`startCatalog`, `section.startCatalog`): three `a.startCard`s, `#startImport` (Bring in your library, `import.html#catalogs`, with the marks (`catalogIcon`) of the catalogs `#results`' `data-catalogs` names, which the template writes from `CatalogConnectors.panels()`), `#startRestore` (`import.html#backupPanel`) and `#startAdd` (`edit.html#add`); the other pages' empty catalog points there (`dom.js`'s `emptyCatalog`). Addresses of the list of series it was (`#q=`, `#missing`, `#reading=`) go to the Library, and those of the pages it showed before (`#series=`, `#standalone`, `#books...`, `#book=`) to theirs (`movedAddress`, `location.replace`).
- `library.js` (`library.html`, _Library_): `VIEW` `series` (the first) or `books` (`#view=books`), one search box `#q`, the filters as chips (`FILTERS`: the series' `#missingFilter`, a toggle chip with `aria-pressed`, and `#readingFilter`; the books' `#authorFilter`, `#genreFilter`, `#readFilter`, `#sortBy`, selects in `.chip.pick`, a chip `.on` when set; the other view's hidden),
  `#filtersBtn` (a phone's, with the count on), the view menu `#viewMenu` (`#layoutGrid`/`#layoutList`, `LAYOUT`, `setLayout`, localStorage `audiobook-catalog-library-layout`; `#showCovers`), `#viewSeries`/`#viewBooks` (`setView`, keeping the search), `#resultCount`, `#toggleAdd`.
  The series: every series' record (`readOverview`), `seriesRows` filtered and searched, `SERIES_PAGE` (24) cards at a time (`showMore`), each an `article.seriesCard` on its `Cover.palette`'s `--tint` (`seriesCard`: `.cardArt` with its first three books' covers fanned, `FANS` from the `bySeries` keys, read only in the grid; `.cardName`, `.cardBy`, `strip` (an `i` a number, `.miss` dotted), `seriesAmount`, `.cardPills`), the Standalone card last (`standaloneCard`); the list layout `.seriesCards.rows`.
  The books: `readListed` (by the indexes' keys) and a `BookList`, `bookGroups` with the layout. The address: `#q=...&missing&reading=<reading>` (`none` for those without), `#view=books&q=&author=&genre=&read=&sort=` (`read=reading` the books being listened to); `addressNow`, `showAddress`.
- `people.js` (`people.html`, _People_): a tab each (`#authors`, the first; `#narrators`, `#publishers`; `#tab-<kind>` with `aria-current`, `#count-<kind>`), `#q` (not in the address), and everyone of the kind as `li.person` (`avatar`, `a.personName`, `.personMeta`: their books, and `ALSO` the other kinds their name is, "1 book, narrates too"), from the kind's records and the `kindName` index's keys (`readList`).
- `moved.js` (the pages that moved, `templates/moved-page.liquid`, `<main data-moved="<page>">`): `movedTo(page, hash)`, sent on with `location.replace`: `books.html#…` to `library.html#view=books&…`, `authors.html` (and the others) to their tab of People, and their `#a=`/`#n=`/`#p=` to the person's page; `duplicates.html` to `tidy.html#duplicates` (its `#merge=<id>,<id>` kept, `tidy.html#merge=…`), `stats.html` to `tidy.html#gaps`.
- `series.js` (`series.html`, a series' page; the nav marks the Library): `#series=<id>` (a name works too) or `#standalone` (`SERIES_FILTER`, `openSeries`; one naming neither goes to `library.html`), its books loaded 50 at a time
  (`LIST`). The band (`#seriesBand`, `renderBand`: `--tint` its `Cover.palette`'s ground, none for Standalone; `#seriesFan` up to `FANNED` (3) covers, `fan-<n>`;
  `#pageTitle`, `#seriesAuthors`, `#subtitle` "4 of 5 books, ongoing" (`seriesText`); _Your listening_ as a pill in its hue, `#seriesReadingBox`/`#seriesReading`,
  `setReading`, saved at once with Undo; `#seriesEdit` (`editPageHref`), `#toggleAdd`; `#seriesLinks`; `#seriesNote` when no number is missing), then `tracklist`: a row a book (`trackRow`, `li.track`:
  number, small cover, title, `trackText` (length and dates listened, or "Listening now, 57%" on `.track.on` with its `.live` dot), a check once listened), a dashed `li.track.gap` (`gapRow`)
  for each number `CATALOG.missing` names, the first with the series' note, box sets after under their heading; Standalone's without numbers, each naming its authors. `#showCovers` at its end.
- `book.js` (`book.html`): a book's page (`#book=<id>`, `BOOK_FILTER`; `bookDetails`, with the other books of its box set
  loaded), a record's sleeve (`article.sleeve`): its cover (`.sleeveCover`, the view transition's), `.kick` (`seriesLine`), `h1.bookTitle`, `.byline`, genre pills, `facts` (length, editions, how often listened and when last, first released),
  `bookActions`: + Start listening (`.startReading`), + Listened today (`.readToday`), Edit (a link to `edit.html#book=<id>`, `editPageHref(id, 'book')`) and More (`details.moreMenu`) with Merge (`.merge`: searches for the other book, `findMergeBooks`, and links to `tidy.html#merge=<id>,<id>`);
  while listening, `listening.js`'s `readingNow` (the on-air card: `.scrub` and `.times` when its length is known; `#readingAt`, Save place, Finished today, Stop listening, with Undo);
  `.liner`: `credits` (Written, Narrated, Published by, Set in with `placeLink`), `listened` (`ol.hist`, newest first, now on top) and `elsewhere` (`catalogChip`s); its links; `boxSetBooks` (a box set's books as cards);
  and `editionsTable` (`table.edTable`, a row an edition, each cell's `data-label`, which a phone shows beside the value as it stacks the table).
  An address from when it added books (`#add...`) goes to `edit.html#add...` (`movedAddress`, `location.replace`).
- `edit.js` (`edit.html#series=<id>`, the Workbench, `docs/editing-series.md`; what it edits is `EDITING`, an `Editing` told apart by its `kind`, with the ids that kind has: `#author=<id>` (or a name), every book by an author, with
  each book's series and number among its fields and no series panel; `#book=<id>` (or a title), one book, and `#add` (with `&series=<id>` or `&author=<name>`, `loadNew`),
  a new book, `oneBook()`: no rail and no series panel but, above the book's, `#bookPanel` with _Fill in from another catalog_ (`fillFromCatalog`, with `CatalogLookup.fill`: gaps only; it loads
  `CatalogLookup` and `CatalogConnectors` with `import()`, errors in `#bookFormError`), and at the end `#bookRemove`, Remove book (`removeBook`, pressed twice, `#bookRemoveNote`; it excludes the book and opens its series' page or the Library's books);
  a book is compared by its series, else its first author (`comparedPart`), without the new books (`newCards`); a new book with none, and Save adds it (`saveNew`) and opens its page;
  `+ Add a book` on Home, the Library and a series' page links there): a series and its books on one page. The bar on top, `header.wtop#workTop` (sticky; a phone's scrolls away but for
  its pill): `#discardBtn`, `h1#subtitle` ("Editing {name}", per kind: `loadSeries`… and `nothingToEdit` for an address that names nothing), `#catalogPanel` (the catalog ticks `#catalogPicks`, each a `label.askPick`
  with its hidden checkbox `catalog-<key>`, its `catalogIcon`, `.askName` and `.editWhy`, its tooltip why one can't be asked; `#askBtn`) and the change pill `#saveBar.cpill` (`#changeCount`, `.has` with changes, `#reviewBtn`; fixed above a phone's
  tab bar); under it `#catalogNotes`, one line (how many catalogs can't be asked, `noteCantAsk`, the reasons behind `details#catalogWhy`, none when all can be; then the run's notes). Then `#workbench` (`.withRail`): the rail `nav#editRail` (`#railList`, `drawRail` from `ENTRIES`, the `RailEntry`s:
  Series details (`series`), `li.rh#bookCount`, each book (`book-<id>`, `bookEntry`: its `railCover`, title, number) and each book the catalogs found (`fresh-<n>`/`missing-<n>`, `li.rl.ghost` with its tick `<key>-tick`,
  doing what the panel's `<key>-add` does: `pickFresh`, `pickMissing`/`unpickMissing`), `#railAdd` (+ Add a book, `addBookHref`, refused while there are changes, `addBookClick`) and _From the catalogs_ (`catalogs`, when there are ids to keep or books to send);
  `button#rail-<key>`, `aria-current`; `markRail` (from `showChangeCount`) dots one changed (`li.changed`) or with a field that can't be read (`li.err`, `aria-invalid` on the field), `bookMarks`' `.railFinds` the catalogs that
  have something for a book), on a narrow window (860px and less) `select#railPicker` with `#railPickerAdd` in its place; and `#workPanels`, the panels, each a `.wPanel` with its `data-entry`, all on the page and
  all but `PICKED`'s hidden (`pick(key)`, `applyPick`; one book's shows them all): `#seriesPanel` (the series' fields: name, total, status, your listening, note, ids, links; Open its page; Remove series),
  each book's `section.editBook#book-<i>` (`bookCard`: `.wh` with `#book-<i>-title`, `bookLine`, Open its page; `#book-<i>-error`; sections (`panelSection`, `BOOK_SECTIONS`) Book, Listening, In other catalogs (the id fields
  collapsed: `id-fields.js`'s `showFilledIds` and `idMenu` over `IDS_SHOWN`, `SERIES_IDS_SHOWN` for the series; `catalogLinks`; `catalogFinds`), Links and Editions) and an edition card each, closed at first (`editionName` tells it apart:
  its description, else narrators, else ids; its ids those it has and Another id behind `+ Add an id`, `book-<i>-ed-<j>-add-id`), whose inputs are `Edition.fields()` keys, the new books' (`.editNew`, a new book's form inside once ticked) and `#foundPanel` (`#catalogFound`); Merge with…, Split, Remove edition (with "Don't let imports
  add it again", `EXCLUDE`) and Use as the book's title (`useEditionTitle`, `Book.useTitle`) change the book's copy (`DRAFTS`, `Draft`). + Listened today
  under Listened (`readTodayButton`); a book's address in the field of a catalog that can be asked for its id (Hardcover) is looked up (`readBookIds`, `lookupBookId`, `BOOK_LOOKUPS`, which Review & save awaits). A field is read on change (`readBookFields`, `readEditionFields`,
  `Edition.fromFields`); one that can't be read is named and changes nothing. Review & save lists the changes (`changes`, `bookChanges`) in `dialog#reviewPanel`, opened with `showModal()` (`setReviewing`; `#workTop` and `#workbench` `inert` too; Back, Esc and a click
  beside it close it), and a field that can't be read is shown instead (`showProblem`: its panel picked, its edition's card opened, the field scrolled to) and Save `saveBook`s each changed book, adds `EXCLUDE`, then renames the series and saves its info,
  and goes back to the series' (author's, book's) page with what it saved, and the names new to the catalog (`newEntries`), in its status line (`openWithStatus` in `store.js`, sessionStorage `audiobook-catalog-status`); Discard goes back too.
  The other catalogs: on open `showCatalogPicks` draws the ticks only, asking nothing (so a small edit doesn't wait); _Ask the catalogs_ (`askBtn`, then _Ask again_) runs `askCatalogs` (`ASKING`, which tests await; `bootAsked` presses it), which loads `edit-catalogs.js` with `import()` (only it loads the connectors) and,
  holding the whole catalog, `runCatalogs(kind, name, ids)` compares every `CatalogConnectors.SYNCS` whose `PARTS` has the kind, can be asked
  (`cantAsk`) and isn't unticked (`catalogChoices`, `setSkipped`, localStorage `audiobook-catalog-edit-skip`), giving a `CatalogRun` (`RUN`: `review`, a
  `BookReview`; `take`, `idsFor`, `addFresh`, `keepInfoIds`). Each catalog is shown with its icon (`id-fields.js`'s `catalogIcon`, its favicon). The page shows each catalog's values under the field they fill (`choiceChips`, buttons
  `<field>-pick-<n>`, each its catalogs' icons, `.editChipText` and `.editChipUse`, Use or In use, `markChips`), links (`catalogLinks`), what to Take (`offersFor`: each catalog's book of yours taken in (`CatalogRun.take`), else the ids it found; split into the book's own part, `catalogFinds`, `book-<i>-take-<source>-<at|ids>`,
  each edition's on its card, `editionFinds`, `book-<i>-ed-<j>-take-…`, with `editionMarks` on its summary (and its `notAudioOf` notes), and the editions none of yours are, `newEditionOffers`), excluded editions behind a `<details>`, and among the books, in series order (`bookOrder`, yours by where they were when the page opened), the new ones (`newCards`,
  `FRESH_PICKS`; and the books a catalog only lists in the series, `ShelfComparison.missing` (`MissingBook`, with the book when the comparison read it, else its id, read by the sync's `missingBook` only once ticked, `MISSING_PICKS`, `CatalogRun.missingBook`/`addMissing`)) and the series' and people's ids (`INFO_PICKS`), which Save adds; and the books to send to your shelves there (`CatalogRun.sendOffers`, each catalog's `plan`; ticked in `SEND_PICKS`, `send-<source>-<add|reads>-<at>`, unticked at first), which Save sends once the catalog is kept (`CatalogRun.send`, the banner and the browser asking before leaving meanwhile). Nothing else is sent to a catalog.
- `import.js` (`import.html`, _Import & sync_; shows the book count until an action calls `withWholeCatalog`): three tiles on top, `.statusTiles`, each a state with its one action:
  _Last backup_ (`#backupTile`, `showBackupTile`, amber `.due` when `needsBackup`, `#tileExportBtn`), _Synced_ (`#syncTile`, `showSyncTile`: when this browser last synced in `agoText`, `#tileSyncBtn` Sync now,
  else `#tileSyncSetup`, Set up sync, a link to `#syncPanel`, without a server or passphrase) and _Your server_ (`#serverTile`, `showServerTile`: `SERVER_STATE`, a `ServerState`, _Not checked_ until
  `checkServer` asks it, as the page asks nothing on open; a link to `#serverPanel`). Then _Catalogs_: it knows the catalogs only through `CatalogConnectors` and
  their cards by prefix (`section.catalogCard#<CATALOG>Panel`, `<CATALOG>ImportBtn`, `<CATALOG>ExportBtn`; the cards are written by `make pages` from `CatalogConnectors.panels()`, the classes' `PANEL_TITLE`/`PANEL_NOTE`/`SITES` and a `summary` line, which `build.mjs` hands `templates/pages/import.liquid`: `<CATALOG>CompareBtn` (only for `EVERY_BOOK` syncs),
  `<CATALOG>Mark` (`catalogIcon`), `<CATALOG>State` (`showCatalogState`: needs your server, needs your key, or the key saved, `.ok`/`.due`, in place of the summary),
  `<CATALOG>Key`/`KeySave`/`KeyRemove`/`KeyState` in `<CATALOG>KeyRow`, shown while the key is needed or behind `<CATALOG>KeyEdit` (Add key, Change token; `showKeyField`), `showKey`/`saveKeyOf`; every note behind `details.more`).
  Then _Backups and devices_: `#backupPanel`, `#serverPanel`, `#syncPanel`, `#setupPanel` (`.panel.ioPanel`). The comparison an export file's import (`compareExport`), or a shelf sync's Compare
  (`compareShelfSync(Sync)`, the whole catalog; a series or an author is compared on its Edit page, and the old addresses of their comparison here,
  `#hardcover-series=<id>`/`#audiobookdb-author=<id>`/`#all-series=<id>`, go there, `movedCompareAddress`), opens (`PENDING_COMPARE`, with `online` for a shelf sync, its ticks in
  `picks`; `drawCompare`, `shelfSections`; Apply runs `Comparison.apply` on a copy, then for a shelf sync saves and `push`es the ticked part of the plan, `applyShelfSync`, whose result shows at the Apply step),
  full screen (`showPreview`, `compare-sheet.js`; `forgetPending` when it closes, `closeImportPreview`),
  file exports (`exportFile`), Export / Restore (`Backup.readFiles`) / Merge of backups (previewed in the sheet, `#mergePrefer`),
  and _Sync between devices_ (`runSync(prefer)`, `showSync`, `saveSyncPassphrase`, `showSyncChoice` for what both changed or a catalog made apart),
  and _Set up another device_ (`showSetupPicks`, the saved settings ticked; `setupLink` (this page's address, or the server's on `make serve`); `showSetupCode`,
  hidden after `SETUP_SHOWN_MS`; the device that opens the link: `takeSettingsFromAddress` clears the address at once and shows `#setupReceived`,
  `saveReceivedSettings` only on its Save).
  Audible's catalog doesn't allow browser requests, so imports don't look series up on Audible (only the Edit page does, through the catalog proxy).
- `sync.js` (imported only by `import.js`): _Sync between devices_ itself. `syncCatalog(prefer)`: reads the server's copy (`fetchFromServer('sync')`, its answer by `syncAnswer`), `CatalogSync.combine` with what this browser last synced (`store.js`'s `syncedCopies`, meta `sync`), saves (`takeInSynced`), then sends the next copy over the revision read, again on a 409;
  the passphrase in localStorage `audiobook-catalog-sync-passphrase`, read and written only here (`savedPassphrase`, `savePassphrase`, '' removing it), `lastSync`, `SyncOutcome`.
- `credit-kinds.js`: `CREDIT_KINDS`, what differs between authors, narrators and publishers on their tabs of People and pages
  (`infoKey`, `hashKey`, `list` (their tab, `people.html#authors`), `page`, `too` ("Narrates too"), labels, `texts`: the sentences that name the kind, as `spell()` templates, `href`), and `avatar(name, cls)` (a `span.avatar` of `Cover.monogram`, `--avatar-bg`/`--avatar-fg`, `aria-hidden`).
- `credit.js` (`author.html`, `narrator.html`, `publisher.html`, started by `author.js`/`narrator.js`/`publisher.js` with
  `startCreditPage(kind)`; the nav marks People): one's page (`#a=<id>`, `#n=<id>`, `#p=<id>`; loads their books by their credits; without an
  address it goes to their tab of People): a header `#personHead` (`#personAvatar` with their `avatar`, `#pageTitle`, `#subtitle`, `#personRoles` (`ROLES`, the same name's other kinds, `loadRoles`, each a pill linking to that page), `#personBio`, `#personLinks` (their site and other links), `#personCatalogs` (their ids as `catalogChip`s),
  `#creditEditBtn` (Edit, which opens the form `#creditForm` under it) and `#creditBooksEdit` (an author's _Edit their books_, `editPageHref(id, 'author')`), `renderHeader`) from `CATALOG.authors` (`.narrators`, `.publishers`, by id); then `#creditBody`, their series and
  titles from the books (`CATALOG.works`, as `bookTile`s with `byLine` and `listenedLine`); the form (its Name renames them on every book, `renameEntry`, and a name the catalog has joins them on a second Save; Remove author/narrator/publisher). Names on the catalog's book
  cards link here (`creditPageHref`).
- `compare-sheet.js`: the full-screen comparison (a phone's; a laptop's is a centered sheet as tall as what it compares, up to the window's height, its body scrolling), `templates/compare-sheet.liquid` (`{% render 'compare-sheet', merge: true %}` adds Merge's `#mergePrefer`), a modal `dialog#importPreview.compareSheet`
  (focus kept in it, Esc closes it; the title `#importPreviewTitle` takes the focus, `autofocus`): the step line `#compareSteps` (`showStep`, a `SheetStep`: `pick`, `review`, `apply`; `aria-current="step"`, the ones before `.done`),
  the catalog's mark `#importPreviewMark`, the body `#importPreviewBody`, `#importConfirm` and `#importCancel` at its sticky foot and `#importClose` on top: `openSheet(title, body, confirm, {step, catalog})`,
  `showSheetButtons` (only Close when there is nothing to confirm), `closeSheet`, `whenSheetCloses(closed)` (Cancel, close, Esc: a dialog's `close`, not when it was opened again meanwhile). Import & sync and Tidy up's Box sets open it.
- `tidy.js` (`tidy.html`, _Tidy up_; holds the whole catalog, `{whole: true}`, and draws it all again after each change here or in another tab, `render`): the summary `#tidySummary`,
  a `li.tidyRow#tidy-<key>` each with its count (`.tidyCount` `.accent`/`.error`/`.ok`/`.plain`; a check for nothing to do), what it is and what to do (a link to its section, or Box sets' Preview):
  `duplicates`, `boxsets`, `check`, `excluded`; `#subtitle` how many things to look at. Then its sections, `section.tidySection` `#duplicates`, `#boxsets`, `#check`, `#excluded`, `#gaps`
  (`SECTIONS`; an address naming one scrolls to it, `showSection`, `#merge=` to `#duplicates`, `#excluded` opening its list):
  - `tidy-duplicates.js`: duplicate groups and merging (joining editions that don't conflict, `Edition.joinable`), and books whose editions look like one (`splitEditions`); each book's box shows its cover.
    `#dupSummary`, `#dupBody`; `startDuplicates(changed)` (the pair in `#merge=<id>,<id>`, `DUP_MANUAL`), `refreshDuplicates`, `DUP_GROUPS`, `DUP_PICKS`, `DUP_FOUND`, `SPLIT`, `mergeGroup`, `keepApart`, `joinBookEditions`, `keepEditionsApart`.
  - `tidy-checks.js` (`startChecks(changed)`): Check (`drawCheck`, `Validator.check` on open and with `#checkBtn`, into `#checkBody`: the counts, `.checkGroup.errors`, `.checkGroup.warnings`; `CHECKED` for the summary),
    Box sets (`boxSetsToAdd`, `#boxSetsState`; `#boxSetsBtn` `previewBoxSets` in the sheet, `Merger.boxSets` on a copy, applied by `#importConfirm`), Excluded (`#exclusionsBtn` Show/Hide, `aria-expanded`, `exclusionsShown`; `showExclusions` into `#exclusionsList`, Remove with Undo).
  - `tidy-gaps.js` (_Gaps_, changes nothing; `drawGaps` into `#statsBody`): how complete the catalog is, from `CatalogStats`
    (`modules/catalog-stats.js`): `sections()` (per kind, `KINDS`, the entries lacking each value, a row's `label` saying what has it, "With genres": an external id, editions, genres, a place, date
    listened, an edition's ASIN, ISBN, narrators, publisher, release date, length, description, a series' total and status, a person's bio;
    a box set's edition once), each value a bar (`details.gapRow#stat-<kind>-<key>`: `.gapLabel`, `.gapTrack` filled to the share, `.gapShare`, `percent`; `.gapDone` when every one has it), and `byCatalog()` (how many of each kind have an id in each `ExternalCatalog.GROUPS`; `#statCatalogs` in a box that scrolls). A line opens to
    the first `LISTED` (100) entries, linked to where they are filled in: a book's (an edition's) and a series' Edit page, a person's or place's page.
- Places (a book's setting: where its story takes place): `places.js` (`places.html`, _Places_): every place as nested cards (those part of none outermost, `ul.placeCards.top`, a card with places within a whole row and its places within side by side inside it), from the places records alone (`LIST`, `place-tree.js`'s `readPlaces`), searched by name (`#q`, the cards found with what each is in, `.placeCards.found`); _+ Add a place_ (`#addPlace`) opens `place.html#new`. `place-tree.js`: `PlaceTree` (`roots`, `booksWithin`, `placesWithin`, `countText`, `card` (`li.placeCard`: `.placeCardHead` with `a.placeName`, `.placeMeta` with `.placeBooks` and `.placesWithin`, `.placeNote`, then the cards within, `ul.placeCards.inner`), `draw`: a place part of several shows under each, the places within it only under the first).
- `place.js` (`place.html#place=<id>`, a name works too; `#new` a new place's form, `#new=<id>` one within that place, `NEW_IN`; Save refuses a name the catalog has): its breadcrumb (`nav.crumbs#crumb`, `#crumbList`: Places, what it is within by the first place each is part of, `placePath`, each a link, then itself, `showCrumbs`), what it is part of and within, its creators and rights holder (`.placeFacts`), Edit and _+ Add a place within it_, the places within it as cards (`PlaceTree.draw`, under `#withinHead`), the books set there and in each place within it as `listTile`s (under `#booksHead`; loaded by the books' `placeIds` index), and its form (Name renames it on every book and place, joining another on a second Save; Part of refuses a circle, `placeCircle`; Remove place). The book page lists a book's places with what each is within (`placeLink`), and the Edit page's book cards have a Places field (`pl`, a combo box over `FORM_NAMES.place`, parted by commas as publishers are, `splitPlaces`).
- `insights.js` (`insights.html`, _Insights_; holds none of the catalog, changes nothing): your listening, `CatalogStats.readListening` (`modules/catalog-stats.js`, a `Listening`): from the
  `byLastRead` index's books and their editions alone (`readListened`: each a `Listened`, its dates and `Book.oneLength`), `listens` (every date listened counts, a partial one in its year; `all`, `years` from the first to the last or this year, every year between, `thisYear`, each a `YearListens` with the minutes where the length is known and `unknown`, the listens left out of them);
  and from the indexes' keys alone the books listened to (every book but box sets, the `bySeries` keys' `isCollection`, and first listens, `readYears`' `reading` without a date), `tally`'d by narrator and author (the credits' keys, the people's `kindName` keys) and genre (the `genres` keys), most first (`Tally`, a person's `id` for their page).
  The page (`render`): `#subtitle`, `.figures` (`#figListens`, `#figHours`, `#figYear`, each `.figValue` and `.figAbout` lines), `yearBars` (`ol.yearBars#listensYears` and `#hoursYears` when an hour is known: a `li.yearBar` a year, newest first and shown at the row's right end (`row-reverse`), `.now` this year in the accent, `.visuallyHidden` its value in words, `.barValue`, `.barArea` with `.barFill` as tall as its share, `.barYear`), and `tops` (`.tops` of `#top-narrators`, `#top-authors`, `#top-genres`: the first `TOP` (8) as `ol.barList` of `li.barRow`, `a.barName` (the person's page, or the Library's books of the genre), `.barTrack`, `.barCount`). An empty catalog, and one without a date listened, say so with what to do. `hoursText` (`dom.js`) words its hours.
- `server/`: the optional server (`docs/server.md`), two unrelated jobs in modules of their own, behind one gate. `worker.ts` (the Cloudflare Worker,
  `wrangler.toml`): `handle(request, env, deps)` answers only `ALLOWED_ORIGINS`, only with the `SERVER_KEY` secret (`X-Server-Key`; `PROXY_KEY` and
  `X-Proxy-Key`, the names from when it was only the proxy, still read), `/ping` (`{ok, proxy, sync}`), and routes `/sync` to `sync.ts` and `/proxy/...`
  to `proxy.ts` (catalogs at the root too, for pages from before). `proxy.ts` (`handleProxy`), for the catalogs whose APIs send no CORS headers: routes
  name a catalog (`CATALOGS`: `audiobookdb`, `audible/<site>` (only `catalog/...`), `bookbrainz`, `isfdb`), never an address (`upstreamUrl(path, search)`);
  GET only; no cookies or other headers either way; answers found cached a day. A route's `keyed` paths (AudiobookDB's `auth/session`, your shelves,
  and POST of a book to a shelf, `keyedPath`) take your account key from `X-Catalog-Key` (`CATALOG_KEY_HEADER`) as the route's `keyHeader`, are never
  cached, and are the only POSTs; the key sent elsewhere is refused (400), never stored. Hardcover never goes through it. `sync.ts` (`handleSync`): the
  one copy of the catalog the pages sync, encrypted by them, in a D1 database (`D1Database`, bound as `SYNC_DB`; `SYNC_SQL`, plain SQLite: one row,
  replaced only over the revision the page read, else 409; at most `MAX_SYNC`; 501 without one). `responses.ts`: `jsonResponse`, `corsHeaders`.
  `serve.mjs` (`make serve`, Node built-ins only): `public/`'s files first, as Cloudflare's static assets, then `handle` (`startServer`, `publicFile`,
  `memoryCache` for the proxy's cache), with `SYNC_DB` a SQLite file through `sqliteD1` (`sqlite-d1.ts`, node:sqlite seen as D1) and the key in
  `.dev.vars` (`readDevVars`; made and printed when missing). `deploy.mjs` (`make deploy-server`; takes the D1 id from an earlier `wrangler.deploy.toml`, `keptId`, else looks it up by name; `.github/workflows/server.yml` runs it on pushes to
  `main` when the repository has `CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID`). The Worker serves `public/` too (`[assets]` in `wrangler.toml`,
  answered before `worker.ts` runs, as `serve.mjs` does; `html_handling = "none"`, as Chrome refuses the service worker a redirected page, so `handle` answers `/` with `ASSETS`' `index.html`,
  and `sw.js` copies any redirected answer, `unredirected`), and lets in its own origin beside `ALLOWED_ORIGINS`. `handle` takes the fetch and cache so the tests run it
  in Node. The `.ts` files aren't compiled: Wrangler and Node (22.18 on) strip their types and run them, so they import each other as `./proxy.ts` and use only erasable TypeScript (`tsconfig.server.json`: `allowImportingTsExtensions`, `erasableSyntaxOnly`, `noEmit`; `make typecheck` checks them); linted with service worker globals; deployed with `npx wrangler`, not a devDependency. `serve.mjs`, `deploy.mjs` and the tests import them by their `.ts` names.
- `tests/`: `node:test` suites (`*.test.ts`, ESM, TypeScript run as it is). They read the pages and run the modules as written and compiled in `public/`, so they run after `make pages` (`--enable-source-maps` makes a stack trace name the line in `src/`).
  - `catalog.test.ts`: unit tests of the classes in `modules/` (`Book.fromJSON` in, `JSON.stringify` out, so they compare stored shapes).
  - `service-worker.test.ts`: `sw.js` in a `vm` context with a fake network and `caches` (cache-first, versions, localhost), and `sw-app.js`'s files and hash.
  - `server.test.ts`: the Worker's `handle` with a fake catalog and cache (what it lets through and refuses), its sync on an in-memory SQLite (`sqliteD1`), and `make serve`'s server on a free port.
  - `app.smoke.*.test.ts` (`pages`: the shell, Search, the addresses, the Library, series and books; `storage`: keeping the catalog, imports, backups, the Edit page's series and Tidy up's duplicates; `catalogs`: installing, the other catalogs, your server and sync; `people`: People, Insights, places, spelling and what a page reads: files of their own so `node --test` runs them side by side; put a new test in the one its topic is in, and keep them about even, by how long they take), with what they share in `smoke.ts`
    (`boot`, the fake DOM and the helpers, exported; it keeps each module's text and V8 code cache across boots, and `idle()` waits only on the current test's pages): runs a page's real HTML and its modules (`boot({page})`) as `vm.SourceTextModule`s
    (hence `--experimental-vm-modules`) with a hand-rolled fake DOM (the page's `<head>` and `<body>` parsed into elements (`parseBody(html, 'head')`; a `<script>`'s text kept as it is), `document.documentElement` holding both; tests read
    what the page drew as `innerHTML`, written as a browser writes it, and setting `innerHTML` throws; a `<dialog>`'s `showModal()`/`close()` (`open` a property, `close` fired), a field's `select()` and `getBoundingClientRect()` (all zeros, as nothing is laid out); window events, keydown included, by `fire`), a fake localStorage (`boot`'s `files`
    seed the old localStorage catalog, by default from `sample/`, which the page moves to IndexedDB; `files: null` for none) and a fake
    IndexedDB (`tests/fake-indexeddb.ts`; pages booted with the same `storage` Map share it, like tabs, and their ids are `id-1`, ...;
    `await kept(storage)` is what is stored, once the saves are done; a page draws what it reads after its saves, so `await idle()`
    after a step that changes what is shown; `database.reads(store)` counts the records handed out; `get` leaves out `uid`, `withIds` keeps it; `boot()` boots the Library unless given a `page`, `bootBook(title)` a book's page, `bootSeries(name)` a series', `cards(html)` counts book cards and tiles, `sheet(els)` is the full-screen comparison's state (`{open, catalog, step}`), `listedTitles(html)` their titles, `seriesNames(html)` the Library's series cards, `tracks(html)` a tracklist's books, `listLayout(storage)` sets the Library to its list, `SETTING_FILES` a catalog with invented places, `PAGES`/`ALL_PAGES`/`MOVED_PAGES` the pages,
    `follow(hash)` follows a link to another place on the page, and `location.replaced` is where `location.replace` sent it). Tests reach what the
    modules export (`ctx.render()`, `get('CATALOG.books')`, `run(...)`), so export what a test needs; a module's
    own code sees only what it imports, so a missing import fails here. When you add elements or DOM APIs
    to the app, the fake DOM may need extending. The page must fetch nothing but Hardcover (`fakeHardcover`
    in `tests/fake-hardcover.ts`, built from Hardcover's published schema; the sandbox can't reach Hardcover), Open Library and Wikidata
    (`fakeCatalogs` in `tests/fake-catalogs.ts`, `boot`'s `catalogs`), and your server at a `*.workers.dev` address (`boot`'s `proxy`;
    the server tests put the real `handle` there; `fakeProxyCatalogs` answers its Audible and AudiobookDB routes, and `fakeAudiobookdb` (`audiobookdbState`) is AudiobookDB behind the real Worker, with your account and shelves).; covers are `<img>`s, which the fake DOM never loads.

## Data model (short form; full table in `docs/data-format.md`)

A backup (`Backup.write`, version 8) is the IndexedDB records: `{version: 8, books, editions, series, contributors, places, marks, exclusions}`, each store's
records by uid (the uid not repeated inside), without derived fields (`Backup.FIELDS` lists what is kept), references by uid, books in the catalog's order, exclusions a sorted list;
no credits or meta. `Backup.readRecords` checks every field's type (`SHAPES`, and `STORE_SHAPES` for a field whose name two stores use for different things: a series' `reading` is not a book's; a value that isn't what its field holds is refused, as a record can't keep it aside) and puts it together with `CatalogRecords.toCatalog`; a
later version adds a step from 8 (version 7 is 8 without series' `reading`; version 6 is 7 without books' `reading`; version 5 is 6 without places, read as it is; version 4 is 5 without `links`, read as it is; version 3's edition `publisherId` becomes `publisherIds`; version 2 is 3 without editions' `title`), and a version above `Backup.VERSION` throws `NewerBackup`. Version 1 (no `version`, still read, and what `Catalog.toJSON` writes for the Check
and the tests) is `{books, seriesInfo, authors, narrators, publishers, places, excluded, notDuplicates, ids}`. `books` is a list of titles with short keys `uid t a s sn g pl r cr ext links e` (the id it is stored under, title, list of authors, series,
series number as text, genres, places' names, dates listened, listening now (`{since, at}`), its own external ids (`{"hardcover": "77", "goodreads": "99"}`), web addresses of other pages about it, editions). Each edition in `e` has `uid t ext isbn n p d len desc links img`
(its stored id (a box set's copies share it), the title it was released under when not the book's (a box set's: the set's other title), its ids by external catalog, `{"audible.com": "B0…", "amazon.com": "B0…", "goodreads": "4242", "hardcover": "501"}`, one ISBN, list of narrators, list of publishers, release date,
length in minutes, free-text description, links to other pages about it, and its cover's key by catalog, `{"audiobookdb": "<the image's hash>"}`, filled in by Fill in and AudiobookDB's Compare (`AudiobookdbSync.addIds`), kept through the Edit page's edition fields, which show none) and must not be empty (a cover alone is empty). Entries keep only ids, never addresses: `ExternalCatalog` makes the link
from an id and reads the id out of a pasted address. An edition's `ext` names it
(`idKeys`, `"asin B0…"` for any site's ASIN; `ids('asin')` gives an ASIN of any site, and only another id under the same key disagrees) and matches books; the ISBN names an edition too (`conflictsWith`: another ISBN is another
edition) but never matches books. Editions with an ISBN list or an `hcb`, from before, are split and the
id lifted to the book on load (`Edition.splitIsbns`, `BackupV1.fixBooks`); the old keys `id`/`asin`/`gr`/`hc` on an edition and `hcb` on a book become `ext` (`BackupV1.fixEditionIds`, `fixBookIds`).
Audible imports' ASINs are the picked Audible site's (audible.com by default), Hardcover's and Goodreads' amazon.com's. A box set is one edition copied onto each of its titles, linked by the shared
identifier (`sameAs`), and also a book of its own numbered with its range (`"1-3"`). Books from before editions (with `id`/`gr`/`isbn`/`n` on the book) are
migrated on load by `BackupV1.fixBooks`, and so are authors and narrators written as one comma separated
string, and an edition's one publisher as text (`BackupV1.fixPeople`/`Text.splitNames`; a publisher's name is never split; `namesText` joins a list back for display). Matching and "Not duplicates"
keys use the first author (`Book.firstAuthor`/`firstName`). A missing `r` means the date listened is unknown, not that you never listened to it. `seriesInfo` maps a series
name (must equal `s` exactly) to `{total, status: "ongoing"|"complete", reading: "reading"|"waiting"|"paused"|"planned"|"finished"|"dropped", note, ext, links}` (each optional: a series may be kept by an id alone; an old `url` is moved, `Catalog.moveSeriesSites`). `authors` (optional;
missing means `{}`) maps an author's name (as in `a`) to `{bio, url, ext, links}` (ids by catalog, and other addresses; the old `audible`/`goodreads`/`hardcover`
addresses are read into `ext` by `Contributor.fixLinks`), and `narrators` and `publishers` (likewise optional) map a narrator's name (as in an edition's `n`) or
a publisher's (as in `p`) to the same; they travel like series info.
A series or person is an entry of its own once it has an id: it stays when no book names it any more (`assignIds` keeps its id,
the save keeps its record; a backup's `ids` carries it), and goes only by `Catalog.removeEntry` (Remove series/author/... in their
forms; it takes the name off every book, and refuses to leave a book without an author, `removeProblem`). The UI never says "info".
`ids` maps series, author, narrator and publisher names to their ids (`Catalog.nameIds`); a backup without ids gets new ones.
`places` maps a place's name to `{in, by, owner, note, ext, links}` (the places it is part of and its creators by name; records keep `parentIds` and `creatorIds`, authors' ids); a place is never part of itself or a place within it (Check).
IndexedDB (`CatalogRecords.STORES`, documented in `docs/data-format.md`): stores `books editions series contributors places credits marks exclusions meta`,
plain objects with descriptive fields, ids from `crypto.randomUUID()` that never change, references by id (a box set's edition is
one record with `bookIds`), derived fields (sort keys, counts, `credits`) rewritten on every save and never read back, and every
sorting index ending in the key so lists can be paged. There is no `extra`: a value a class keeps aside is not stored.
The database is version 7 (`CatalogDatabase.VERSION`; 7 added the `places` store and the books' `placeIds` index, records unchanged; `upgrade` adds and drops indexes to match `STORES`, and from versions 1 to 5
puts meta `reshape`, so the next page loads all of it, moves the series' sites and saves every record again with the derived fields this version reads (a person's `boxSetCount`) and editions' `publisherIds`); `toCatalog` still reads
version 1's records (ids under fields of their own) and an edition's one `publisherId` from before version 5 (`CatalogRecords.publisherIdsOf`), and `startPage` saves them again at once (`CatalogRecords.outdated`).
`excluded` lists ASINs, `ISBN 978…`, `Goodreads 12345`, `Hardcover 12345` or `Title | Author` entries that imports must never re-add, and `Edition <id>`
entries for one edition (its book still matches); code only adds to it (Restore and Merge add a backup's to it too), but for Tidy up's
_Excluded_ list, where you remove an entry (`Catalog.removeExclusion`). `notDuplicates` (pairs marked "Not duplicates" in
Tidy up's possible duplicates) is add-only too. Restore also reads the old `data/` files (`books.json`, `series-info.json`, `authors.json`, `narrators.json`, `publishers.json`,
`excluded.txt`, `not-duplicates.txt`) picked together (`Backup.readFiles`).

Invariants the code relies on:

- Imports only add books, and never overwrite a value except one the user ticked in the comparison (`Comparison.apply`). Matching order: any edition's external id (an ASIN on any site), then the book's Hardcover id, then first author + series + number
  (spelling-insensitive), then author + title (forgiving Audible's long titles, never mistaking a
  boxed set for book 1). A box set with a range and an id is kept as its own book and gives its edition to each title (`Merger`). A match may gain dates listened and editions: an incoming edition fills in the
  edition it shares an identifier with (and that edition's box-set copies), or the match's only
  unshared edition when nothing conflicts, else is added; existing values are never changed.
- Every text field goes through `Book.tidyJSON`; `Validator.validate` warns on untidy values.
- Imports, Merge and Box sets validate a copy first and change nothing when it has errors; previews never change anything
  until confirmed.
- Sending to Hardcover only adds to it (books on the Read shelf, reads), only what the user ticked; it never changes a
  status, rating or review or removes anything there. Comparing only reads it. The one exception is what you listen to
  (`ShelfSync.updateListening`): starting a book on its page or Home moves it to Currently Reading (AudiobookDB's Currently
  Listening), finishing it to Read with the date, once its Undo is gone, unless turned off on Import & sync.

## Privacy (hard rule)

The repo is public; the user's library is not.

- The catalog lives in the browser.
- Only `sample/` (the tests' demo data; the page never loads it) is committed, and it and every example in tests and docs must be **invented**
  (fictional titles, authors, series). Never use real books from the user's data in tests or docs. The README's screenshots (`docs/images/`:
  Home, the Library, a book's page and the Workbench, 1280 wide, light, quantized to 256 colors to keep them small) are of the demo catalog alone.

## Conventions

- Prettier's layout (above): tabs, also in JSON, semicolons, single quotes; leave the layout to it. Comments explain _why_ in plain sentences; a doc comment (`/** ... */`) on
  non-obvious functions, `@param name what it is` and `@returns` only to describe, never to type.
- Status messages and errors are short, plain English; anything that changes many books shows a preview first.
- Styles (`src/styles/`, above): every rule in a cascade layer, a page's own rules in `pages`; restyle through classes, so markup keeps its ids.
  Colors only by the tokens of `10-tokens.css`, each `light-dark(<light>, <dark>)`, so dark mode is the same rules (it follows the system's
  `color-scheme`; `:root[data-theme='light'|'dark']` picks one): `--bg`, `--surface`, `--surface-2`, `--card` (grounds), `--ink`, `--ink-2` (the faintest
  for text that is read), `--ink-3` (placeholders, decoration and large numerals only), `--line`, `--accent` (vermilion: the main action, the book
  listened to now; `--on-accent`, `--accent-text`), `--amber`, `--blue`, `--green`, `--slate`, `--error`. Colored text on a tint mixes its hue with ink,
  `color-mix(in oklab, var(--hue) 62%, var(--ink))` on `color-mix(in oklab, var(--hue) 15%, transparent)`. Never a class named `dark` or `light`.
  Type: `--font-display` (Archivo, 800 weight and `font-stretch` 84–92% for titles) and `--font-text` (Inter, everything read: 15px body, 14px
  UI, 13px meta, nothing below 12px; `tabular-nums` in columns of numbers); labels in sentence case, never tracked capitals. Shapes: `--radius-*`,
  `--shadow-1`/`--shadow-2`. Quiet surfaces and fine lines rather than boxes; 44px controls on a touch screen, 16px text in fields on a phone; motion
  off under `prefers-reduced-motion`. A file the stylesheet names with `url()` is in `public/` (relative to it).
- Pages draw with the DOM API, never HTML strings: `buildElement(tag, attrs, ...children)` from `store.js` makes an element
  (children are elements or text, always put in as text; an `on...` function in `attrs` is a listener), `fillElement(el, ...children)`
  replaces what an element holds, and `joined(items, ', ')` puts a separator between children. No `innerHTML`.
- An audiobook is listened to: every text a page shows (and the docs) says _listening_ where it means you taking in a
  book ("Listening now", "+ Start listening", "+ Listened today", "dates listened", a series' _Your listening_), never
  reading. The stored keys and values (`r`, `cr`, a series' `reading`), code names, element ids and hash parameters
  (`read=`, `reading=`) keep theirs, and so do another catalog's shelves and statuses ("Read shelf", "Currently
  Reading", `currently-reading`) and "reading" that means the app fetching ("Reading your Hardcover shelves").
- American spelling everywhere in code, comments and docs. Every text a page shows (status lines, previews, labels,
  buttons, titles set from code) goes through `spell()` from `dom.js`, which gives British spelling to a browser that
  prefers it (`prefersBritish`/`spelled`/`BRITISH_WORDS` in `modules/text.js`); the static HTML is respelled on load.
  Never respell data: a sentence holding a title, a name or other data is one template with `{markers}` and its
  values, `spell('Removed {title} from {books}.', {title, books: plural(n, 'book')})` (`spellParts` when a value is an
  element), never pieces joined around the value; a sentence that changes with a count or a choice is a whole template
  per case, so it can be put in another language. Per-kind sentences live with the kind (`CreditKind.texts`, the Edit
  page's `NEW_NOTES`). A module (DOM-free) hands the page its messages the same way, as a `Phrase` from `modules/text.js`
  (`{template, values}`, `Text.phrase('{title}: not added', {title})`; a value may be a Phrase of its own, a count
  `Text.counted(n, 'book')`, a list `Text.joinPhrases`), and throws `PhraseError` for an error the page shows: Check's
  messages (labeled, `Validator.labelOf`/`unlabeled`), what a comparison gains, a sync's summary, steps and notes, the
  backups' and lookups' errors, an `EntryAnswer`'s `about`. The page spells it, `spell(phrase)` or as a value (`{error: Text.errorPhrase(e)}`), and
  never joins phrases as text; the tests read one in English with `Text.filled(phrase, false)`. A module's fixed text
  with no data in it (`KEY_HELP`, `FOUND`, a field's label) stays a string, spelled whole.
- The catalog is stored as compact `JSON.stringify` output (backups are indented for reading).
- Every function has its parameters' types (and its return type where it isn't plain), a variable that starts empty its type
  (`const out: string[] = []`), and `make typecheck` passes; a cast (`value as X`) only where the code knows more than the checker, with
  the reason when it isn't plain. No `@ts-ignore`. `catch` gets `unknown`: `errorText(exc)` gives its message.
- Behavior changes need a test in the matching suite, and a docs update when user-visible
  (`docs/` documents every workflow; keep the README to the essentials).
- Commit messages: a short imperative summary of the user-visible change
  (e.g. "Exclude removed books from imports, and carry exclusions in exports").
