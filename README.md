# Dhivehi Vaahaka (ދިވެހި ވާހަކަ)

![Dhivehi Vaahaka](brand/logo-full.png)

*Dedicated to my loving wife, Saudhiyya Ali.*


Read your PDF stories like a book. Upload PDFs on the Settings page, pick one from the shelf, and turn the pages. You can bookmark pages (with notes) and see a log of everything you have read. While reading, pinch with two fingers (or use the − / + buttons) to make the page bigger, and switch the page colour between Normal, Sepia and Night; both are remembered. A phone turned sideways switches to a scroll view: the pages flow one under another, you read by scrolling down, the − / + buttons set the text size, and tapping the sides moves one screen. Everything is kept on the device, so it works offline; logging in (optional) also keeps it in your own Supabase project so it is the same on every phone.

It is one page (`index.html`, with its code in `app.js`) and has no build step. PDFs are drawn with [PDF.js](https://mozilla.github.io/pdf.js/) (`lib/`, Apache 2.0 licence).

## Setup

It is published with GitHub Pages at **https://huxsiraj-gif.github.io/story-shelf/** (Settings → Pages → Deploy from a branch → `main`, `/ (root)`); every push to `main` updates the site. Any static host works, as long as it serves HTTPS.

## Account & sync (Supabase)

Everything is kept on the device and works offline. Logging in (Settings → Account & sync, email and password) also saves stories, bookmarks and the reading log to the **story-shelf** Supabase project, so they are the same on every device and survive reinstalling. The project address and publishable key are built into `index.html`; they are public by design, and row-level security keeps every row and file private to its owner.

- Tables `stories`, `story_bookmarks`, `story_log`, keyed per account by `(user_id, id)`; PDFs and covers in the private `stories` bucket under `<user id>/`. The full setup is in `supabase.sql` (safe to run again).
- **Bookmarks & reading position** (Settings → Account & sync): *This phone only* (default) shares only the stories through the account, so several people can use one account and each phone keeps its own bookmarks, page and reading log; *Shared* syncs those too.
- **Owner and readers:** the account that uploads the stories is the owner. In Settings → Account & sync → **Readers**, the owner adds other people's accounts by email; readers see the whole library with their own login but cannot add, change or delete stories (the database enforces this, and the app hides those options), and their bookmarks, page and reading log stay on their own phone.
- Changes are queued on the device and sent when online; other devices' changes come in when the app opens, comes back to the front, or on **Sync now**. On login, anything on the device that the account does not have yet (an older shelf, a restored backup) is uploaded.
- Supabase's free plan allows 1 GB of files and 50 MB per file. A bigger PDF stays on the device it was added on.
- Accounts can be made in the app (**Create account**; Supabase sends a confirmation email) or in the Supabase dashboard (Authentication → Users → Add user, with *Auto confirm*).

## Dictionary (Radheef)

The Radheef button (in the header and in the reader) searches **Radheef** (ދިވެހިބަހުގެ ރަދީފު), the official Dhivehi dictionary of the Dhivehi Language Academy, **included with the Academy's permission**. All 38,778 entries are in `dict/radheef.json`; the app loads them the first time the box opens and then works offline. Typing shows exact matches with their meanings, words that start with what was typed, and for a word with an ending (ވާހަކައެއް) the closest dictionary word (ވާހަކަ). Dotted Arabic letters match their plain Dhivehi twins, following the Academy's 2024 spelling rules.

`dict/radheef.json` is built by `tools/build-dictionary.py` from `lexicon/radheef.jsonl` in [alee-ibrahim/dhivehi-rules](https://github.com/alee-ibrahim/dhivehi-rules).

## Android app (APK)

`android/` holds a small Android app with Dhivehi Vaahaka packed inside it: the build copies the web app into the APK, and the app shows it full screen from its own private address. It needs no network, works fully offline, and shows nothing added by a web host (such as Netlify's badge). It has its own icon, a PDF picker and the Back button working inside the app. Because the app carries its own copy, **rebuild the APK after changing the web app** (and raise `versionCode`). The built file is published at https://huxsiraj-gif.github.io/story-shelf/dhivehi-vaahaka.apk.

To build it (no Gradle or Android Studio needed):

```bash
sudo apt-get install android-sdk-platform-23 android-sdk-build-tools apksigner zipalign
KEYSTORE=/path/story-shelf.keystore KEYSTORE_PASS=... android/build.sh
cp android/dhivehi-vaahaka.apk .
```

**Keep the keystore and its password safe and private** (never commit them). Android only installs an update that is signed with the same key, so a lost key means users must uninstall and reinstall. When you change the Android code, raise `versionCode` in `android/AndroidManifest.xml`.

## Releasing an update

Every app updates itself, so a release is just a push to `main`:

1. Raise `APP_VER` in `app.js` (shown in the footer), and `versionCode` / `versionName` in `android/AndroidManifest.xml`.
2. Build the Android app: `KEYSTORE=… KEYSTORE_PASS=… android/build.sh` (this also writes `version.json`), then `cp android/dhivehi-vaahaka.apk .`
3. Commit everything, including `version.json`, and push. GitHub Pages publishes it within a minute or two.

What users see:
- **Website / home-screen app:** the new version loads the next time the app opens; a page left open shows *"v… is available – Update"*.
- **Android app (1.19 and later):** it checks `version.json` when it comes to the front (every 30 minutes at most), downloads only the files that changed, checks their SHA-256, and shows *"v… is ready – Restart"*. Stories, bookmarks and settings are kept.
- **Changes to the Android code itself** (`android/src`) still need the new APK installed. If the web app depends on that new code, raise `MIN_APK` in `tools/make-version.py` to the new `versionCode`: older apps then stay on their version and show *"A new Android app is available – Download"*.

## Files

| File | What it is |
| --- | --- |
| `index.html`, `app.js` | The whole app: the page and its code |
| `sw.js` | Offline support |
| `manifest.webmanifest`, `icon*.png`, `icon.svg` | Lets you install it as an app |
| `brand/` | The logo (`icon.svg`) and the full logo with the names and dedication |
| `version.json`, `tools/make-version.py`, `android/src/.../Updater.java` | Self-updating: the version list the apps check, its generator, and the Android app's updater |
| `supabase.sql` | The Supabase tables, access rules and file bucket for Account & sync |
| `dict/radheef.json`, `tools/build-dictionary.py` | The Radheef dictionary (Dhivehi Language Academy, used with permission) and the script that builds it |
| `fonts/` | Noto Sans Thaana (SIL Open Font License) for the Dhivehi text |
| `lib/` | PDF.js |
