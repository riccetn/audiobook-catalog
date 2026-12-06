# Authors

_People_ (`people.html`) lists every author in the catalog on its first tab (`people.html#authors`), each with their
photo or monogram (their initials on colors picked by their name), how many of their books you
have, and whether the same name narrates or publishes too (_1 book, narrates too_); the search box narrows the list by
name. Click an author (or an author's name on a book in the catalog) to open their page (`author.html`). Its address
names the author by the id the catalog keeps for them, which stays the same when you correct the name; an address with
the name, `author.html#a=Marisol+Quenby` (an `&` in a name written `%26`, as in `publisher.html#p=Tern+%26+Finch+Press`),
opens the same page, and so do the addresses from when their list showed each author too (`authors.html#a=…`; the
old list, `authors.html`, opens their tab of _People_). Their page has, at its top beside their photo or monogram:

- their name, how many of their books you have, and the other kinds their name is (_Narrates too_, linking to that
  page);
- a short bio, if you wrote one;
- a link to their own website and any other links you added;
- their ids on Audible, Goodreads, Hardcover, AudiobookDB, Open Library, ISFDB, BookBrainz and Wikidata, if you added
  them, each a chip with the catalog's mark, linking to their page there;
- **Edit**, and **Edit their books**, which opens every book by them on one page, with what the other catalogs you set
  up have for them ([Editing books and series](editing-series.md)).

Under it:

- their series, each with how many books you own (of the released total, when the series has release
  info), the numbers none of their books has (_missing #5–6_), and its books in order;
- their books outside a series.

The series and titles come from the books: a book is listed for each of its authors, so a book
written by two authors is on both pages, with a link to the other one. Each book is a cover, with its title, authors,
narrators and dates listened under it, and each title and series links back to it in the catalog.

**Add or edit their photo, bio and links**: press **Edit** at the top of the author's page, which opens the form under it.
Paste a direct image address starting with `https://` or `http://` into **Photo URL**. The address works on the profile
and in People. The monogram stays visible when the photo cannot load. Clear **Photo URL** and save to remove the photo.
The same field is available for narrators and publishers. The bio keeps its
paragraphs (leave a blank line between them). The website must start with `https://` (or `http://`).
_Other links_ takes any other pages about them, one address per line (an interview, their publisher's page of
them); the page shows each by its site's name after their website and catalog pages. A catalog's page typed there
goes to its field when that is empty.
The Audible, Amazon, Goodreads, Hardcover, AudiobookDB, Open Library, ISFDB, BookBrainz and Wikidata fields keep the author's id there
(the form shows the field of each catalog they have an id in; **+ Add an id** shows another's): type it, or paste the
address of their page from the browser's address bar (`https://www.audible.co.uk/author/Name/B0...` on any
Audible store, `https://www.amazon.com/stores/author/B0...`, `https://www.goodreads.com/author/show/1234...`,
`https://hardcover.app/authors/name` (Hardcover is asked for the author's number, see [Hardcover](hardcover.md)), `https://audiobookdb.org/people/GRNdEqe6PKeT`, `https://openlibrary.org/authors/OL789A`, `https://www.isfdb.org/cgi-bin/ea.cgi?77`,
`https://www.wikidata.org/wiki/Q1001`, ...) and the id is read from it: when you leave the field it shows just the id, and
an address pasted into another catalog's field moves to that one's (when it is empty). A bare id in the Audible or Amazon field is
audible.com's or amazon.com's; for another store, paste the address, and the field keeps it as an address (without the name in it). The
form refuses what is neither an id nor an address there (a Hardcover address in the Goodreads field, say).
Clearing every field keeps nothing about them; the author stays. Like every edit, the change is saved in the browser (see [Running the app and keeping your catalog](saving.md)).

**Fill in from other catalogs** asks for a bio, website, portrait, catalog IDs, and other links. A catalog the author
has an ID in is asked by that ID.
One where your books by them have ids is asked who wrote those books (Audible by your editions' ASINs, through
[your server](server.md); AudiobookDB, through it too; Hardcover, with your token; Open Library and Wikidata, which
need nothing), and a catalog that knows their id in another one (Wikidata and Open Library know each other's, and
their Goodreads and Amazon ids) lets that one be asked too. Only when none of that finds them is a catalog searched
for the name. What the catalogs have that the form lacks is listed below the fields, under the catalog that has
it, each value with a tick and a link to check it by. An author found by an id or by your books is ticked; one found
by the name alone is listed with what tells them apart (their best known book, a description) and left unticked, as
it may be someone else of that name. Of several bios, tick the one you want. Nothing is changed by asking: **Add
the ticked** puts those values in the form's empty fields (a field you filled in is never replaced), where you
can still edit them, and nothing is kept until you press **Save author**. A catalog that can't be asked is named,
with what to save on Import & sync to ask it. Nothing is sent to any catalog but the questions.

Portrait suggestions start unticked. Open Library provides author photos, and Hardcover provides photos for
authors and narrators. Wikidata links to files on Wikimedia Commons. AudiobookDB can also lead to Commons
through its portrait source or attribution link. The app checks the original Commons file for a supported
license before offering it. The selected image URL and its available credits travel with backups and device
sync. The profile and People list show the source, license, and credits beside the portrait. Clearing or
replacing **Photo URL** also removes the old portrait credit.

An author is an entry of their own, under the name exactly as the books write it: they stay in the catalog,
and on _People_ ("No books yet"), when no book names them any more, until you remove them. The _Edit_ page
says when a name you type is new (see [Everyday workflows](workflows.md)).

**Rename an author**: change the **Name** in the form and save; every book that credits them gets the new
name, and they keep their bio, links and page (its address follows). Narrators and publishers are renamed the
same way, on the editions they read or publish. An author's or narrator's name can't hold a comma, a semicolon,
`&` or `and`, which the _Edit_ page reads as between names. Renaming them to someone the catalog already has
joins the two, which is how to tidy up one person kept under two spellings: the first Save says so, the second
does it. Every book of either then credits the one name, which keeps what the form has and, where the form is
empty, what the other had (their ids in other catalogs and their other links are put together).

**Remove an author**: **Remove author** in the form takes them off every book and removes them. The first
press says how many books it changes, the second does it. An author who is the only author of a book can't
be removed, as a book needs an author: the form names those books, so you can give them another author
first (or remove them). See [Data format](data-format.md#authors) for how it is kept.
