# Editing books and series

**Edit** at the top of a series' page, beside `+ Add a book`, opens its _Edit_ page (`edit.html#series=<id>`), the
Workbench: the series and every book in it on one page, with what the other catalogs have for them. Everything is
edited in place, and nothing is saved until you press **Review & save** and then **Save**.

## The page

A bar on top stays in view as you scroll: **Discard** (back to where you came from, saving nothing), what you are
editing (_Editing The Lantern Coast_), the catalogs to ask as their marks, **Ask the catalogs**, and how many changes
there are with **Review & save**, in ink once there is one.

Down the left side is the list of what there is to edit: **Series details** first, then each book with its small
cover, its title and its number, in series order, and **+ Add a book** (which adds one to the series, once your
changes are saved or discarded). Pick one, and its fields show beside the list; the others keep what you typed. A book
you changed has a dot, red when a field of it can't be read; a book the other catalogs have something for shows their
marks; the books they have that you lack are dashed rows, each with a tick (see [Other catalogs](#other-catalogs)).
When you change a number, the list moves the book into its new position and keeps it selected. This also works for a book you’ve ticked to add.
On a phone the list is a picker above the fields, and the changes with **Review & save** float above the tab bar.

**Edit their books** on an author's page opens the same page for every book by them (`edit.html#author=<id>`),
each with its series and number among its fields and its series named in the list; the author's own name, bio and
links stay in their form.

**Edit** under a book's title on its page opens it for that book alone (`edit.html#book=<id>`), with its series and number
among its fields and no list beside them, and `+ Add a book` (on _Home_, the _Library_ and a series' page) for a new one
(`edit.html#add`). See [One book](#one-book).

## The series

**Series details** includes the name (a new name renames it on every book in it), how many books are released,
the **Series status** that combines your listening progress with whether more books are expected, a note,
its ids in other catalogs (_In other catalogs_ shows a field for each catalog it has an id in, and **+ Add an id** the
field of another), and links to other pages about it, one per line (a catalog's page among them goes to its id field
when that is empty, which then shows). **Open its page** opens the series' page. **Remove series** takes it off its books and removes it; it
asks you to save or discard your changes first. Each detail is optional. You can also set **Series status** next to
**Edit** on the series page. See [Everyday workflows](workflows.md).

**Ask the catalogs** (in the bar on top, below) also asks the other catalogs what they have about the series: its
id there, how many books it has, whether it is complete. A catalog the series has an id in is asked by that id;
one where your books of the series have ids (Audible by your editions' ASINs, AudiobookDB and Hardcover by your
books' ids there) is asked which series those books are in; and Wikidata is searched for the name. Audible and
AudiobookDB need [your server](server.md) and Hardcover your token; a catalog that can't be asked is named, with
what to save. What they have that the panel lacks is listed below its fields, each value with a tick and a link to check
it by. What a catalog found by your books is ticked; what it found by the name alone is not, as it may be another
series of that name. Nothing is changed by asking: **Add the ticked** puts those values in the panel's empty
fields (nothing you have there is ever replaced), where you can still change them, and **Review & save** lists
them with your other changes. Nothing about the series is sent to any catalog.

## A book

A book's fields are under its title, with its number and how many editions it has, and **Open its page**:

- **Book**: its title, authors, number in the series (and on an author's or a book's page, its series), genres and
  places.
- **Listening**: the dates you listened to it, with **+ Listened today**, and the book you are listening to now:
  _Listening since_ (with **+ Today**) and _Place in the book_.
- **In other catalogs**: a field for each catalog it has an id in (Goodreads, Hardcover, Open Library, ...), and
  **+ Add an id**, which lists the others: pick one for its field. A field you typed into stays as the page draws the
  book again, and so does one a catalog's id was taken into.
- **Links**: other pages about it, one per line.
- **Editions**: a card each (below).

A field that changed is marked, and one that can't be read (a date such as "last spring") is named on the book, marked
and stays visible until you fix it. You can keep editing the other fields. Review & save takes you back to the error.

## Its editions

Each edition is a card, closed at first, told apart by its description (a short name for it, such as `UK edition` or `Full cast`); without one, by its narrators; without those,
by its ids. Its publishers, release date, length and ids follow. An edition a box set shares with other
books of the series says so: a change to it changes it there too.

Open an edition to edit its title (only when it was released under another title than the book's),
narrators, publishers, release date, length, ISBN, description, links and each of the ids it has (an edition's page on a
catalog typed among its links goes to its id, or to **Another id**). **+ Add an id** shows **Another id**, which takes
the address of the edition's page on any catalog, or, with its catalog picked above it, the bare id, and becomes
a field of its own.

- **Merge with…** lists the book's other editions that can be one with it (none of their ids disagree:
  two ASINs on one site, or two ISBNs, are two editions) and makes them one, keeping what the first has.
- **Split** moves the fields you pick to a new edition, and copies those you pick onto both; its links stay on
  the edition kept.
- **Remove edition** takes it off the book. Tick **Don't let imports add it again** to put its ids on the
  exclusion list as `Edition` entries: imports then leave that edition out, but its book still matches by
  its other editions or its title and gains everything else. **Show** under _Excluded_ on _Tidy up_
  lists every entry, and **Remove** takes one off.
- **+ Add an edition** adds an empty one to fill in.

## One book

A book's _Edit_ page has the book's fields, with no list beside them, and above them:

- **Fill in from another catalog**: paste the address of the book's page on a catalog (Open Library, Wikidata,
  Hardcover, Audible, Amazon, Goodreads, AudiobookDB), its ISBN, or (with your server saved) its title, and press
  **Fill in** (or Enter). The book's empty fields are filled in from it, and its edition goes into the edition
  that is the same, else in the gaps of one it fits, else becomes an edition of its own; nothing you typed is
  replaced. [Everyday workflows](workflows.md) says which catalogs answer what.

And at the end of the page:

- **Remove book**: the first press says what it does, the second takes the book out of the catalog and adds it to
  the exclusion list, so imports skip it, and opens its series' page (or the Library's books).

A new book (`+ Add a book`) starts with the series and author of where you were, and no editions: **+ Add an
edition** adds one. It needs a title and an author. No other catalog is asked about it until it is saved; Save
adds it and opens its page. **Discard** goes back to the series or the books.

The other catalogs are asked about a book by its series (or, in none, by its first author), as they would be on that
series' page, but only the book itself is shown: the books it lacks are on its series' page.

Everywhere on the page, the author, series, narrator and publisher fields list the names the catalog has as
you type, and say which names are new; **+ Listened today** under _Listened_ adds today's date; and an edition released
under another title than the book's (its _Released as_) has **Use as the book's title**, which makes that title the
book's and gives the book's title before to its other editions.

## Other catalogs

The bar on top has the mark of every catalog you have set up, each a tick, and **Ask the catalogs** asks those ticked
about the series' (or author's, or book's) books: Hardcover with your token, AudiobookDB through your server's catalog proxy, and Audible
through it too (a series only). Nothing is asked until you press it, so a small edit doesn't wait on them. Each is
read as its **Compare** on _Import & sync_ would read it, but only for these books, and nothing is sent to any
catalog unless you tick it (see [Your shelves there](#your-shelves-there)). A book's own Edit page asks about that book alone, not the rest of its series or its author's books, so
it offers no other books. Untick one (its mark dims) to leave it out: it stays left out in this browser until you tick it again. A catalog that can't
be asked is dimmed, its tooltip says why (no token, or no server saved), and the line under the bar says how many
can't be, with the reasons behind **Why**; once asked, that line says what each catalog read. **Ask again** asks those ticked once more (after you add an id
to a book, say). On a series' page it also asks about the series itself, listed under its fields (see
[The series](#the-series)).

Each suggestion stays with the book and edition compared. **Take** adds the values shown and keeps your other edits.
If you change an id used for a match, the affected catalog’s suggestions for that book and its shelf actions
are set aside. **Ask again** checks the new id. If a title or series position points to a different book id,
the page shows both ids so you can check the match.

**Ask again** keeps your edits to ticked new books it can still identify. If one disappears, the page keeps the
previous results and your drafts. Save or untick that book before asking again. Check the ids and shelf actions
you want to keep after each new search.

What they say is shown on the books, and nothing of it is taken until you pick it and save:

- **Under a field**, each value a catalog has that differs from yours, with the catalogs that have it
  (`9h`, marked with the icons of the catalogs that have it: each site's own icon, loaded from it, else a short
  mark such as **Hc** for Hardcover). **Use** puts it in the field; it is a change like any other you type, and the
  value the field holds says _In use_. Under the series' name, the names the catalogs give it.
- **Links** to the book's page on each catalog that has it, and which don't (`not found on Audible`), under _In other
  catalogs_.
- **On the book**, under _In other catalogs_: what a catalog would change on the book itself (its ids, dates listened,
  genres, ...), as an import would take its book in. **Take** puts it in the book's fields.
- **On an edition's card**: what a catalog would change on that edition (its ids, cover, narrators, length, ...),
  each with **Take**, and a catalog's note that it may be no audiobook (a print book or ebook there, or an ASIN
  Audible doesn't sell). Where Hardcover has it as a print book or ebook, **Take** below the note takes out the
  values the edition shares with that one (its ids, ISBN, publisher, release date), or those and then what it
  lacks from the book's audiobook edition there ([Hardcover](hardcover.md)); an edition left with nothing goes.
  A closed edition says so on its summary: **to review**, with the catalogs' icons, and **not audio?**.
- **Another edition**: an edition a catalog has that is none of yours, under the editions. **Add** adds it, as an
  edition listed there may not be yours.

Among your books in the list, in series order, dashed rows are the catalogs' books that none of yours are (_On Hardcover,
not yours_), each once with the catalogs that have it: tick one, in the list or on its own page (**Not in your catalog**),
to add it when you save (and pick whose, when several have it). The books a
catalog only lists in the series (on AudiobookDB, those not on your shelves; on Audible, the numbers you have
none of) are there too, with a link to their page. AudiobookDB's are read from it only when you tick one, so
ticking may take a moment; one it can't read is unticked again, saying why. A book ticked shows its whole form,
filled in as the catalog has it, with its editions: change anything before you save, and it is added as you left
it (picking another catalog's starts it again from theirs; unticking drops it). **From the catalogs**, at the end of the
list, lists each missing id separately. Each row names the series, author, narrator or publisher,
the catalog and the exact id. A series row can also show the number of books released. Tick the rows to keep.
**Review & save** lists the same entries and values. The series fields take precedence.

An edition you keep out of imports (an `Edition` entry, as **Remove edition** below puts) offers nothing: its
values aren't shown beside the fields and taking its book leaves it out. A book lists those editions behind
**excluded editions**, to see what they are; **Show** under _Excluded_ on _Tidy up_ lets them in again.

### Your shelves there

Under **From the catalogs**, at the end of the list (on a book's own page, under its fields), each catalog with shelves of yours (Hardcover with your token, AudiobookDB with your API key)
lists the books shown that it has but that aren't on your shelves there: **Put … on your Read shelf** (on Hardcover
with your dates listened; AudiobookDB's _Listened_ shelf), and on Hardcover **Add the dates listened … to …** for a book
already on your _Read_ shelf there without some of them. Each is unticked: tick the books to send. **Review & save**
lists them with your other changes, and **Save** sends them once the catalog is saved, with a banner on top while it
goes; the status line then says what was put there, and names any book that didn't go through. Leaving the page
while it sends stops it, so the browser asks first; nothing already there is added twice, so ask again and tick
what is still missing. As on _Import & sync_, sending only adds: nothing is taken off a shelf or changed there.
See [Hardcover](hardcover.md) and [AudiobookDB](audiobookdb.md).

## Saving

**Review & save** opens a sheet over the page that lists every change, book by book: the fields, and each edition
added, changed or removed. While it is open the page can't be changed, so **Save** saves just what it lists; **Back**
(or Esc) goes on editing. When a field can't be read, Review & save says so and shows its book, its edition's card
opened, and goes to the field instead. **Save** saves the
books, adds the new books ticked, and keeps the ids picked for the series and people, then returns to the
series' (or author's, or book's) page, which says what was saved, with any name new to the catalog; then sends to the
other catalogs the books ticked for your shelves there. **Discard** returns to it without saving or sending anything.
