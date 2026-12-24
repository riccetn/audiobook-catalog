# Audiobook catalog

A personal audiobook library, merged from Audible, Goodreads and Hardcover exports, grouped by series
and searchable by title, author, series and genre. The app is plain pages (_Home_, the _Library_ of series and books,
_People_, _Places_, _Insights_, _Tidy up_ and _Import & sync_) with a script each and one stylesheet, served from `public/` with its
fonts and icons. Everything runs in the browser,
and the catalog is kept in the browser's IndexedDB. The app needs no server (an optional one of your own, `server/`, asks the
catalogs that don't answer web pages and syncs your devices). The build (`npm run pages`) compiles the TypeScript in `src/`
into `public/`, writes the pages' HTML from [Liquid](https://liquidjs.com/) templates, so they share their head and sidebar,
and combines the [shared UI](docs/development.md#styles) with the catalog styles in `src/styles/`.

- TypeScript compiled with `tsc` and source maps. The fonts, theme switch and controls come from the same
  `@riccetn/shared-ui` package as Calendar. Both the UI and the QR code library are served locally.
- Supported Node releases are 22.23+, 24.22+, and 26.12+ within those major versions. CI uses Node 24.

```sh
git clone <this repo> && cd audiobook-catalog
npm install           # once: Liquid, TypeScript, ESLint and TypeDoc
npm run pages         # compile src/ and write the pages into public/ (test and serve do it first)
npm run test          # all tests, including a browser smoke test
npm run typecheck     # check the types (TypeScript) without compiling
npm run lint          # look for likely mistakes (ESLint, typescript-eslint)
npm run format        # format files with Prettier
npm run format-check  # check formatting without changing files
npm run check         # test, typecheck, lint and the format check
npm run docs          # the API documentation (TypeDoc) in api-docs/out/; published at <site>/api/ beside the app
npm run clean         # delete what npm run pages and npm run docs wrote
npm run serve         # the app at http://localhost:8000/, with your server (catalog proxy and sync) beside it
npm run               # list all scripts
```

![Home: the book you are listening to, with where you are in it, the next book of a series, a missing one, and what you finished last](docs/images/home.png)

## Start your own catalog

The first time the app opens in a browser, the catalog is empty, and _Home_ offers three ways in (_Start your
catalog_): bring in your library from another catalog, restore a backup or sync another device's, or add a book. All
of them are on _Import & sync_:
import an [Audible](docs/audible.md), [Goodreads](docs/goodreads.md), [Hardcover](docs/hardcover.md) or
[AudiobookDB](docs/audiobookdb.md) library, restore a backup, or add books by hand with **+ Add a book**, whose form can fill itself in from a book's
page on Open Library, Wikidata or Hardcover, or its ISBN.

## Using it

- The sidebar lists the pages (on a narrower window it is a column of icons; on a phone a tab bar at the bottom whose
  **More** holds the rest). **Search** (`/` or Ctrl K) finds a book, series, person or place from any page; the
  sidebar's foot says how old your last backup is and switches between the system's theme, light and dark
  ([Everyday workflows](docs/workflows.md)).
- _Home_ opens the app on the book you are listening to, its place on a bar with **Save place**, **Finished today** and
  **Stop listening** at hand; under it the next book of each series you are listening to, the books missing from the
  series you listen to or wait on, and what you finished last. Starting and finishing a book puts it on your shelves on
  Hardcover and AudiobookDB too, when your key for them is saved.
- _Library_ holds everything, as series or as books: the series as cards (their covers fanned out on their colors, a
  mark per number, dotted where you lack one, where you are with each), each opening its page with its books as a
  tracklist; the books as a grid of covers or a list, searched, filtered and sorted. A book's title opens its own
  page, laid out like a record's sleeve, with everything about it and its **Edit** and **Merge**. Every book has a
  cover drawn in its series' colors, and the cover another catalog has, when it has one.

  ![The Library's series as cards, each its covers fanned out on its colors with a mark per number](docs/images/library.png)
  ![A book's page, laid out like a record's sleeve, while you listen to it](docs/images/book.png)

- **Edit** opens the _Workbench_: a series and its books (or one book, or an author's) in one place, the books in a
  list beside the fields of the one picked, with what the other catalogs have for each under the field it fills,
  saved only after **Review & save** ([Editing books and series](docs/editing-series.md)).

  ![The Workbench: a series' books beside the fields of the one picked](docs/images/workbench.png)

- _People_ lists the authors, narrators and publishers, a tab each; everyone has a page with their monogram, a short
  bio, their website, their ids in other catalogs and their books by series ([Authors](docs/authors.md),
  [Narrators and publishers](docs/narrators-publishers.md)).
- _Places_ keeps where each story takes place: worlds (Earth, or invented ones with their authors and rights
  holders) and the places within them, as cards within cards, so a book set in a city is set in its country and
  world too ([Places](docs/places.md)).
- _Insights_ sums up your listening: how many listens have a date and the hours they took (where the length is
  known), both per year as bars, this year's, and the narrators, authors and genres you listened to most. _Home_ says
  this year's in one line.
- _Tidy up_ keeps the catalog in order on one page: the books entered twice to merge, box set editions to move to their collections,
  what **Check** finds, the list of what imports skip, and _Gaps_, how complete the catalog is (what lacks an external
  id, a length, a release date, ...); the nav's badge counts the possible duplicates.
- _Import & sync_ says at its top how old your last backup is, when you last synced and whether your server answers;
  under it a card per catalog imports its CSV or compares your shelves there (each comparison opens over the page, to
  tick what to take), then backups (Export, Restore, Merge), your server, syncing devices and setting up another one.
- Every edit is saved in the browser as you make it. Each browser (and each phone) keeps its own
  catalog, so **Export** a backup now and then: it is the only copy outside the browser.
- The pages speak British English ("catalogue") when your browser's first English language is a British
  one (en-GB, en-AU, en-IE, ...), and American English otherwise.

## Documentation

- [Everyday workflows](docs/workflows.md): Home, the Library, Insights, Search, editing, series info, where you are with a series, missing books, removing and merging
- [Editing books and series](docs/editing-series.md): the Workbench, for a book, a new book, or a series' or an author's books, with what the other catalogs have for them, filling a book in from a catalog, and merging, splitting and removing editions;
  a book's details, ISBNs, dates listened, the book you are listening to now and where you are in it, links to other pages about a book, an edition or a series
- [Authors](docs/authors.md): author pages with a bio, links, and their series and titles
- [Narrators and publishers](docs/narrators-publishers.md): a page for each narrator and publisher with a bio, links, and their series and titles
- [Places](docs/places.md): where stories take place, worlds and the places within them
- [Data format](docs/data-format.md): books, editions, box sets, series info, author, narrator and publisher info, places, tidy names
  and known data quirks
- [Audible](docs/audible.md): importing your Audible library
- [Goodreads](docs/goodreads.md): importing from and exporting to Goodreads
- [Hardcover](docs/hardcover.md): comparing with your Hardcover shelves, and putting books and dates listened on them
- [AudiobookDB](docs/audiobookdb.md): finding your books on AudiobookDB, comparing with your shelves there, and putting books on them
- [Your server](docs/server.md): an optional Cloudflare Worker of your own (or `npm run serve`) for the catalogs that don't answer web pages,
  which can also sync your devices
- [Merge a backup from another device](docs/backups.md): combining two catalogs that both changed
- [How imports avoid clobbering your edits](docs/imports.md): the comparison an import shows, comparing a series or an author with several catalogs at once, and how imported books are matched and merged
- [Running the app and keeping your catalog](docs/saving.md): serving the pages, browser storage, backups
- [On your phone](docs/phone.md): installing the app
- [Development](docs/development.md): file layout, tests, type checking and the API documentation

## Privacy

This repository is meant to be public, and your catalog never enters it: it lives in your browser.

- The demo data in `sample/` (used by the tests) and every example in the tests and docs are invented.
- Book covers are loaded from Amazon and Open Library by the books' ASINs and ISBNs; untick _Covers from other
  catalogs_ to ask neither (every book keeps its drawn cover).
- **Nothing backs up your catalog but you.** Clearing the site's data in the browser deletes it, so keep
  the backups you **Export** somewhere safe.

If you ever commit personal data by mistake, deleting it in a later commit is not enough: it stays
in history. Rewrite the history (or start the repository afresh) before pushing.
