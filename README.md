# Dhivehi Vaahaka (ދިވެހި ވާހަކަ)

![Dhivehi Vaahaka](brand/logo-full.png)

*Dedicated to my loving wife, Saudhiyya Ali.*


Read your PDF stories like a book. Upload PDFs on the Settings page, pick one from the shelf, and turn the pages. You can bookmark pages (with notes) and see a log of everything you have read. Everything is kept on the device (in the browser's storage), so it works offline and nothing is sent anywhere. Stories are not shared between devices.

It is a single page (`index.html`) with no build step. PDFs are drawn with [PDF.js](https://mozilla.github.io/pdf.js/) (`lib/`, Apache 2.0 licence).

## Setup

It is published with GitHub Pages at **https://huxsiraj-gif.github.io/story-shelf/** (Settings → Pages → Deploy from a branch → `main`, `/ (root)`); every push to `main` updates the site. Any static host works, as long as it serves HTTPS. There is nothing else to set up: no database and no login.

## Android app (APK)

`android/` holds a small Android app with Dhivehi Vaahaka packed inside it: the build copies the web app into the APK, and the app shows it full screen from its own private address. It needs no network, works fully offline, and shows nothing added by a web host (such as Netlify's badge). It has its own icon, a PDF picker and the Back button working inside the app. Because the app carries its own copy, **rebuild the APK after changing the web app** (and raise `versionCode`). The built file is published at https://huxsiraj-gif.github.io/story-shelf/dhivehi-vaahaka.apk.

To build it (no Gradle or Android Studio needed):

```bash
sudo apt-get install android-sdk-platform-23 android-sdk-build-tools apksigner zipalign
KEYSTORE=/path/story-shelf.keystore KEYSTORE_PASS=... android/build.sh
cp android/dhivehi-vaahaka.apk .
```

**Keep the keystore and its password safe and private** (never commit them). Android only installs an update that is signed with the same key, so a lost key means users must uninstall and reinstall. When you change the Android code, raise `versionCode` in `android/AndroidManifest.xml`.

## Files

| File | What it is |
| --- | --- |
| `index.html` | The whole app |
| `sw.js` | Offline support |
| `manifest.webmanifest`, `icon*.png`, `icon.svg` | Lets you install it as an app |
| `brand/` | The logo (`icon.svg`) and the full logo with the names and dedication |
| `fonts/` | Noto Sans Thaana (SIL Open Font License) for the Dhivehi text |
| `lib/` | PDF.js |
