# Data format

A backup ([Running the app and keeping your catalog](saving.md)) is one JSON file holding the records the
browser keeps in IndexedDB ([How the browser keeps it](#how-the-browser-keeps-it), below), without the
fields that only exist for its indexes. Everything in it is known by its id, never by a title or name.

## Backups

**Export** writes version 10: a field per store, each the store's records by their id, and the exclusions
as a sorted list of their entries. Records point at each other by id, as in the browser. (Invented data,
ids shortened.)

```json
{
  "version": 10,
  "books": {
    "b-71c2": {
      "title": "The Glass Orchard",
      "authorIds": ["c-1a90"],
      "seriesId": "s-5e31",
      "number": "1",
      "genres": ["fantasy"],
      "read": ["2025-03-14"],
      "external": {"hardcover": "77"},
      "links": ["https://lantern-audio.example/glass-orchard"],
      "editionIds": ["e-9d04"]
    },
    "b-0f6a": {"title": "Salt and Lanterns", "authorIds": ["c-1a90"], "genres": [], "read": [], "editionIds": []}
  },
  "editions": {
    "e-9d04": {
      "external": {"audible.com": "B0EXAMPLE1"},
      "isbn": "9780000000002",
      "narratorIds": ["c-44b7"],
      "publisherIds": ["c-8e12"],
      "released": "2021-05-04",
      "minutes": 742,
      "covers": {"audiobookdb": "3f9a"}
    }
  },
  "series": {
    "s-5e31": {
      "name": "Orchard Cycle",
      "total": 3,
      "status": "ongoing",
      "reading": "waiting",
      "external": {"goodreads": "123"},
      "links": ["https://mira-holloway.example/orchard-cycle"]
    }
  },
  "contributors": {
    "c-1a90": {"kind": "author", "name": "Mira Holloway", "bio": "Writes about orchards."},
    "c-44b7": {"kind": "narrator", "name": "Tobias Fenn"},
    "c-8e12": {"kind": "publisher", "name": "Lantern Audio"}
  },
  "marks": {"pair b-0f6a b-71c2": {"kind": "notDuplicates", "bookIds": ["b-0f6a", "b-71c2"]}},
  "exclusions": ["B0EXAMPLE9", "Lost Voyage | Mira Holloway"]
}
```

| field          | holds                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| -------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `version`      | `10`; version 9 is 10 without contributor portraits; version 8 is 9 without contributors' `photo`; version 7 is 8 without series' `reading`; version 6 is 7 without books' `reading`; version 5 is 6 without places (`places`, books' `placeIds`); version 4 is 5 without `links` on books, editions and series; version 3 had one publisher's `publisherId` on an edition, read as a list of one; version 2 is 3 without editions' `title`. A backup without it is version 1 (below) |
| `books`        | `title`, `authorIds`, `seriesId`, `number`, `genres`, `placeIds`, `read`, `reading`, `external`, `links`, `editionIds`, in the catalog's order (what _recently added_ sorts by)                                                                                                                                                                                                                                                                                                       |
| `editions`     | `title`, `external`, `isbn`, `narratorIds`, `publisherIds`, `released`, `minutes`, `description`, `links`, `covers`; the books it is on are the ones that list it (a box set's edition is listed by each of its titles)                                                                                                                                                                                                                                                               |
| `series`       | `name`, `total`, `status`, `reading`, `note`, `external`, `links`                                                                                                                                                                                                                                                                                                                                                                                                                     |
| `contributors` | `kind` (`author`, `narrator` or `publisher`), `name`, `bio`, `url`, `photo`, `portrait`, `external`, `links`                                                                                                                                                                                                                                                                                                                                                                          |
| `places`       | `name`, `parentIds` (the places it is part of), `creatorIds` (the authors who created it), `owner` (who holds its rights), `note`, `external`, `links`                                                                                                                                                                                                                                                                                                                                |
| `marks`        | the marks of Tidy up's Possible duplicates: "Not duplicates" (`kind` `notDuplicates`, `bookIds`), "Keep separate" (`keepSeparate`, `bookIds`, `editionIds`, `key`), or a mark from an older backup that matched no book (`text`, `key`)                                                                                                                                                                                                                                               |
| `exclusions`   | the entries imports skip (an ASIN, `ISBN 978…`, `Goodreads 12345`, `Title \| Author`; `Edition` and an id, `Edition B0…`, skips that edition only)                                                                                                                                                                                                                                                                                                                                    |

The values mean what the same fields of the browser's records mean ([below](#how-the-browser-keeps-it), and
the version 1 tables for the books, editions, series and people). The credits and the browser's own `meta`
are left out, and so is every derived field; the page works them out again when it saves what it restored.
A part left out counts as empty. Restore and Merge refuse a backup whose records don't fit
together (a book lists an author, series or edition the backup has no record of; two series have one
name; a field no backup has, or a value that isn't what its field holds), saying which, and one from a newer version of the page than the one open
(reload it to update). A later version will bring the ones before it up to date when it reads them.

### Version 1

Backups exported before version 2, which have no `version`, are the catalog by name:
`{"books": [...], "seriesInfo": {...}, "authors": {...}, "narrators": {...}, "publishers": {...}, "places": {...}, "excluded": [...], "notDuplicates": [...], "ids": {...}}`.
Restore and Merge still read them, and the old `data/` files picked together, and so does the Check, which
reads the catalog in this shape. The rest of this section, and the sections up to _Ids_, describe it.
The books (`books.json` before the catalog moved into the browser) are a list of titles, with short keys to keep it small:

| key     | meaning                                                                                                                                                                                                                                                                                                                                                                                                               | required |
| ------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------- |
| `t`     | title                                                                                                                                                                                                                                                                                                                                                                                                                 | yes      |
| `a`     | list of authors, one name each (`["Ann Vale", "Bo Reed"]`)                                                                                                                                                                                                                                                                                                                                                            | yes      |
| `s`     | series name                                                                                                                                                                                                                                                                                                                                                                                                           |          |
| `sn`    | position in series, as text (`"3"`, `"4-6"` for a box set, which is listed after the series' titles)                                                                                                                                                                                                                                                                                                                  |          |
| `g`     | list of genre/tag strings                                                                                                                                                                                                                                                                                                                                                                                             |          |
| `pl`    | list of the book's [places](#places), where its story takes place (`["Port Wren"]`); a place implies the ones it is part of, so the book needn't list them                                                                                                                                                                                                                                                            |          |
| `r`     | dates listened: the dates you listened to it, oldest first (`["2023-06-02", "2025-11-20"]`); `"2024-03"` or `"2024"` when you don't remember the day. A single date may be written as a plain string (`"r": "2024-03-15"`); it is read as a list. No `r` means the date is unknown, not that you never listened to it                                                                                                 |          |
| `cr`    | listening now: you are listening to it, `{"since": "2026-11-20", "at": 11565}`, the date you started (as in `r`) and where you are in it, in whole seconds from its start (`3:12:45`); either may be left out, not both. A book you are listening to with no `r` is one you haven't finished yet, so exports and Hardcover and AudiobookDB leave it off their _Read_ shelves; with `r`, you are listening to it again |          |
| `ext`   | the book's own ids in [external catalogs](#external-catalogs) (`{"hardcover": "77", "goodreads": "99"}`): Hardcover's book, whose every edition is an edition of this book, and Goodreads' work                                                                                                                                                                                                                       |          |
| `links` | other pages about the book, a list of web addresses in the order typed (`["https://gullwing.example/the-salt-road"]`): its publisher's page, say. They are only shown and linked; imports never match by them or bring any                                                                                                                                                                                            |          |
| `e`     | list of the title's editions (below)                                                                                                                                                                                                                                                                                                                                                                                  |          |
| `uid`   | the id the book is stored under in the browser, which never changes (written first)                                                                                                                                                                                                                                                                                                                                   |          |

Each title can have several **editions** (the Audible release, a UK release with another narrator, a
dramatized adaptation, the CD...). Every field of an edition is optional, but an edition is never empty;
its ids in external catalogs and its ISBN are what imports and box sets go by. A book's editions are kept in
order of release, earliest first (an edition known only by its year or month before the dated ones in it),
with those without a release date last, in the order they were added; the page puts them in that order
whenever it saves, however they were added or changed:

| key     | meaning                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| ------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `t`     | the title this edition was released under, only when it is not the book's (`"The Keeper of Lanterns"` for the US edition of `The Lantern Keeper`); a box set's edition's is the set's other title, not its books'. Imports, the search and the exclusions go by it too                                                                                                                                                                                                                                                                                                                                              |
| `ext`   | the edition's ids in [external catalogs](#external-catalogs): `{"audible.com": "B0…", "amazon.com": "B0…", "goodreads": "4242", "hardcover": "501"}`. Each Audible and Amazon site may give one edition an ASIN of its own, so each is kept under its site's address (`audible.com`, `audible.co.uk`, `amazon.com`, `amazon.de`, …); Goodreads' id is the number in `goodreads.com/book/show/…`, Hardcover's the one in `hardcover.app/id/edition/…`. Re-imports recognize the book by any of them (an ASIN on any site); only another id in the same catalog (another ASIN on the same site) makes another edition |
| `isbn`  | this edition's ISBN, the 13-digit form without hyphens (`"9780000000002"`). One per edition: another ISBN is another edition. It may be written with hyphens or as an ISBN-10, and is tidied to the 13-digit form when the page saves                                                                                                                                                                                                                                                                                                                                                                               |
| `n`     | list of this edition's narrators, one name each (`["Tobias Frane"]`)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| `p`     | list of this edition's publishers, one name each (`["Gullwing Audio"]`); a title two publishers released together names both                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        |
| `d`     | release date (`"2021-05-04"`, `"2021-05"` or `"2021"`)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| `len`   | length in whole minutes (`642`)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| `desc`  | your own description of the edition, free text (`"UK edition"`, `"First edition"`, `"Dramatized adaptation"`, `"Audio CD"`)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| `links` | other pages about this edition, a list of web addresses, like the book's `links`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| `img`   | the key of its cover by catalog: `{"audiobookdb": "<64 hex digits>"}`, the hash AudiobookDB keeps the image under (its address can't be made from the release's id, unlike Amazon's from an ASIN). Filled in from AudiobookDB, never typed; an edition of only a cover is empty                                                                                                                                                                                                                                                                                                                                     |
| `uid`   | the id the edition is stored under in the browser, which never changes; a box set's copies share it (written first)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |

```json
{
  "t": "The Salt Road",
  "a": ["Marisol Quenby"],
  "s": "The Lantern Coast",
  "sn": "1",
  "ext": {"hardcover": "77"},
  "e": [
    {
      "ext": {"audible.com": "B0SAMPLE01", "amazon.com": "B0SAMPLE03", "goodreads": "9001", "hardcover": "501"},
      "isbn": "9780000000002",
      "n": ["Tobias Frane"],
      "p": "Gullwing Audio",
      "d": "2019-04-02",
      "len": 642
    },
    {"ext": {"audible.co.uk": "B0SAMPLE02"}, "n": ["Hollis Marr", "Dana Whitlock"], "desc": "UK edition"}
  ]
}
```

**Which site an ASIN is from**: an Audible import's ASINs are from the Audible site you pick (audible.com
unless you pick another, see [Audible](audible.md)); ASINs from Hardcover or Goodreads are amazon.com's,
the site they use; AudiobookDB's are the sites its release's links name (`audible.co.uk`, ...). An edition's ASIN from before ASINs were kept by site (`"id": "B0…"`) is read as its
audible.com ASIN.

**Box sets**: an edition that holds several titles (a box set, an omnibus) is listed on each of those
titles, with the same ASIN, Goodreads id or ISBN; that shared identifier is what ties them together.
The details of each of them show "Also in this edition: …", and editing the edition on one updates it on
the others. **Check** warns when the copies disagree. A box set is also a book of its own, whose
series number is the range it holds (`"sn": "2-3"`), with the same edition. Imports keep a box set this
way, as its own book and as its titles ([Box sets](imports.md#box-sets)), and **Box sets** on the
_Tidy up_ page brings older box sets up to date. (A box set with nothing to tie it to its titles is just the one book
with a range.)

**Older files**: before editions, a book held its `id`, `gr` and `isbn` itself, and its narrator (`n`)
until narrators moved to editions. Such books are still read: the ids become one edition, and the
narrator goes on each edition that has none (on a new edition, for a book without any). Until
2026-10 an edition could hold a list of ISBNs and the Hardcover book id (`hcb`); an edition with
several ISBNs is read as one edition per ISBN (the first keeps everything else, each other ISBN becomes
an edition of its own), and the Hardcover book id moves to the book (a box set's, which is on each of
its titles, gives way to the book's own). Until 2026-10 the authors and narrators were one comma
separated text (`"a": "Ann Vale, Bo Reed"`); that is read as a list, split at commas, semicolons, `&`
and `and` (a suffix such as `Jr.` stays with its name). Until 2026-10 an edition had one ASIN, `id`,
which is read as its audible.com ASIN. Until 2026-10 the ids had keys of their own: an edition's ASINs
by site in `asin`, its Goodreads id in `gr` and its Hardcover id in `hc`, and the book's Hardcover id
in `hcb`; they are read into `ext`. A backup or Restore in an older shape is read this way, and the
browser keeps the catalog in the current one.

The series info (`seriesInfo`, `series-info.json` before) maps a series name (as `s` has it; a series no book is in has one too) to
`{"total": 12, "status": "ongoing" | "complete", "reading": "waiting", "note": "...", "ext": {...}, "links": [...]}`.
`status` is whether the series' author means to write more; `reading` is your listening status, where you are with it: `reading` (_Listening now_),
`waiting` (for its next book), `paused` (to come back to), `planned` (meaning to start it), `finished` or
`dropped`; left out when you haven't said (Check warns of `waiting` for a series that is `complete`).
Each part may be left out (a series kept only by the id another catalog found for it has no `total` or
`status` yet; _Gaps_ on _Tidy up_ lists those), but one that is there must be right.
`total` is the number of books released so far (a total over 1000 is taken for a typo: no missing books are listed
for it, and Check warns); `ext` (the
series' ids in [external catalogs](#external-catalogs), `{"audible.com": "B0…", "goodreads": "90001", "hardcover": "3101"}`) and `links`
(other pages about the series, a list of web addresses) are optional.
A book's, an edition's and a series' `links` are kept as typed, one per line in their forms, but trimmed, with
`https://` put in front of an address without a scheme (`gullwing.example/lanterns`), and each once; a form
moves an address that is the page of a catalog it has an id field for to that field (when it is empty), as the
id is what is kept. **Check** warns on a link that isn't an `http://` or `https://` address, one listed twice, and
a catalog's page (keep its id in `ext` instead).
Until 2026-10 a series could keep an author's or publisher's site, `url`; the authors and publishers keep
their own now, so it is read into theirs: when every book of the series has the same one author, it becomes
that author's `url` (or one of their `links` when they have a site already); otherwise, when every edition
of its books has the same one publisher, that publisher's; otherwise it goes at the end of the series' `note`
(`"site: https://..."`).

## Authors

The author info (`authors`, `authors.json` before) maps an author's name (as the books' `a` write it; an author
no book names any more is one too) to what you keep about them; every field is optional:

```json
{
  "Marisol Quenby": {
    "bio": "Writes seafaring fantasy.\n\nLives by the sea.",
    "url": "https://example.com/",
    "ext": {"audible.com": "B0SAMPLEA1", "goodreads": "1234", "hardcover": "marisol-quenby"}
  }
}
```

| key     | meaning                                                                                                                                                                                                                                                                                      |
| ------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `bio`   | a short bio, free text; a blank line (`\n\n`) starts a new paragraph                                                                                                                                                                                                                         |
| `url`   | the author's own website                                                                                                                                                                                                                                                                     |
| `photo` | a direct image address to display on the profile and in People                                                                                                                                                                                                                               |
| `ext`   | their ids in [external catalogs](#external-catalogs): their author page's ASIN on an Audible or Amazon site, the number of their Goodreads page, their number on Hardcover (or, when Hardcover couldn't be asked for it, the name in their Hardcover page's address). The page links to each |
| `links` | other pages about them, as a list of addresses: where an author page's address from before could not be read as an id, it is kept here                                                                                                                                                       |

A selected catalog image is stored as `portrait`, with its `url`, `source` page and `catalog` key. When supplied,
the image's title, attribution, credit, copyright notice, license name and license URL are stored with it.

Links must start with `http://` or `https://`; **Check** warns when an id is not one its catalog
gives, and when one of `links` is an external catalog's page (keep its id in `ext` instead). Until 2026-10 the entry kept
the addresses of their pages as `audible`, `goodreads` and `hardcover`; each is read into `ext`. The
series and titles on an author's page are not stored here: they come from the books.

## Narrators and publishers

The narrator info (`narrators`) and publisher info (`publishers`) work the same way, with the same keys:
`narrators` maps a narrator's name (as an edition's `n` writes it) and `publishers` a publisher's name (as an
edition's `p` writes it) to a bio and links. For a narrator, the Audible id is their name as Audible's
narrator search takes it, and Goodreads' and Hardcover's ids are their author pages' (both sites list
narrators as authors), and so are AudiobookDB's and BookBrainz's (people pages there); for a publisher, Audible's id is its name as Audible's publisher search takes it
and Hardcover's its number there (Goodreads has no publisher pages). Both can also have a
Wikidata item and an AudiobookDB id, and a publisher an ISFDB and a BookBrainz id. Both are
optional (missing means `{}`).

```json
{
  "narrators": {
    "Ingrid Voss": {"bio": "Narrates fantasy.", "ext": {"audible.com": "Ingrid Voss", "hardcover": "4102"}}
  },
  "publishers": {"Kestrel Row Audio": {"url": "https://example.com/", "ext": {"hardcover": "5101"}}}
}
```

## Places

The places (`places`, optional) map a place's name (as a book's `pl` writes it) to what is kept about it
([Places](places.md), as the pages call them); a place a book names without an entry is a name alone, and so is one named only in
another's `in`.

| key     | meaning                                                                                                |
| ------- | ------------------------------------------------------------------------------------------------------ |
| `in`    | the places it is part of, by name (a city's country; an invented world may be part of `Earth`)         |
| `by`    | the authors who created it, by name, as the books' `a` write them (an author without books is one too) |
| `owner` | who holds its rights, when not its creators (an open world's owner)                                    |
| `note`  | a few words about it                                                                                   |
| `ext`   | its ids in [external catalogs](#external-catalogs): a Goodreads place's number, a Wikidata item        |
| `links` | other pages about it                                                                                   |

```json
{
  "places": {
    "Port Wren": {"in": ["Gull Coast"]},
    "Gull Coast": {"in": ["Emberlands"]},
    "Emberlands": {"by": ["Ann Vale"], "owner": "Gullwing Games", "ext": {"goodreads": "4021"}}
  }
}
```

A place is never part of itself, or of a place within it (the Check reports that as an error).

## External catalogs

Books, editions, series and people keep only the ids other catalogs give them, never the address of
their page there: the app knows, for each catalog, how its pages' addresses are made
(`modules/external-catalog.ts`), so it makes the link from the id, and reads the id out of an address
pasted into a form. The key in `ext` is the catalog's:

| key                                                                                                                                                   | catalog                                                            | ids it gives                                                                                                                                                                                                                                                                                                                      |
| ----------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `audible.com`, `audible.co.uk`, `audible.de`, `audible.fr`, `audible.it`, `audible.es`, `audible.ca`, `audible.com.au`, `audible.in`, `audible.co.jp` | an Audible store                                                   | an edition's ASIN (`/pd/B0…`), a series' (`/series/B0…`) and an author's (`/author/B0…`); a narrator's or publisher's name, for Audible's search                                                                                                                                                                                  |
| `amazon.com`, `amazon.co.uk`, … (each Audible store's Amazon twin, and `amazon.se`, `amazon.nl`, `amazon.pl`, `amazon.com.br`, `amazon.com.mx`)       | an Amazon store                                                    | an edition's ASIN (`/dp/B0…`) and an author's (`/stores/author/B0…`)                                                                                                                                                                                                                                                              |
| `goodreads`                                                                                                                                           | Goodreads                                                          | a book's work (`/work/editions/99`), an edition (`/book/show/4242`), a series (`/series/90001`), an author or narrator (`/author/show/1234`)                                                                                                                                                                                      |
| `hardcover`                                                                                                                                           | Hardcover                                                          | a book (`/id/book/77`), an edition (`/id/edition/501`), a series (`/id/series/3101`), an author or narrator (`/id/author/4101`), a publisher (`/id/publisher/5101`), each by its number; a series' or person's page by the name in its address (`/authors/marisol-quenby`) when Hardcover couldn't be asked for the number        |
| `audiobookdb`                                                                                                                                         | AudiobookDB (`audiobookdb.org`), a community catalog of audiobooks | a book (`/books/37kLciJjQmfe`), an edition, which AudiobookDB calls a release (`/releases/…`), a series (`/series/…`), an author or narrator, both people there (`/people/…`), a publisher (`/publishers/…`), each by its twelve-character id, in which case matters. Its API sends no CORS headers, so the page only links to it |
| `openlibrary`                                                                                                                                         | Open Library (`openlibrary.org`)                                   | a book's work (`/works/OL123W`), an edition (`/books/OL456M`), an author (`/authors/OL789A`)                                                                                                                                                                                                                                      |
| `isfdb`                                                                                                                                               | ISFDB, the Internet Speculative Fiction Database (`isfdb.org`)     | a book's title (`/cgi-bin/title.cgi?194342`), an edition, which ISFDB calls a publication (`pl.cgi?…`), a series (`pe.cgi?…`), an author (`ea.cgi?…`), a publisher (`publisher.cgi?…`)                                                                                                                                            |
| `bookbrainz`                                                                                                                                          | BookBrainz (`bookbrainz.org`)                                      | a book's work (`/work/…`), an edition (`/edition/…`), a series, an author or narrator (`/author/…`), a publisher, each by its UUID                                                                                                                                                                                                |
| `wikidata`                                                                                                                                            | Wikidata (`wikidata.org`)                                          | the item (`/wiki/Q1001`) of a book, a series, an author, a narrator or a publisher; not of an edition, since an item's address doesn't say whether it is a book or an edition                                                                                                                                                     |

Every ASIN, on any Audible or Amazon site, names the same edition wherever it is found, so an import
from one site matches an edition another site gave. **Check** reports an id its catalog doesn't give
(`"4242x"` for Goodreads) and warns about a key it doesn't know.

**Check** checks all of this and warns about suspicious entries.

## Ids

In version 1, `ids` maps each series, author, narrator and publisher name to the id it is stored under:
`{"series": {"The Lantern Coast": "3f2b…"}, "authors": {…}, "narrators": {…}, "publishers": {…}}`. With the books' and
editions' `uid`, it lets a Restore put back the same records, and a **Merge** find a book by its id first
(before its ASIN, title or place in a series), even when it was retitled on the other device. It also
lists the series and people no book names (and with no info), which are entries of their own. Backups
without ids still work: whatever has none gets a new one.

## How the browser keeps it

The browser keeps the catalog in IndexedDB, database `audiobook-catalog`, as plain objects with
descriptive field names. Every record has an id that never changes (`crypto.randomUUID()`), and records
point at each other by id, so renaming a series changes one record. Fields marked _derived_ are written
from the others on every save, only so an index can sort or filter without reading other records
(`modules/catalog-records.ts`). Every index that sorts ends with the record's key, so a page can ask for
the next rows after the last one it shows (`IDBKeyRange.lowerBound([sortTitle, id], true)`), which is
how a list can be paged or scrolled without loading all of it. A page reads only what it shows (see
[What each page loads](saving.md#what-each-page-loads)), so a save works the derived fields out inside
its own transaction, from the records stored: a book's credits, a series' or person's counts, an
and an edition's `bookIds`.

| store          | key                     | holds                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  | indexes                                                                                                                                                                                                                                                                                                                                                             |
| -------------- | ----------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `books`        | `id`                    | `title`, `authorIds`, `seriesId`, `number`, `genres`, `placeIds` (left out when it has none), `read`, `reading` (`{since, at}`, as a book's `cr`; left out when you aren't listening to it), `external` (its ids by catalog), `links`, `editionIds` (in order), `position` (the catalog's order; a book added by a page that doesn't hold them all gets the next one when saved); derived: `sortTitle`, `titleKey`, `firstAuthorKey`, `seriesKey`, `isCollection`, `numberKey`, `numberEnd`, `lastRead`, `readYears` (`"2024"`, or `"undated"` when it has no date listened and you aren't listening to it; `"reading"` too when you are), `search` (the text the search looks in), `standalone` (1 when it has no series), `words`, `externalKeys` (`"hardcover 77"`) | `byTitle` [sortTitle, id], `bySeries` [seriesId, isCollection, numberKey, numberEnd, sortTitle, id], `standalone` [standalone, sortTitle, id], `byPosition` [position, id], `byLastRead` [lastRead, id], `byAuthorTitle` and `byAuthorSeries` (import matching), `search`, `genres`, `placeIds`, `readYears`, `words`, `editionIds` and `externalKeys` (multiEntry) |
| `editions`     | `id`                    | `bookIds` (a box set's edition is one record on all its titles), `title` (the title it was released under, when not the book's), `external` (its ids by catalog), `isbn`, `narratorIds`, `publisherIds`, `released`, `minutes`, `description`, `links`, `covers` (`img`); derived: `idKeys` (`"asin B0…"` for an ASIN on any site, `"goodreads 4242"`, `"hardcover 501"`, `"isbn 978…"`)                                                                                                                                                                                                                                                                                                                                                                               | `bookIds`, `idKeys`, `narratorIds`, `publisherIds` (multiEntry)                                                                                                                                                                                                                                                                                                     |
| `series`       | `id`                    | `name`, `total`, `status`, `reading` (where you are with it, as series info's), `note`, `external`, `links`; derived: `sortName`, `bookCount`, `owned`, `missing`, `lastRead`, `authorIds` (its books' authors), `externalKeys`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                        | `name` (unique), `byName` [sortName, id], `byStatus` [status, sortName, id], `externalKeys` (multiEntry)                                                                                                                                                                                                                                                            |
| `places`       | `id`                    | `name`, `parentIds`, `creatorIds` (authors' ids), `owner`, `note`, `external`, `links`; derived: `sortName`, `bookCount` (the books set there, not in the places within it), `externalKeys`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            | `name` (unique), `byName` [sortName, id], `parentIds` and `externalKeys` (multiEntry)                                                                                                                                                                                                                                                                               |
| `contributors` | `id`                    | `kind` (`author`, `narrator`, `publisher`), `name`, `bio`, `url`, `photo`, `portrait`, `external`, `links`; derived: `sortName`, `bookCount` (box sets kept beside their titles left out), `boxSetCount`, `seriesCount`, `topAuthorIds` and `authorCount` (a narrator's or publisher's: the authors of most of their books, for the list), `externalKeys`                                                                                                                                                                                                                                                                                                                                                                                                              | `kindName` [kind, name] (unique), `byName` [kind, sortName, id], `externalKeys` (multiEntry)                                                                                                                                                                                                                                                                        |
| `credits`      | [contributorId, bookId] | derived: who is credited on which book, as what, with the book's `sortTitle`, `seriesId` and `numberKey`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               | `byTitle` [contributorId, sortTitle, bookId], `bySeries` [contributorId, seriesId, numberKey, bookId], `bookId`                                                                                                                                                                                                                                                     |
| `marks`        | `id`                    | "Not duplicates" (`bookIds`), "Keep separate" (`bookIds`, `editionIds`), or a mark that matched no book (`key`, its text)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              | `bookIds` (multiEntry)                                                                                                                                                                                                                                                                                                                                              |
| `exclusions`   | `entry`                 | an entry of the exclusions list, and its `position` in it                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              | `byPosition` [position, entry]                                                                                                                                                                                                                                                                                                                                      |
| `meta`         | `key`                   | `revision` (bumped by every save; when another tab saved since the page read it, the page takes in the records that tab changed before it saves, and refuses when both changed the same record), `duplicates` (how many the Duplicates link counts, with the `revision` it was counted at), `reshape` (while the records still need saving again after an upgrade), `unreadable` (a catalog set aside), and `sync` (the copy this browser last synced with the catalog proxy: its `revision` there, the `copy` id, the `backup` it was and when, `at`)                                                                                                                                                                                                                 |                                                                                                                                                                                                                                                                                                                                                                     |

Every series, every person and every place has a record, with info or without, and keeps it when no book names them any
more: it goes only when they are removed (**Remove series**, **Remove author**, ...).
The database is version 7: version 6 had no `places` store and no `placeIds` index, which the upgrade adds; its
records have no places, so they need not be saved again. (Books', editions' and series' `links`, and series' `reading`, came without a new
version, as nothing indexes them: a record without them has none.) Version 5 counted a person's box sets among their books, so the first page
opened after the upgrade saves every record again with `boxSetCount`. Version 4's editions had one publisher, `publisherId`, which the first page
opened after the upgrade reads as a list of one and saves again as `publisherIds`. Version 3's series could keep a site (`url`), which the first page opened
after the upgrade moves to the series' author or publisher (as a backup's, above) and saves every record
again; so does version 2, which had none of the indexes and derived fields a page that reads only
what it shows needs. Version 1 kept the ids under fields of their own (an edition's `asins`,
`goodreadsId` and `hardcoverId`, a book's `hardcoverId`, a person's `audible`, `goodreads` and
`hardcover` addresses) and indexed the books' `hardcoverId`; a page that finds records like that reads
them, and saves them again the current way at once.
A value the classes keep aside because it isn't what its field holds has no place in a record, so a
catalog or backup with one is not stored until it is fixed (see [Where the catalog lives](saving.md#where-the-catalog-lives)).

## Tidy names and spacing

Authors and narrators keep a space between initials (`A. B. Quill`, not `A.B. Quill`), so the filters
never list one person twice. Every text field also has stray spacing removed: runs of spaces, tabs,
non-breaking or invisible characters, and leading/trailing whitespace. The importers and the edit forms
apply this automatically (`Book.tidyJSON` in `modules/book.ts`), and **Check** warns
about any value that is not tidy. Capitalisation and quote styles are left alone.

## Known data quirks

**Check** may warn about entries carried over from an Audible export, for example a series
name such as `Some Series (book ), Other Series` when Audible lists several series for one book, or
`∞` as a series number. Fix them with the edit form.
