# Dashboard, Browse and Pivot

`setUpExistingSpreadsheet` (or `rebuildDashboard`) builds four tabs. They only read from Items and the category tabs, so rebuilding them never changes your data. Anything you type into these tabs, other than the yellow filter cells, is replaced on the next rebuild.

## Catalogue Dashboard

- **Headline numbers:** total value, cost basis, gain/loss, items, total qty, average value per piece, items needing review, items worth a closer look (above the amount in H8), cards worth grading, and prices older than 90 days
- **Breakdowns:** by category (with gain/loss and share of the total), by value band, by status, by storage location and by value source
- **Lists:** top 15 by value with eBay sold links, recently added, and cards worth grading
- **Charts:** value by category and pieces by value band

## Browse

A filterable list of everything, with a photo for each item.

1. Pick a **Category** and **Status**, type in **Search** (matches name, maker and year), and set **Min / Max value** if you want
2. Choose **Sort by**: value high/low, total value, newest, oldest, name, category, or gain
3. Click **Open photo** for the full-size picture in Drive, or **eBay** for sold listings

The photo thumbnails come from the hidden **Thumbs** tab. New items get one when they're identified. For items you already had, run `startBackfill` once (it also adds PSA values for cards). If a thumbnail doesn't show, the **Open photo** link still works.

Browse shows photos for the first 300 results (`BROWSE_ROWS`). Narrow the filters if you need more.

## Pivot

Two pivot tables (by category, and by value band across categories) with slicers for Category, Status, Value Band and Storage Location. Click a slicer to filter both tables.

To make your own breakdown, click any cell in a table and use the **Pivot table editor** on the right: drag fields into **Rows**, **Columns** and **Values**. Or make a new one with **Insert → Pivot table** and choose the **Data** tab as the range.

## Data

One row per item with the numbers already worked out: unit value (Manual Value if you entered one, otherwise the AI estimate), total value (x qty), gain/loss, value band, and for cards the PSA 9 / PSA 10 values and Worth Grading? verdict. It's filled by a single formula in A2, so don't type in it. Use it as the source for your own charts and pivots.

## On your phone

The AppSheet app is the better place to flick through photos. See [APPSHEET.md](APPSHEET.md#4-views) for a Gallery view grouped by category, with search and filters.
