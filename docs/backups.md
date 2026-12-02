# Merge a backup from another device

**Restore** replaces the catalog with the backup, which loses any edits made here since; a backup of a
catalog made apart from this one (the same export imported on two devices) is restored too, under the
backup's ids. When both
sides have changed (books added, listened to or removed on the phone _and_ on the PC), merge instead: **Merge**
under _Backups_ on the _Import & sync_ page previews the result first, full screen, and changes nothing until you press
**Merge** there (**Cancel** or Esc closes it).

With sync set up on your server, **Sync now** does this for you, and better: it knows what the two
had in common when they last synced ([Syncing devices](server.md#syncing-devices)).

A backup has no record of what the two catalogs last had in common, so the merge works from what each
side has. Books are matched by title and author first, then by series and number, then by ASIN,
Goodreads or Hardcover id (so each title of a box set finds its own book).

- A book only the backup has is added, unless it is excluded here (you removed it here).
- A book only this side has stays, unless the backup newly excludes it (it was removed there, which
  always adds it to the exclusions); then it is removed here too.
- A book both have keeps all the genres, dates listened and editions of both.
- Author, narrator and publisher info only the backup has is added.
- A series, author, narrator or publisher the backup has under the same id as here, but by another name,
  was renamed on one side: it stays one, under this side's name, or the backup's when you choose _the
  backup's version_ (the preview lists those renamed).
- Where the title, author or series differ, and for series, author, narrator or publisher info both have but differently, this side's
  version is kept; choose _the backup's version_ in the preview to take
  the backup's instead. The preview lists each such book.
- The backup's excluded books are added to those excluded here, and its **Not duplicates** marks to the
  marks here.

A book renamed on one side that has no ASIN or Goodreads id, and no series number, can't be matched,
so both names end up in the catalog; _Possible duplicates_ on _Tidy up_ finds them for you to merge.
