# On your phone

The app installs as a phone app (a PWA: Add to home screen, full screen, works offline). Android only
installs it from an HTTPS address, so host the `public/` folder as a plain static site, for example with
GitHub Pages: set repository **Settings → Pages → Source** to **GitHub Actions**, and the _Pages_ workflow
(`.github/workflows/pages.yml`) writes the pages from `templates/` and publishes `public/` on every push to `main`. That site only serves the app:
your catalog is never in git, and nothing outside `public/` is published. [Your server](server.md#the-app-on-it) on
Cloudflare serves the app too, at its own address, and installs the same way.

Installed, it shows the app's icon: the sidebar's mark, an ink square holding a vermilion circle.

Then, on the phone:

1. Open the site in Chrome and choose **Add to home screen** (or **Install app**).
2. Bring over your settings ([below](#settings-by-qr-code)): your server, the sync passphrase and your keys for the catalogs.
3. On the PC, **Export** a backup on the _Import & sync_ page; get the file onto the phone. (With sync set up,
   **Sync now** on the phone instead.)
4. In the installed app, **Restore** that backup. The phone keeps it in its browser storage, like any
   browser does ([Running the app and keeping your catalog](saving.md)), and every edit and import on the phone is saved there.

The phone's catalog and the PC's are separate. With sync set up on your server, **Sync now** on each
keeps them alike ([Syncing devices](server.md#syncing-devices)). Without it, to bring phone edits to the PC, Export on the phone and
**Merge** that file on the PC ([Merge a backup from another device](backups.md)), or Restore it if nothing
changed on the PC meanwhile. The other way, Export on the PC and **Merge** it in the phone app.

## Settings by QR code

Your server's address and key, the sync passphrase, the Hardcover token and the AudiobookDB key are kept in each
browser only, never in a backup, so a new device needs them too. Rather than typing them, on the PC open
_Import & sync_ and under **Set up another device** tick the ones to bring over and press **Show QR code**.
Scan it with the phone's camera: it opens _Import & sync_ on the phone, which lists what the link brings (and
what it would replace) and saves it only when you press **Save these settings**; it then checks the server, as
saving it by hand does.

- The settings travel in the link after the `#`, which a browser never sends to any server, and the phone takes
  them out of its address (and its history) as soon as the page opens. But anyone who sees the code can read
  them, like a password shown on screen: show it only to your own phone. It hides itself after two minutes, or
  press **Hide**.
- The link opens the app at the address the PC has it (GitHub Pages, say), so the phone should use the app at
  that address too: each address keeps its own settings and catalog. On `npm run serve` (an address on the PC only),
  the link opens your server's address instead, as it serves the app too.
- With everything ticked the code is dense (the Hardcover token is long); a phone reads it fine off a monitor.

The service worker (`public/sw.js`) answers the app's files from its cache (its pages, scripts, stylesheet, fonts
and icons), without downloading them again.
At each start the browser checks only whether a new version was published; if one was, it is downloaded whole
in the background and takes over at the next page you open while no other page of the app is open: following a
link loads that page again from the new version. With other tabs of the app open it waits until they are closed (an
installed app: closed, not only in the background), so a page never mixes the two versions. Served from your own computer (`npm run serve`), the network
goes first instead, so an edit shows at once.

On a phone's narrow screen the sidebar gives way to a tab bar at the bottom: _Home_, _Library_, **Search**, _People_
and **More**, the page you are on (or the page under it: a book's page is under _Library_, a person's under _People_)
marked. **More** opens a sheet with the other pages (_Places_ and _Insights_, then _Tidy up_ with its count of possible duplicates,
and _Import & sync_), how old your last backup is, and the theme (_System_, _Light_ or _Dark_); tap outside it, or **More** again,
to close it. The tab bar stays above the home bar, and the Edit page's changes, with **Review & save**, float above the
tab bar; there, what to edit (the series' details, each book) is a picker above the fields. In the
_Library_, the filter chips fold away behind a **Filters** button under the search box, which shows how many are on
(_Filters · 2_); its series are two cards to a row. A book opened on its own shows no search or filters. Every button,
field and link that stands on its own is at least 44 pixels tall on a touch screen, big enough for a finger.
