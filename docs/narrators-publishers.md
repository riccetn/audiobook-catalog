# Narrators and publishers

The _Narrators_ and _Publishers_ tabs of _People_ (`people.html#narrators`, `people.html#publishers`) work like its
[Authors](authors.md) tab, for the narrators and publishers named on the books' editions. Each lists everyone of the
kind in the catalog with their photo or monogram, how many of their books you have, and whether the same name is another kind
too (_1 book, writes too_); the search box narrows the list by name. The old lists, `narrators.html` and
`publishers.html`, open these tabs.

Click a name (or a narrator's or publisher's name on a book in the catalog) to open their page
(`narrator.html`, `publisher.html`), named by their id in the catalog (an address with the name,
`narrator.html#n=Ingrid+Voss` or `publisher.html#p=Kestrel+Row+Audio`, works too, and so do the addresses
from before, `narrators.html#n=…` and `publishers.html#p=…`). Its top has their photo or monogram, name and the other kinds
they are (_Writes too_), a short bio if you wrote one, their website and other links, and their pages on Audible,
Goodreads, Hardcover, AudiobookDB, ISFDB, BookBrainz and Wikidata (whichever have pages for them) as chips, if you
added them, and **Edit**; under it:

- the series they narrate or publish, each with its books in order;
- their books outside a series.

Each book is a cover with its title, authors (linked to their author pages), narrators (each edition's apart) and dates
listened under it. A book is on the page when any of its editions names them, so a book
with a US and a UK edition read by different narrators is on both narrators' pages. An edition two
publishers released together names both (on the _Edit_ page, separated by a comma: `Gullwing Audio, Tern &
Pike Press`; only a comma or semicolon parts publishers, as many a publisher's name has an "&" or "and"
in it, and a publisher the catalog already has stays whole even when its name has a comma, such as `Tern Press,
Harbor Division`), and the book is on both publishers' pages.

**Add or edit the bio and links**: press **Edit** at the top of their page, as on an author's page. Audible has
no narrator or publisher pages, so its field keeps the name Audible searches for: type it, or paste the address
of an Audible search (search for the name and pick _Narrator_ or _Publisher_ in the filters), for example
`https://www.audible.com/search?searchNarrator=...`, and the link goes to that search. Hardcover lists
narrators as authors (`https://hardcover.app/authors/...`) and has publisher pages
(`https://hardcover.app/publishers/...`), and is asked for the number of either (see [Hardcover](hardcover.md)); Goodreads lists narrators as authors too, and has no publisher
pages, so a publisher has no Goodreads field. Each field takes the id or the address of the page, as on an
author's page. Clearing every field keeps nothing about them; they stay.

**Fill in from other catalogs** in the form works as on an [author's page](authors.md): the catalogs are asked
about them, what they have that the form lacks is listed to tick, and nothing is kept until you add it and save.
A narrator and a publisher are found on your editions on AudiobookDB (through [your server](server.md)), by name on
Hardcover (with your token) and on Wikidata; Open Library has neither, and Audible keeps them only by name.

Each narrator and publisher is an entry of their own, under the name exactly as the editions write it: they stay,
with no books, when no edition names them any more, until you remove them. Renaming one on the editions
leaves the old name as a narrator (or publisher) with no books. **Remove narrator** (or **Remove
publisher**) in the form takes them off every edition and removes them; the first press says how many
books it changes, the second does it. The books stay. See [Data format](data-format.md#narrators-and-publishers) for how it is kept.
