# AudiobookDB

The catalog can find its books on [AudiobookDB](https://audiobookdb.org), compare itself with your shelves
there, take books and values from them, and put your books on your _Listened_ shelf there (AudiobookDB's Read
shelf), through AudiobookDB's API.
AudiobookDB's API doesn't answer web pages (it sends no CORS headers), so the page asks it through your own
[server's catalog proxy](server.md): save your server on the _Import & sync_ page first.

## Your API key

Finding your books and reading AudiobookDB's catalog needs no account. Reading your shelves and putting books
on them needs your API key: sign in on audiobookdb.org and make one under your account. On the _Import & sync_
page, **Add key** on the **AudiobookDB** card opens a field for it: paste the key and press **Save key** (its line then
says _API key saved_; until your server is saved it says _Needs your server_). It is kept in this
browser only, never put in a backup, and **Remove key** forgets it. Like the [Hardcover token](hardcover.md),
only save it on a device that is yours.

The key goes to AudiobookDB through your proxy, as nothing else can reach AudiobookDB from a page. The page sends
it only with the requests that act for your account (who the key belongs to, your shelves, and putting a book
on a shelf), and the proxy passes it on only to those, refuses it with anything else, never caches what they
answer, and never stores the key.

## Compare

**Compare** reads AudiobookDB (it changes nothing, here or there) and shows what it found beside the catalog,
the way an import does ([the comparison](imports.md#the-comparison)):

1. Each of your books is found on AudiobookDB: by its AudiobookDB id when it has one, else by its editions'
   ASINs (one request per book, so a first comparison of a large catalog takes a few minutes; asking again
   within a day is quicker, as the proxy keeps the answers).
2. With your key, the books on your _Listened_ shelf there are compared with the catalog's. A book you don't have
   is offered as **New from AudiobookDB**, with its title, authors, series and number, genres, and its release
   as an edition (its AudiobookDB id, ISBN, narrators, publisher, release date, length and cover). AudiobookDB shelves
   books, not releases: a book with several releases is only added when one of them is yours (by its ASIN),
   otherwise it is listed as not added: add it with `+ Add a book`, filled in from your release's address.
3. The comparison has more groups for AudiobookDB:
   - **Not on your AudiobookDB Listened shelf**: your books AudiobookDB has that aren't on _Listened_ there.
     Everything in the catalog counts as listened to, with a date or without, but a book you are listening to for the first
     time (no date listened yet), which isn't listed. Unticked: tick a book to put it on
     your _Listened_ shelf.
   - **Save the AudiobookDB ids and covers found**: ticked, it keeps the AudiobookDB ids found for your books and their
     editions (the release each one is), and for their series, authors, narrators and publishers (where
     AudiobookDB names them the same), so later comparisons find them at once and their pages link there;
     and each of those editions' cover ([Covers](#covers)). This needs no key.
   - **On another AudiobookDB shelf, left alone** (_To Listen_ or _Currently Listening_: a book is on one
     of these and _Listened_ at a time, so putting it on _Listened_ would take it off) and **Not found on
     AudiobookDB** list the books that won't be put on _Listened_. _Favorites_ and your own shelves don't count.

AudiobookDB doesn't keep dates listened, ratings or reviews, so none are compared or sent.

AudiobookDB lists only audiobooks, so unlike Hardcover and Audible its comparison has no _Maybe not audiobooks_
lists.

**A series or an author.** Their _Edit_ page ([Editing books and series](editing-series.md#other-catalogs)) compares only
the books of that series, or by that author, with AudiobookDB. The series or author is found on AudiobookDB by the
AudiobookDB id in its form, else from your books of it there. For a series, the books AudiobookDB lists in it that
aren't in the catalog are named too, to look through. With your API key, its books not on your shelves there are
offered under _From the catalogs_ (at the end of the page's list) to tick, and put on your _Listened_ shelf when you save
([Your shelves there](editing-series.md#your-shelves-there)).

## Apply

**Apply** first takes what you ticked into the catalog and saves it, then puts the books you ticked on your
_Listened_ shelf on AudiobookDB; nothing is sent unless you ticked it. If another tab saved an edit since you
compared, nothing is changed or sent: compare again. While it runs, a banner on top shows how far it has got.
Stay on the page until it is done: leaving stops it, so the browser asks first. Stopping early loses nothing,
and comparing again shows what is still missing, as nothing already there is added twice.

Nothing is ever changed or removed on AudiobookDB: no book is taken off a shelf, no shelf is made, and
AudiobookDB's own catalog (its books, people and series) is never edited.

## As you listen

With your API key and your server saved, **+ Start listening** on a book's page or on _Home_ puts the book on your
_Currently Listening_ shelf on AudiobookDB, and **Finished today** or **+ Listened today** on _Listened_ (which takes
it off _Currently Listening_, as a book is on one of them at a time). It is sent once the change's **Undo** is gone, a
few seconds later; an undone change sends nothing. Only a book with an AudiobookDB id is updated, and **Stop
listening** changes nothing there. Turn it off with _Update my shelves here when I start or finish a book_ in
AudiobookDB's card on Import & sync.

## ASINs

A release's links on AudiobookDB name the site each of its ASINs is on, so a release's ASINs are kept under
those sites (an audible.com link as `audible.com`, an audible.co.uk one as `audible.co.uk`): when _Fill in from
another catalog_ fills in a release, when **Compare** or the _Edit_ page takes one, and with the ids found for an
edition of yours that is that release, where it has no ASIN on that site yet. An ASIN another of your editions
already has stays that one's.

## Covers

AudiobookDB has a cover for most books and releases. The address of its image can't be worked out from the
release's id (as Amazon's is from an ASIN), so an edition keeps its key once AudiobookDB has given it: when
_Fill in from another catalog_ fills in an AudiobookDB release, and when **Compare** finds your book there (the
release's cover, else the book's; ticked under **Save the AudiobookDB ids and covers found**). A cover already kept
is never replaced. The book's card and page then show AudiobookDB's cover before any other, over its drawn one,
loaded from AudiobookDB's image server without the proxy; _Covers from other catalogs_ off turns it off with the
others. The _Edit_ page shows no field
for it: removing the release from the edition doesn't remove the cover, but removing the edition does.

## When something is wrong

- _AudiobookDB is asked through your server's catalog proxy_: save [your server](server.md) first.
- _AudiobookDB refused your API key_: make a new key on audiobookdb.org and save it again.
- _your server refused it (400)_ or _(405)_: your server was deployed before AudiobookDB's shelves were
  added. Deploy it again with `make deploy-server`.
- _AudiobookDB asks to slow down_: it allows a daily budget of requests (about 10,500 a day without a key, and about 20,000 with yours).
  The page waits a little and asks again when AudiobookDB says it will take more soon, and stops when the day's budget
  is spent; try again the next day.
- _AudiobookDB has no Read shelf of yours_: the page looks for AudiobookDB's own shelf named _Read_, else
  _Listened_ (or _Finished_); the message lists the shelves it found.
