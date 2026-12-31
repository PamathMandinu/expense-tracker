# Personal Expense Tracker (PWA)

A phone-first expense and income tracker. It is free to host on GitHub Pages, works offline,
and keeps your data only on your own device (IndexedDB). No server, account or database setup.

## Put it online using only your phone

1. Download `expense-tracker.zip` and extract it (Android: open it in the **Files** app, tap **Extract**. iPhone: tap it in **Files**).
2. In your phone browser, sign in at github.com (create a free account if needed).
3. Create a **New repository**, name it `expense-tracker`, choose **Public**, and create it.
4. Tap **uploading an existing file**, choose **all the extracted files**, then **Commit changes**.
   The files must be at the top level of the repository, not inside a folder.
5. Open the repository **Settings → Pages**. Under *Build and deployment* choose **Deploy from a branch**,
   branch **main**, folder **/ (root)**, then **Save**.
6. Wait a few minutes, then open `https://YOUR-USERNAME.github.io/expense-tracker/`.

If a button is missing on GitHub, turn on **Desktop site** in your browser menu.
Public means other people can see the app's code. Your expenses are never uploaded.

## Install it like an app

- **Android (Chrome):** open your link, tap **⋮ → Install app** (or **Add to Home screen**).
- **iPhone (Safari):** open your link, tap **Share → Add to Home Screen**.

Open it once while online. After that it works without internet.
On iPhone, enter your data in the Home Screen app, because it can have separate storage from Safari.

## Keep your data safe

Your data is lost if you clear the browser's site data, or lose or reset the phone.
Go to **Settings → Download full backup** every week or two and keep the file somewhere else
(for example Google Drive). **Import backup** replaces everything on the device with the file's contents.
Do not upload backup files to your public GitHub repository.

To move to a new phone: download a backup on the old one and import it on the new one.

## Good to know

- Currency defaults to LKR. Changing it changes the symbol only.
- Weeks start on Monday. "This Week/Month/Year" count from the start up to today.
- Average daily expense = total expenses ÷ number of days in the range.
- The PIN is a screen lock, not encryption. There is no PIN recovery: clearing site data removes the PIN and all data.
- All your GitHub Pages sites share one web address (`YOUR-USERNAME.github.io`), so only publish code you trust there.

## Updating the app

Upload the changed files, and change `VERSION` in `sw.js` (for example `expense-v2`).
Then close and reopen the app twice. Your data stays.

## Files

| File | Purpose |
|---|---|
| `index.html`, `app.css`, `app.js` | Screens and behaviour |
| `core.js` | Calculations, date ranges, CSV, backup checks |
| `db.js` | Database: `transactions`, `categories`, `methods`, `meta` |
| `manifest.json`, `sw.js`, `offline.html`, `icon-*` | Install and offline support |
| `bootstrap*`, `chart.umd.js` | Bootstrap 5, Bootstrap Icons, Chart.js (MIT licence), stored locally |

Money is stored as whole cents, so totals have no rounding errors.

To run on a computer: `python -m http.server` in this folder, then open `http://localhost:8000`.
