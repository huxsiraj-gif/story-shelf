# Story Shelf

Read your PDF stories like a book. Upload PDFs on the Settings page, pick one from the shelf, and turn the pages. You can bookmark pages (with notes) and see a log of everything you have read. Stories, bookmarks and the log sync through Supabase, so they are the same on every device, and stories you have opened can be read offline.

It is a single page (`index.html`) with no build step. PDFs are drawn with [PDF.js](https://mozilla.github.io/pdf.js/) (`lib/`, Apache 2.0 licence).

## Setup

1. **Supabase:** in your project, open **SQL Editor → New query**, paste `stories.sql` and run it. This creates the tables and the private `stories` file bucket. Each user can only see their own rows and files.
2. **Login:** in **Authentication → Users → Add user**, create the email and password you will log in with.
3. **Publish** this folder on any static host (for example GitHub Pages or Netlify). It must be served over HTTPS.
4. Open the app, go to **Settings → Account & sync**, and enter the project URL, the publishable (anon) key (**Project Settings → API Keys**), your email and your password.

## Files

| File | What it is |
| --- | --- |
| `index.html` | The whole app |
| `stories.sql` | Supabase tables, access rules and file bucket (safe to run again) |
| `sw.js` | Offline support |
| `manifest.webmanifest`, `icon.svg` | Lets you install it as an app |
| `lib/` | PDF.js |

Supabase's free plan accepts files up to 50 MB. A larger PDF still works on the device you added it to, but it does not sync.
