# Everyday workflows

**Add new Audible purchases or Goodreads books**: see [Audible](audible.md) and [Goodreads](goodreads.md).

**Home** (`index.html`), where the app opens: the book you are listening to now, on a card in its cover's colors
(since when, its title, series and number, who wrote and narrates it, where you are on a bar, and the _Place in the
book_ field with **Save place**, **Finished today** and **Stop listening**, as on the book's page); when you are
listening to none, it says so and points to the _Library_. Under it, _Up next in your series_: for each series you
are listening to (_Series status_ set to one of the _Listening now_ options), the book after the last one you listened to or
are listening to, with **+ Start listening**; _Missing from your series_: the numbers missing from the series you are
listening to or waiting on, with the series' note, and those with no total yet (_How many books? No total yet_), each
with **Ask the catalogs**, which opens the series' _Edit_ page to ask them; and _Recently finished_: the last books you
listened to, as covers with the date, and _All you listened to_ (the books, by when you listened to them). Under its
heading a line sums up this year (_This year: 3 listens, 12 hours_), which opens _Insights_. Home reads only what it
shows, so it opens as quickly on a large catalog. **+ Add a book** is at its top. An empty catalog opens on _Start your
catalog_, three ways in: **Bring in your library** (the catalogs' cards on _Import & sync_, to import an export or
compare your shelves), **Restore or sync** (a backup, or your catalog from another device) and **Add a book** (by hand,
filled in from its address or ISBN). The other pages, empty, point there.

**Insights** (`insights.html`): your listening, from the dates you listened and the books' lengths. Three figures on
top: how many listens have a date and the years they span (each date counts, so a book listened to twice counts
twice, and a date kept as a month or a year counts in its year), the hours they took where the book's length is known
(its editions' one length; a listen of a book whose length isn't known is left out, and the page says how many were),
and this year's listens and hours. Then the listens per year as bars, this year in vermilion, and the hours per year;
then the narrators, authors and genres of the books you listened to, each with how many books, linking to the
person's page or to the Library's books of that genre. A book counts as listened to whether or not its date is kept,
but not one you are listening to for the first time, and a box set counts as its titles. It reads only the books
with a date and the catalog's indexes, so it opens as quickly on a large catalog. With no date listened yet it says
how to add one.

**The Library** (`library.html`) holds the series and the books, two views of one page (**Series** and **Books** at its
top), with one search box. The series (the first view) are cards: each its first three covers fanned out on the
series' colors, its name and authors, a strip with a mark per number up to its released total (solid for the ones you
have, dotted for the ones you lack), how much of it you have (_4 of 5, book 5 missing_; _3 books and 1 box set, total
unknown_), and one pill for the combined series status. A card for the books in no series (_Standalone_) comes last.
Filter by **Missing books** or **Series status**. A page of 24 cards shows at a time, with **Show more**.
A series' name opens its page (`series.html`). At its
top, a band in the series' colors fans out its first covers beside its name, its authors, how many of its books you
have of how many released (_4 of 5 books_), its **Series status**, **Edit** and `+ Add a book`, and its pages in other
catalogs. Below, its books are a tracklist with a row each
in order, with its number, cover, title, length and when you listened to it (or how far you are into the one you are
listening to now, _Listening now, 57%_), and a check once you have listened to it. Each number you don't have is a
dashed row in its place (_Book 5, not in your catalog_), the first with the series' note; box sets come after the
books. _Standalone_ is the same page for the books in no series (`series.html#standalone`), by title. The Library's
**Books** (`library.html#view=books`) lists every book, 50 at a time, grouped by series (or as one list when sorted),
with the search, the filters as chips (_Author_, _Genre_, _Listening status_ and the order). The
view menu at the end of the chips (_Grid_) shows the series and books as a grid of covers or as a _List_ (the books as
cards, the series as rows without covers), kept in this browser, and turns _Online covers_ on or off. A
book's title or cover, anywhere,
opens its own page (`book.html`), and the cover moves into the page's own as it opens (not when your device asks for
less motion).

**Getting around**: the sidebar lists the pages, what you browse first (_Home_, _Library_, _People_, _Places_, _Insights_), then
under _Manage_ _Tidy up_ (with how many possible duplicates it found) and _Import & sync_; the page you are on is raised (a
series', a book's and the _Edit_ page, the Workbench, under _Library_, a person's under _People_). Each page's name is its heading, or the name of what it shows (a series, a book, a person).
On a narrower window the sidebar is a column of icons (point at one for its name); on a phone a tab bar at the bottom
takes its place ([On your phone](phone.md)). The sidebar's foot says how old your last backup is
([Running the app and keeping your catalog](saving.md)) and picks the theme: _System_ (as your device is set), _Light_
or _Dark_, kept in this browser.

**Search**: **Search** at the top of the sidebar (or `/` anywhere but in a field, or Ctrl K, ⌘K on a Mac) finds what
you type from any page: books by their title (or, when no title has it, by what the Library's search of books looks in: an
author, a narrator, an ISBN, an id), series, authors, narrators and publishers, and places, by any part of their name,
a few of each, with the part that matched marked, and the actions _Add a book_, _Export a backup_, _Sync now_ and
_Add a place_. The arrow keys move through them, Enter opens one and Esc closes it. It reads only what it lists, so it
is as quick in a large catalog as in a small one.

**A book's card and its page**: a book's card in a list shows only its cover, title, authors, narrators (each
edition's apart: _narrated by Tobias Frane / Hollis Marr_) and the dates you listened to it, in words in your
browser's language, as much of each as you kept (_June 2, 2023_, _February 2024_, _2022_). Its title opens the book's
page (`book.html#book=…`), laid out like a record's sleeve: its cover beside its series and number (a link to the
series), title, authors, genres and a few facts (its length, how many editions, how often you listened to it and
when last, the year it was first released), then **+ Start listening**, **+ Listened today**, **Edit** (its _Edit_
page) and **More**, which holds **Merge with another book**. While you listen to it, where you are follows. Then its
liner notes: _Credits_ (written by, narrated by and published by, every edition's, and the places it is set in with
what each is within), _Listened_ (a timeline of your dates, newest first) and _Elsewhere_ (each id it and its editions
have in other catalogs, a chip with the catalog's mark, opening its page there); its _Links_; a box set's books; and
its _Editions_ as a table, a row each (its description, the title it was released under and the other books of a box
set it is on; narrators, publishers, release date, length, and its ASINs, other catalogs' ids and ISBN), which a phone
shows as a card per edition. Above it, the crumb links back to the book's series. The card has no buttons.

**Links**: a book, each of its editions and a series can keep links to other pages about them (the publisher's
page of the book, the author's page of the series, a page about the UK edition): one address per line in the
_Links_ fields of a book, an edition card and a series on the _Edit_ page. Its page shows each by its
site's name (`gullwing.example ↗`), after its ids in other catalogs, and opens it in a new tab; a book's card in a list
leaves them out. `https://` is put in front of an address typed without it. An address that is a catalog's page
the page has an id field for (a Goodreads book, an Open Library work, an Audible edition) goes to that field when
you leave _Links_, if it is empty (an edition's otherwise to its _Another id_), as its id is what is kept and links it. Merging books or editions keeps the
links of both; imports bring none, and never match a book by them.

**Covers**: every book has a square cover, drawn by the app: the colors of its series (so a series' books match;
a book in no series has its own), a circle that moves with its number, and its number, title and first author set as
type. A small cover (on a card, in a tracklist) shows only the number. To use your own image, open **Edit** and paste
a direct HTTP or HTTPS link into **Cover image URL**, then choose **Review & save**. Clear the field to remove the link.

The app tries the book's custom image first, then the saved **Cover URL** on its editions. _Fill in from another
catalog_ can fill an edition's URL from AudiobookDB or Hardcover. The app can also look up images on Amazon by ASIN
and Open Library by edition ID or ISBN. The first image that loads appears over the drawn cover. _Online covers_
at the end of a series' page and in the Library's view menu controls these requests. Turn it off to show drawn
covers throughout the app. The setting is kept in this browser.

**Edit in the app**

Edit books on the _Edit_ page ([Editing books and series](editing-series.md)). **Edit** at the end of a book's page
opens it for that book (`edit.html#book=…`): the book's fields and a card per edition, edited in place, with what
the other catalogs you set up have for it when you ask them. `+ Add a book`, on _Home_, the _Library_ and a series' page, opens it for a new book
(`edit.html#add`), with the series and author filled in from where you were: the series you were looking at, and
the author picked in the author filter (else the author of every book in the series). Nothing is saved until you
press **Review & save** (**Save** in the list it opens); then the book's page opens, saying what was saved.
**Discard** goes back to the book, or (adding one) to the series or the books, without saving anything.

_Fill in from another catalog_, at the top of the page, looks a book up and fills in the book's empty fields
(nothing you typed is replaced): paste the address of its page and press _Fill in_ (or Enter). These work
without an account, as their catalogs let a web page read them: an Open Library work or edition
(`https://openlibrary.org/books/OL…M`, or the bare `OL…M`/`OL…W`), a Wikidata item (`Q…`), or an ISBN, which is
looked up on Open Library. With your Hardcover API token saved (see [Hardcover](hardcover.md)), Hardcover is
asked too: a book's or edition's page on hardcover.app, and the pages Hardcover knows the ids of, an Audible or
Amazon page (by its ASIN) and a Goodreads edition (`goodreads.com/book/show/…`); an ISBN is looked up there
first, and an Open Library edition's ISBN or ASIN is looked up there for the narrators and length Open Library
doesn't have. Audible, Amazon, Goodreads and AudiobookDB can't be read from a web page themselves, so without the
token their addresses can't be looked up, unless you have [your server](server.md) saved. With its catalog proxy,
an Audible page (or a bare ASIN, as audible.com's) is looked up on that Audible site's catalog and on AudiobookDB, and
an Amazon page on AudiobookDB only, as an ASIN is one site's alone (an Amazon one is often a Kindle or print edition's); an AudiobookDB book or release (`audiobookdb.org/releases/…`) is looked
up there (a book of several releases comes without an edition: paste your release's address); and an edition found
elsewhere with an Audible site's ASIN is looked up on Audible for what it lacks. Hardcover is still asked for what those lack. It fills in the title, authors, series and number, genres (from Wikidata, Audible and AudiobookDB), the
book's ids in those catalogs, and an edition (narrators, ASIN, Goodreads, Hardcover, Open Library and AudiobookDB ids, ISBN,
publisher, release date, length): in the gaps of the edition that is the same (it has one of its ids, an
ASIN on any site, or its ISBN), else of the first edition it fills without changing anything, else as an edition of its own. The status line says what was filled in and from where; look it over before saving.

A title typed instead of an address (three letters at least) is searched for: on Audible (audible.com, through your
server), AudiobookDB (through your server), Hardcover (with your token), Open Library and Wikidata, in that
order, and the first that has exactly one book of that title (spelled any way, a subtitle aside) is looked up as if
you had pasted its address. Type the book's authors first and only their books count, which tells apart books of
the same title. When a catalog has several, the next is asked; when none has just one, the first with several names
a few of them, so you can type the author or paste the address of the one you mean. What Audible finds is an
edition on audible.com (a book often has several there, one per narration, so another catalog may answer instead).

Each edition has a card with a field for each part: the title it was released under, narrators, publishers, release
date (`2021-05`), length (`10h 42m`), ISBN (hyphens and ISBN-10s are fine), description, links, and a field for each
id it has (an ASIN per site, Goodreads, Hardcover, ...). **+ Add an id** shows **Another id**, which adds one: paste the address of the edition's
page on any catalog (`https://www.audible.co.uk/pd/The-Salt-Road-Audiobook/B0…`, `https://www.amazon.com/dp/B0…`,
`https://www.goodreads.com/book/show/4242-the-salt-road`, `https://hardcover.app/books/the-salt-road/editions/501`,
`https://audiobookdb.org/releases/Kx7UDyK3gMqj`), or its bare id with its catalog picked above it. An id field takes
its catalog's address too, and shows just the id. An ASIN is ten letters and digits, at least one of them a
digit, so a word typed there by mistake (`none`) is refused. Leave a field empty when you don't know it;
`+ Add an edition` adds a card, and **Merge with…**, **Split** and **Remove edition** change the book's editions.
A card that is an edition of a box set says which other books it is on, since a change to it changes it there too.
A field the page can't read is named under it, and changes nothing until it is fixed.

**A book released under another title** (_The Lantern Keeper_ in the UK, _The Keeper of Lanterns_ in the US) is one
book: its title is the work's own, usually the first edition's, and an edition released under another title has that
title in its card's _Released as_ (left empty, an edition was released under the book's title; one that is the book's, a
subtitle aside, is dropped when you save). The book's details say _Also published as_ under its title, and the
search finds it by either; a book found by another title says so on its card. **Use as the book's title** on an
edition's card makes its title the book's, and gives the book's title before to the other editions without one of their
own, so every edition keeps the title it was released under. A box set's edition may have a title too: the set's
other title, never its books'. _Fill in from another catalog_ by an Audible or Amazon page puts the title that site
sells it under on the edition when the book has another. Imports find the book by any of its titles
([Matching](imports.md#matching)), and removing it keeps every one of them out of later imports.

The book's ids in other catalogs each have a field, which takes the id or the address of the book's page there. The
Hardcover book field takes, since the Hardcover app doesn't show the id, the address of the book's page
(`https://hardcover.app/books/the-salt-road`) or of one of its editions' pages: the page looks the book up on Hardcover
and puts its id in the field when you leave it. That needs your Hardcover API token, saved on the _Import & sync_
page (see [Hardcover](hardcover.md)). The Goodreads book field takes the id of the book's work on Goodreads (all its
editions), or the address of its page (`https://www.goodreads.com/work/editions/99`); the AudiobookDB, Open Library, ISFDB, BookBrainz and
Wikidata book fields likewise take the id of the book's work (title, item) there or its page's address, and show just the id when you leave them. Several authors, or several narrators or publishers of an
edition, are written separated by commas (`Ann Vale, Bo Reed`); each is its own entry in the author
filter. Authors and narrators may also be parted by "&" or "and", but publishers only by commas, since
many a publisher's name has an "&" in it (`Wren & Finch Sound`); a publisher the catalog already has is kept whole even
when its name has a comma. As you type an author, a narrator or a publisher, the field lists the names the catalog already has that
match the name you are typing (those starting with it first): click one, or pick it with the arrow keys and Enter,
and it takes the place of what you typed (Escape closes the list); the series field does the same. A new name is simply
typed out, and the field says so below it ("New author: ..., added to the catalog when this is saved"): saving
adds it as an author (series, narrator, publisher) of its own, and the status line names what was new. The narrator is on the edition too: the card
lists the narrators of all a book's editions, and the book's details name each edition's;
searching finds narrators and descriptions. To tie a box set to
its titles, give the edition the same ASIN (or Goodreads or Hardcover id) on each title: the details you typed on one
are copied to the others. In a book's details, each of an edition's ASINs links to the book on its site
(`audible.co.uk/pd/…`, `amazon.com/dp/…`), its Goodreads id to the book on Goodreads, and its Hardcover ids
to the edition and the book on Hardcover (`hardcover.app/id/edition/501`, an address that keeps working
when Hardcover renames the book). Every save is kept in the browser (see
[Running the app and keeping your catalog](saving.md)).

**Import & sync** (`import.html`) opens on three states, each with its one action: _Last backup_ (how long ago, in
amber when a new one is due, with **Export backup**), _Synced_ (when this browser last synced, with **Sync now**; **Set up
sync** when no server or passphrase is saved yet) and _Your server_ (_Not saved_, _Not checked_ until you check or save it,
then _Answering_ or what went wrong, with **Settings**). Then _Catalogs_, a card each (Audible, Goodreads, Hardcover,
AudiobookDB) with its mark, a line on what it needs (_Needs your API token_, _Needs your server_, _API token saved_) and
only what it does: **Import CSV** (with the site the export is from), **Download CSV**, **Compare shelves**, and **Add
key** or **Change token**, which opens the field of your key (shown already while the catalog can't be asked without
it). Then _Backups and devices_: Backups, Your server, Sync between devices and Set up another device. Every longer
note is behind its _How this works_. An import, a comparison of your shelves and Merge of a backup open over the page
(full screen on a phone; on a larger screen a sheet as tall as what it shows, up to the window's height), with a step
line (Pick, Review, Apply), and **Apply** (or **Merge**) and **Cancel** at the foot; Esc or the close button
at the top closes it, changing nothing.

**Back up and move the catalog**: **Export** on the _Import & sync_ page downloads a backup with the
books, the series info, the author, narrator and publisher info, the list of books imports must skip and the pairs marked
**Not duplicates** (`{"books": [...], "seriesInfo": {...}, "authors": {...}, "narrators": {...}, "publishers": {...}, "excluded": [...], "notDuplicates": [...]}`).
**Restore** replaces the catalog with one. Backups from before series info was exported (a plain list of
books), or before the author info or the exclusions were, still work and keep what the catalog has; the
backup's exclusions and **Not duplicates** marks are added to the ones it already has. When both
catalogs have changed, merge the backup instead: see [Merge a backup from another device](backups.md).

**Tidy up** (`tidy.html`) is everything that fixes the catalog, on one page. Its top is a summary, a row each with a
count and what to do: _Possible duplicates_ (**Review**), _Box sets to keep as their titles_ (**Preview**), what
**Check** found (its errors, and the warnings to look at) and _Excluded from imports_ (**Show**). Under it a section
each: Possible duplicates, Box sets, Check, Excluded and Gaps (`tidy.html#duplicates`, `#boxsets`, `#check`,
`#excluded`, `#gaps` go straight to one). It holds the whole catalog, as finding duplicates and every count go
through all of it. The old _Duplicates_ and _Stats_ pages open their sections of it.

**Check the catalog**: **Check** on _Tidy up_, run as the page opens (and again with **Check again**), lists errors and warnings (a series
untidy name, a link to the wrong site...).

**People**: _People_ (`people.html`) lists the authors (`#authors`, the first tab), narrators (`#narrators`) and
publishers (`#publishers`), each with their monogram (their initials on colors picked by their name), how many books
they have, and whether their name is another kind too (_1 book, narrates too_); the search box narrows the tab shown.
Each has a page (`author.html`, `narrator.html`, `publisher.html`) with their monogram, the other kinds they are
(_Narrates too_, linking to that page), a bio, their website and other links, their ids in other catalogs as chips
(Audible, Goodreads, Hardcover, ...), **Edit** and, for an author, **Edit their books**, then their books as covers by
series. Their names on the books link there. See [Authors](authors.md) and
[Narrators and publishers](narrators-publishers.md).

**Edit a series and its books**: press **Edit** at the top of a series' page (open it from the _Library_). The
_Edit_ page lists the series and every book in it down its left side; pick one to edit its fields (a book's title,
authors, number, genres, dates listened and its ids) and its editions beside the list, and see what the other catalogs
you set up have for it, to pick. **Edit their books** on an author's page does the same for their books, and a
book's **Edit** for that book. See [Editing books and series](editing-series.md) for the page, and for merging,
splitting and removing editions there.
Nothing is saved until you press **Review & save**, which lists every change, and then **Save**.

The series' own fields include how many books are released, the combined **Series status**, the note and
the series' ids on Audible, Goodreads, Hardcover, AudiobookDB, ISFDB, BookBrainz and Wikidata (the id, or the address of the series'
page there, `https://www.audible.com/series/…/B0…`, `https://www.goodreads.com/series/90001`,
`https://hardcover.app/series/the-lantern-coast`, which Hardcover is asked to turn into the series' number; the series links to each).
When you leave a field holding an address it shows just the id, and an address pasted into another catalog's field moves to that one's.
Every field is optional, and clearing them all keeps nothing about the series. Save checks the same rules as **Check**.
Changing the series' name renames it on every book in the series.
Renaming it to a series you already have moves its books into that one; the review says so, and what the
page has replaces what the other series has.

A series is an entry of its own: it stays when no book is in it any more ("No books yet" in the _Library_), until you
remove it. **Remove series** on its _Edit series_ page takes it off its books, which stay in the catalog without a series
or a number in it, and removes it; the first press says how many books it changes, the second does it.

**Find books missing from a series**: when a series has a released total, its card in the _Library_ names the
numbers you don't own (_3 of 7, books 3, 5–7 missing_, and dotted marks on its strip), and the series' own page lists
each as a dashed row. A boxed set (`"4-6"`) counts for every number in it, but not as one more book owned; a
novella such as `"2.5"` doesn't count for book 2. The **Missing books** chip in the _Library_ shows only those
series, and _Home_ lists the numbers missing from the series you are listening to or waiting on. Series whose total
is `"many"`, or that have no release info, are left out (Home lists those you listen to as having no total yet).

**Keep track of where you are with a series.** Use **Series status** beside **Edit** on the series page.
Choose _Waiting for the next book_ if you're caught up with an ongoing series, or _Finished listening_ if you've
listened to a complete series. _Listening now_, _Paused_, _Planned_, and _Dropped_ are available for ongoing
and complete series and for series whose release status is unknown. Use _Ongoing_ or _Complete_ to record
release status alone.

Choosing a status on the series page saves it immediately and offers **Undo**. The same field is in **Edit series**.
Starting an unheard book moves its series to _Listening now_ when it is planned, caught up, or has no listening
status. The same rules apply when you change a book's
listening details in **Edit**. When your listens cover the recorded release total, the series can move to
_Waiting for the next book_ if it is ongoing or _Finished listening_ if it is complete. Listens with unknown dates
count, and a box set covers the titles it contains. Marking a book as _Not yet listened_ reopens a caught-up series
if that leaves a released title unheard. Stopping a book can return a caught-up series to waiting. A series with
unheard releases stays in _Listening now_ between books.

You can change the series status by hand at any time. _Paused_ and _Dropped_ are kept until you change them,
and a status chosen in the same save as a book edit takes precedence. **Undo** also restores the previous series
status if it still has the status set by the book action.
The **Series status** filter in the _Library_ can find any ongoing or complete series, a particular listening
state, or series with no listening status. _Home_ shows the next book of the series you are listening to
and the books missing from series you are listening to or waiting on.

The status line says what an action did for a few seconds; an error (one starting _Not saved_, say) stays
until the next message or until you press **Dismiss** beside it. Screen readers read it out.

**Remove a book for good**: press **Edit** on the book's page, then **Remove book** at the end of its
_Edit_ page; the first press says what it does, the second takes it out of the catalog (with any changes not saved
yet), opens its series' page (or the Library's books) and adds it to
the import exclusion list, as the ASINs, Goodreads ids (`Goodreads 4242`) and Hardcover
ids (`Hardcover 501`) of its editions, and as `Title | Author`, so no later Audible, Goodreads or Hardcover
import brings it back. Backups carry the list (`excluded`), one entry per line: an ASIN,
`Goodreads 4242` (a bare number is read as an ASIN), `Hardcover 501` or `Title | Author`. An entry
`ISBN 978-0-00-000000-2` (or just the ISBN-13) skips every imported book that carries that ISBN, in any of its editions' forms (so
an ISBN shared by a boxed set skips all its books); a bare 10-character ISBN counts as both an ASIN and an ISBN.
An ASIN is read in any case (`b0…` is `B0…`). A line that is none of these (a title without `| Author`) is kept
as written but keeps nothing out, and **Check** names it.
Removing a book in the page does not add its ISBNs, since another book may share them. An edition removed
on the _Edit_ page can be kept out too, with entries that start with `Edition` (`Edition B0…`,
`Edition ISBN 978…`, `Edition Goodreads 4242`, `Edition Hardcover 501`): imports leave that edition out, but its book
still matches and gains everything else. To let an import add something again, press **Show** under
_Excluded_ on _Tidy up_, which lists every entry, and **Remove** it there.

**Merge duplicates**: _Possible duplicates_ on _Tidy up_ (its link's badge shows how many it found) lists books that look like
one title entered twice, found the way an import matches books (same author, series and number,
or same author and title, forgiving Audible's long titles); books that only share a box set's edition
are not duplicates. What the entries have alike is said once above them; for each pair, pick the title, author and series to keep where they
differ; genres, dates listened and editions are combined (an edition with the same ASIN, Goodreads id or ISBN
as one already kept fills it in). **Merge into one** keeps a single book and removes the others, without
adding them to the exclusion list, since the kept book carries their ids and imports find it. **Not
duplicates** stops offering that pair. To merge two books the list misses (say, an
author spelled two ways), pick **Merge with another book** under **More** on one book's page and search for the other (by title, author,
series or ISBN, as the catalog's search does); picking it opens _Possible duplicates_ with the two (`tidy.html#merge=…`).

When the merged entries' editions don't disagree on an ASIN or Goodreads id (typically one book
imported from Audible with its ASIN and from Goodreads with its Goodreads id), they become one edition
with both ids; untick _Make the editions one edition_ to keep them separate. Where they disagree on a
detail such as the length, the first entry's value is kept. A box set's shared edition is never
joined this way. Books merged before this, or that got two such editions some other way, are listed
under _Editions that look like one_: **Make one edition** joins them, **Keep separate** stops
listing that book. The _Tidy up_ link's badge counts both.

Both marks are kept in the browser with the books they name, so they still hold after you retitle a
book; backups carry them by title and author (`notDuplicates`), so Restore and Merge bring them to
another browser. Like the exclusion list, they are only ever added to.

**See what is missing**: _Gaps_ on _Tidy up_ shows, for books, editions, series, authors, narrators, publishers and
places, how much of each has each value worth filling in, as a bar filled that far and its share: an id in any external
catalog (a book's own or one of its editions'); a book's editions, genres, place and date listened (a book without one has an
unknown date, not one you never listened to); an edition's ASIN, ISBN, narrators, publisher, release date, length and
description; a series' number of books and status; and a person's bio. Open a line to list the ones without it (the
first 100), each linked to where it is filled in: a book's (and an edition's) or a series' _Edit_ page, a person's or a
place's page, whose _Edit_ or _Fill in from another catalog_ adds what is missing. A box set's edition counts once.
Below, _In external catalogs_ counts how many of each have an id in each catalog (every Audible or Amazon site together;
a book counts its editions' ids too), in a table that scrolls in its box on a phone. Gaps only read the catalog.

**ISBNs**: both importers store the ISBN in the export (Audible Library Extractor's `ISBN10` and `ISBN13` columns,
Goodreads' `ISBN` and `ISBN13`) on the edition they import. An edition has one ISBN: two different ISBNs are two
editions, so a second one becomes an edition of its own. Edit them in the page under _Editions_
(`978-0-00-000000-2`, or `0-306-40615-2`; stored as ISBN-13; several ISBNs in one card's field are that many editions). The same ISBN may be on several books, e.g. each
book of a boxed set. Searching the library for an ISBN, typed any way, finds the books that carry it;
searching for an ASIN, a Goodreads id or a publisher works too.

**Link to a series, a book or a search**: the address after the `#` says what a page shows, so
you can bookmark it, share it with yourself or reload it: `series.html#series=…` (a series, from its name in the
list), `series.html#standalone`, `library.html#q=coast&missing` (the series searched, only those with gaps), `library.html#reading=waiting` (the series
you are waiting for the next book of; `reading=none` for those with no listening status),
`book.html#book=…` (a book's page: its title on its card links here, as do the other titles of a
box set on theirs), the Library's books with the search, filters and order: `library.html#view=books&q=quenby&genre=Fantasy&read=2023`
(`read=undated` for books with no date listened), and People's tabs, `people.html#narrators`. The browser's back and forward buttons step through what
you looked at: each series, book and filter you pick is one step, and so is a search, however
many letters you type. A series or book is named in the address by the id the catalog keeps for it, so
the link still works after you retitle the book or rename the series; an address with the name or title
(`series.html#series=The+Lantern+Coast`, `book.html#book=The+Salt+Road`) opens it too. The addresses of pages that
moved still work: the list of series that `index.html` was (`index.html#q=…&missing&reading=…`) opens the _Library_,
and `index.html#series=…`, `index.html#standalone`, `index.html#books…` and `index.html#book=…`, from when it showed
it all, open the series' page, the Library's books and the book's page; `books.html#…` opens the Library's books with
its search and filters (`library.html#view=books&…`), and `authors.html`, `narrators.html` and `publishers.html` their
tab of _People_. An author's, a narrator's or a publisher's page is `author.html#a=…`, `narrator.html#n=…` or
`publisher.html#p=…`; the addresses from when their lists showed them too (`authors.html#a=…` and the like) open it as
well.

**Save a book to listen to later.** New books you add by hand start as _Not yet listened_. To change an existing
book, open **Edit** and choose its _Listening status_. For a book with dates, clear the dates first to make this
choice available. Choose _Listened_ with the dates blank when you remember finishing the book and the date is
unknown. In **Library → Books**, choose _Not yet listened_ from the _Listening status_ filter to find your queue.

**Keep track of when you listened to a book**: edit the book and fill in _Listened_
(`2024-03-15`, or `2024-03` / `2024` if you don't remember the day; several dates, comma separated,
for a second listen), or press **+ Listened today** under it. Quicker: open the book (its title) and press **+ Listened today**
under its title, which saves at once and offers **Undo** for a few seconds. The date shows on the book, and in the
Library's books the listening filter picks books listened to in a given year or books listened to on an unknown date. The
order chip sorts them by _Recently listened_ (the latest date listened first; books without one follow in series
order) or _Recently added_ (the books an import or _+ Add a book_ added last first) instead of by series; the address
keeps it (`library.html#view=books&sort=read`). _Home_ shows the last ones you listened to. A Goodreads import
fills in its _Date Read_ on books that have no dates yet (Goodreads keeps only the latest one); it never
changes dates you already have. A finished book imported from Audible or Goodreads without a date counts as
listened on an unknown date.

**Keep track of the book you are listening to now**: open the book and press **+ Start listening** under its
title. The book's page then shows, on a tinted card under its title, since when you are listening to it, and a _Place
in the book_ field: type where you are (`3:12:45`, `12:45` or `3h 12m`) and press **Save place**. When the book has a
length (its editions with one all agree on it), a bar shows how far in that is, with the place, the share
(`30%`) and the whole length. **Finished today** adds today to its dates
listened and ends it; **Stop listening** ends it without a date. Each saves at once and offers **Undo**. The book's
Edit page has the same as _Listening since_ (with **+ Today**) and _Place in the book_; empty both to end it. _Home_
opens on it, with the same bar, field and buttons. The book's card says _Listening now_, its series' tracklist marks
it, and in the Library's books the _Listening now_ choice of the listened filter lists the books you are listening to
(`library.html#view=books&read=reading`). Goodreads exports put books you have yet to finish on _to-read_ or
_currently-reading_, depending on whether you are listening to them now. Hardcover and AudiobookDB Read shelf
exports include books you have finished, including those with an unknown date.

**Your shelves on Hardcover and AudiobookDB follow along**: with your key for one saved (and, for AudiobookDB, your
server), **+ Start listening** (on the book's page or on _Home_) puts the book on your shelf of what you are
listening to there (Hardcover's _Currently Reading_, AudiobookDB's _Currently Listening_), and **Finished today** or
**+ Listened today** on your _Read_ shelf (AudiobookDB's _Listened_), with today as a read on Hardcover. It is sent a
few seconds later, once the change's **Undo** is gone (or at once when you leave the page), so an undone change
sends nothing, and starting then finishing a book sends only the finish. Only a book with an id on that catalog
(its book id, which Compare finds) is updated; **Stop listening** leaves your shelves as they are. The status line
says what was done, or what went wrong. Hardcover also updates the current read when you save or clear your
place on _Home_, the book's page, or in Edit. Each catalog's card on Import & sync has a checkbox to turn off
its automatic updates.

**Goodreads**: import from and export to Goodreads; see [Goodreads](goodreads.md).

**Hardcover**: compare the catalog with your Hardcover shelves, take books from them and put books and dates listened on them; see [Hardcover](hardcover.md).
