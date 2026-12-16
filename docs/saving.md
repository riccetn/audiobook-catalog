# Running the app and keeping your catalog

The pages are ES modules, which browsers won't load from a page opened straight from disk (`file://`),
so serve the `public/` folder, which holds the whole app and nothing else: `npm run serve` (on http://localhost:8000/,
listening on 127.0.0.1 only, with [your server](server.md) beside the pages), any other static web server pointed at
`public/` once `npm run pages` has written its pages from `templates/`, or GitHub Pages ([On your phone](phone.md)). Apart
from your server's catalog proxy and sync, which are optional, nothing on the server takes part: the pages never ask it
for anything but themselves, and the rest of the repository (`data/`, `docs/`, `templates/`, `tests/`) is never
served.

## Where the catalog lives

The catalog (books, series info, author, narrator and publisher info, the list of books imports skip and
the "Not duplicates" marks) is kept in the browser's IndexedDB, in a database called `audiobook-catalog`,
as a record per book, edition, series and person ([How the browser keeps it](data-format.md#how-the-browser-keeps-it)).
Every edit, import, Restore and Merge is saved there at once, and a save writes only what changed. All
pages of the app share it, and tabs can edit it at once: a tab that saves after another one did takes in
what the other changed first, so edits of different books, series or people in different tabs are all
kept (the tab shows the other's changes from then on). When both tabs changed the same entry (a book, an
edition, a series, a person), the tab that saves second saves nothing, names the entry and asks you to
reload it and make the change again, rather than overwriting the other.

Since the catalog is only in this browser, keep a backup: **Export backup** at the top of the _Import & sync_ page
(or **Export** in its **Backups** panel) downloads one. The tile says how long ago the last one was, and the panel says when this browser last downloaded or
restored a backup and how many changes were saved since, and the foot of the sidebar on every page (in the **More**
sheet on a phone) says how old it is (_Backed up 12 days ago_, _No backup yet_) and links to the panel. It turns amber,
with _Export a new one_, when changes were saved and the last backup is two weeks old, or 50 changes old (10 when there
is none yet). This browser
keeps that date in localStorage (`audiobook-catalog-last-backup`).

## What each page loads

A page reads only what it shows, so a large catalog opens as fast as a small one:

- **Series**: the series records (each keeps how many books you own and which are missing),
  without reading a book.
- **A series** or **Standalone**: those books, their editions, and the series and people they name.
- **A book's page**: that book, and the other books of a box set it shares an edition with.
- **Books**: the first 50 books in the order shown (searched and filtered by the database's indexes),
  then 50 more with each press of **Show more**.
- **Authors**, **Narrators**, **Publishers**: the list is read from the people's records alone (each keeps
  how many books and series they have); someone's page reads their books.
- **Tidy up**: every book, since finding duplicates, Check, Box sets and Gaps go through them all.
- **Import & sync**: only how many books there are, until you press Import, a Hardcover or AudiobookDB
  button, Export, Restore, Merge or Sync now; then the whole catalog, which the page keeps from then on.

The count of possible duplicates on the _Tidy up_ link takes every book too: it is kept with the catalog, and a page that changed
the catalog counts again in the background after it saved.

tied to the address the app is served from: `localhost:8000` and
your GitHub Pages site are two catalogs, and so are two browsers on one PC. Move a catalog with a
backup (below), and combine two that both changed with **Merge** ([Merge a backup from another device](backups.md)).

The first time the app opens somewhere, the catalog is empty. The app asks the browser to keep its
storage when space runs low, but clearing the site's data (or the browser deciding to) deletes it.
If the current catalog is damaged, the app sets it aside (in the database's `meta` store under `unreadable`)
and starts empty. If the browser has a catalog in an older IndexedDB format, the app leaves it in place
and reports that an earlier app version is needed to open it. If IndexedDB is unavailable, the page starts
empty and edits last only until you leave the page. You can export those edits as a backup.

## Backups

**Export** on _Import & sync_ downloads a backup: the books, series, author, narrator and publisher info, the list of books
imports skip and the "Not duplicates" marks, as one JSON file (its format is in [Data format](data-format.md#backups)). It is the only copy of your catalog
outside the browser, so export now and then and keep the files somewhere safe.

**Restore** replaces the catalog with a backup; the books, editions, series and people keep the ids they
were stored under (a backup carries them), so a Restore of this browser's own backup puts back the same
records. A backup with a value the catalog has no place for is not restored, and the message names it.
Restore and Merge accept a single JSON file in the current backup format.
