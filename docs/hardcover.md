# Hardcover

The catalog can compare itself with your shelves on [Hardcover](https://hardcover.app), take books and
values from them, and put your books and dates listened on them, through Hardcover's API. Make a token on Hardcover (**Settings → Hardcover API**, `hardcover.app/account/api`)
with the scopes `read:me`, `read:catalog`, `read:library` and, for exports, `write:library`.

The _Import & sync_ page has a **Hardcover** card, and the page asks Hardcover itself. Its line says _Needs your API
token_ until you save one: paste the token in the field under it and press **Save token** (later **Change token** opens
the field again): it is kept in this browser only, never put in a backup or sent anywhere but to
Hardcover, and **Remove token** forgets it. Only save it on a device that is yours. Any other page on the
same site can read it too: on GitHub Pages every project site of an account (`<name>.github.io/...`)
shares one site, so host the app on its own (sub)domain if you publish other pages there.

**Compare** reads your Hardcover shelves (it changes nothing, here or on Hardcover) and shows them beside the
catalog, the way an import does ([the comparison](imports.md#the-comparison)).
A series' or an author's books are compared with Hardcover on their _Edit_ page ([Editing books and series](editing-series.md#other-catalogs)),
which reads only that part of your shelves, so it is quicker: the books there of the series or author, and the
Hardcover books your books of it are found to be (so a book Hardcover files under another spelling, or a series
spelled `Gull Isle Series`, still counts). Hardcover finds a series or author by its number, which comes from the
Hardcover id in its form, from a series or author there named exactly as yours, or from your books of it that
Hardcover knows. Its books not on your shelves there (and the dates listened Hardcover lacks) are offered under _Other
catalogs_ to tick, and sent when you save ([Your shelves there](editing-series.md#your-shelves-there)). The comparison
on _Import & sync_ has more groups for Hardcover:

- **Not on your Hardcover Read shelf**: your books Hardcover knows (by an id, ASIN, ISBN or Goodreads id) that
  aren't on your shelves there, with their dates listened. Unticked: tick a book to put it on your _Read_ shelf.
  A book you are listening to for the first time (no date listened yet) isn't listed.
- **Dates listened Hardcover lacks**: books on your _Read_ shelf there without some of your dates listened. Unticked:
  tick a book to add those dates on Hardcover.
- **Save the Hardcover ids found**: ticked, it keeps the Hardcover book and edition ids found for your books,
  so later comparisons and edits find them at once.
- **On another Hardcover shelf, left alone** and **Not found on Hardcover** list the books that can't be put on
  your _Read_ shelf, and how many dates listened have no day (a Hardcover read needs one).

**Apply** first takes what you ticked into the catalog and saves it, then sends what you ticked to Hardcover;
nothing is sent unless you ticked it. If another tab saved an edit since you compared, nothing is changed or
sent: compare again. While it runs (and while it compares), a banner on top shows what it is doing (reading your
shelves, finding your books on Hardcover, putting them on your shelf...), how far it has got (`12 of 40`) and how
long it has been going. Stay on the page until it is done sending: leaving the page, or opening another page of
the app, stops it, so the browser asks first. Stopping early loses nothing. The books already sent stay on
Hardcover, and comparing again shows what is still missing, since nothing already there is added twice. If the
browser can't reach Hardcover at all (offline, or Hardcover refusing a request from a web page), it says so.

**A book's Hardcover id from its address.** The Hardcover app doesn't show ids. On a book's _Edit_ page,
paste the address of the book's page (`https://hardcover.app/books/the-salt-road`) or of one of its editions' pages into the book's _Hardcover_ field, and the page asks Hardcover for the
book's id with the same token when you leave it. An edition's
address in an edition's _Hardcover edition_ field needs no lookup: it holds the edition's id.

**Filling in a book.** The _Edit_ page's _Fill in from another catalog_ (a book's, or a new one's) takes a book's or edition's page on
hardcover.app, an Audible or Amazon page, a Goodreads edition's page or an ISBN, and fills in the book from
Hardcover with the same token: the title, authors, series and number, and an edition (the one named, or the
book's audiobook edition) with its narrators, ASIN, ISBN, publisher, release date and length. See
[Edit in the app](workflows.md).

**A series', author's, narrator's or publisher's Hardcover id.** These are kept by their number on Hardcover too
(linked as `https://hardcover.app/id/author/4101`, which keeps working when Hardcover renames the page). Their pages'
addresses have a name in them instead (`https://hardcover.app/authors/marisol-quenby`), so when you paste one, or
the name alone, into the Hardcover field of a series or a person, the page asks Hardcover for the number as
soon as you leave the field (or when you save), with the same token; meanwhile the field shows the name alone. If Hardcover can't be asked (no token saved,
offline, the token refused), the name is kept instead and the status line says so; it links to the page by its
address until Hardcover renames it. Saving it again later, with Hardcover reachable, swaps it for the
number. A name Hardcover has no page for is refused. Entries saved before Hardcover ids were numbers keep their
names until their form is saved.

- **From Hardcover**: the books on your Hardcover _Read_ shelf are compared like any import (see [How imports avoid clobbering your edits](imports.md)).
  A book shelved as an audiobook edition on Hardcover is added if it is new; a book you have there in another
  format, or without an edition picked, only fills in a book you already have. Each gets Hardcover's book
  id (`ext.hardcover` on the book) and an edition with Hardcover's edition id (`ext.hardcover` on the edition), the ASIN (as amazon.com's, the site Hardcover uses), ISBN, narrator, publisher, release
  date and length Hardcover has, and every finished date of its reads (Hardcover keeps them all, so a book you have
  gains the dates it lacks; `2024-03-15` counts as there when you have `2024-03`). A book on Hardcover with
  no finished date gets none, which here means the date is unknown. A box set on your Hardcover shelf, found
  by its edition on your titles, gives its dates to each of those titles, and is added as their collection
  when they are numbers in a row of one series ([Box sets](imports.md#box-sets)).
- **To Hardcover**: the comparison finds each of your books without a Hardcover book id by its editions' Hardcover id, ASIN, ISBN
  or Goodreads id, saves the book's id on the book and the edition's on the edition (an ISBN or
  Goodreads id only gives the book's id, since it is often the print edition), and the books you tick that aren't on your Hardcover shelves yet go on _Read_, with
  each date listened as a Hardcover read. A book already on _Read_ that you tick gains the dates it lacks. A box set is one
  Hardcover book, so titles that share its id go on Hardcover once; a title with its own Hardcover book
  id goes on as that book. An edition is only sent with a book when Hardcover says it is an edition of
  that book, so a box set's edition on a title with its own book id is left out. A book with no date listened goes on _Read_ without a
  read. Dates without a day (`2024-03`) can't be sent and are counted; books Hardcover can't be found by
  are listed: give them a `Hardcover <edition id>` in the edit form (the number in the edition's address).

**Maybe not audiobooks.** Hardcover says of each edition whether it is an audiobook, a print book or an
ebook, so the comparison lists what may be a data problem:

- _in this catalog_: your editions whose Hardcover edition id, ASIN or ISBN is a print book's or an ebook's
  there (an ASIN may be a Kindle edition's, an ISBN the paperback's). Such an edition is never sent to Hardcover,
  nor saved as an edition's Hardcover id: the book goes on _Read_ without it. It often comes from an import
  that took the edition picked on Goodreads or Hardcover (the default, print one) for your audiobook. Correct it
  in the book's form, or with what the comparison offers below it: when comparing every book, ticks (none
  ticked at first; _Take out all_ and _Fill in all_ tick each one); on a series' or an author's Edit page,
  **Take** on the edition's card, which changes the book's fields until you save
  ([Editing a series](editing-series.md)):
  - _Take out what it has of that edition_: the values your edition shares with that print book or ebook
    there (its Hardcover id, ASIN, ISBN, publisher and release date), and only while they are still the
    same. Narrators, length and everything else stay. An edition left with nothing is removed.
  - _Take those out and fill it in from the audiobook edition on Hardcover_: that, and then what it lacks
    from the book's audiobook edition there: the one your edition's other ids (an Audible ASIN, say) name,
    else the book's only one. It isn't offered when the book has several and none is named (give the edition
    its ASIN first), when it would disagree with an id the edition keeps, or when the book already has it.

  A box set's edition is put right on each of its titles. Apply (or Save on the Edit page) keeps it here;
  nothing is changed on Hardcover.

- _on your Hardcover shelves_: books on your _Read_ shelf with a print or ebook edition picked. Their edition
  fills in nothing here; pick the audiobook edition on Hardcover.

Each links to the edition on Hardcover. Nothing in either list is changed until you tick or take it.

Nothing is ever changed or removed on either side: a book on another Hardcover shelf (_Want to Read_,
_Did Not Finish_, ...) is listed and left alone, and ratings and reviews are not touched. (Starting and finishing
a book does move it between shelves there: see below.) Running it again
only does what is still missing. Hardcover allows 60 requests a minute, so the page asks once a second;
a first export of a large catalog takes a few minutes.

## As you listen

With your token saved, **+ Start listening** on a book's page or on _Home_ puts the book on your _Currently Reading_
shelf on Hardcover, and **Finished today** or **+ Listened today** moves it to _Read_ with today as a read (a book not
on your shelves yet is added, as your edition there when it has its Hardcover edition id). It is sent once the
change's **Undo** is gone, a few seconds later; an undone change sends nothing. Only a book with a Hardcover id is
updated, and **Stop listening** changes nothing there.

**Save place** on _Home_ or the book's page sends the exact listening time to the current read on Hardcover
after **Undo** expires. Changing _Place in the book_ in Edit sends it when **Save** succeeds. Earlier positions
and 0:00:00 are valid, and clearing the field clears the current read's listening position.

Turn these updates off with _Update my shelves here when I start a book, save my place, or finish a book_ in
Hardcover's card on Import & sync ([Your shelves follow along](workflows.md)).
