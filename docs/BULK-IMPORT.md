# Bulk Import

Add a whole batch of photos at once instead of one at a time in the app.

Google Photos doesn't let scripts read your albums, so the photos go through a Google Drive folder first.

## 1. Get the photos into Drive

Make a folder in Google Drive called **Catalogue Inbox**. Inside it, make a subfolder named exactly after a category, e.g. **Trading Card**, and put the photos there. Photos in a category subfolder skip the AI's classify step, so each item needs one AI call instead of two. Photos dropped straight into Catalogue Inbox (no subfolder) get classified by the AI.

Ways to get photos there:

- **From Google Photos on a computer:** open the album at photos.google.com → **⋮ → Download all**. Unzip it, then drag the photos into the Drive folder.
- **From an Android phone:** in Google Photos, open the album, select the photos → **Share → Drive** → pick the folder.
- **From any phone:** in the Google Drive app, open the folder → **+ → Upload** → pick the photos.

## 2. Decide: one photo per item, or front and back?

- **One photo per item** (default): every photo becomes its own item.
- **Front and back:** if you shot each item twice in a row (front, then back), set `IMPORT_PAIR_PHOTOS = true` at the top of `Code.gs` and click **Save**. Photos are paired in file-name order, which is the order you took them for phone photos (e.g. `IMG_0001` + `IMG_0002`). Check that each folder has an even number of photos.

## 3. Run it

In Apps Script, run **importInbox**. The first time, Google asks for permission to manage triggers. That's what lets the background worker run.

- Each photo (or pair) becomes a **New** row in Items.
- The photos are renamed and moved out of the inbox into the app's `Items_Images` folder, so the app shows them and nothing is imported twice. If that folder doesn't exist yet (it appears once you've saved one photo in the app), they go to `Catalogue Inbox/Imported` instead.
- A **background worker** starts automatically. Every 10 minutes it identifies up to about 40 items, then switches itself off when the queue is empty.

You can close everything and come back later. Watch progress in the Items tab or under **Apps Script → Executions**.

## Good to know

- **Speed:** about 40 items per 10 minutes with a category subfolder, roughly half that without one.
- **Daily limits:** the free Gemini tier has a daily request limit. If you hit it, items stay **New**, and the worker stops after 3 runs with no progress. Run **startBulkProcessing** the next day to pick up where it left off.
- **Stop it any time:** run **stopBulkProcessing**.
- **Busy errors:** handled like everywhere else. The script tries the backup models, and busy items wait for the next run.
- **Not photos:** non-image files in the inbox are ignored.
