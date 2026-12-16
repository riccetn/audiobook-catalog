# Fonts

The app's two typefaces, served with it from `public/fonts/` (`npm run pages` copies the `.woff2` files there, and the
service worker caches them with the rest of the app, so they work offline). `src/styles/20-fonts.css` declares them
with `@font-face`.

| File                      | Typeface                                               | Subset    |
| ------------------------- | ------------------------------------------------------ | --------- |
| `archivo-latin.woff2`     | Archivo 2.001, variable: `wdth` 62–125, `wght` 100–900 | latin     |
| `archivo-latin-ext.woff2` | the same                                               | latin-ext |
| `inter-latin.woff2`       | Inter 4.001, variable: `wght` 100–900                  | latin     |
| `inter-latin-ext.woff2`   | the same                                               | latin-ext |

Archivo (by Omnibus-Type) is for titles, Inter (by Rasmus Andersson) for everything read. Both are under the SIL
Open Font License 1.1: `Archivo-OFL.txt` and `Inter-OFL.txt`.

They come from Google Fonts' css2 API (Archivo `v25`, Inter `v20` in its addresses), asked as a current Chrome so it
answers with woff2 files, one per subset, with each subset's `unicode-range` copied into the `@font-face` rules:

```
https://fonts.googleapis.com/css2?family=Archivo:wdth,wght@62..125,100..900&display=swap
https://fonts.googleapis.com/css2?family=Inter:wght@100..900&display=swap
```

To update one, fetch its address again with a Chrome `User-Agent`, download the latin and latin-ext files it names,
and update the `unicode-range`s if they changed.
