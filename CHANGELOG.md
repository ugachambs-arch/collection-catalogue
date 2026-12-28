# Changelog

## [2.2.0] — Graded values, Grade Estimator, bigger dashboard

- **Two editions:** `src/free-tier/Code.gs` (no billing, $0) and `src/paid-tier/Code.gs` (billing required, live prices). See [docs/TIERS.md](docs/TIERS.md) for requirements, costs and warnings
- The paid edition won't call the API until you set `PAID_TIER_ACKNOWLEDGED = true`. The free edition stops with a clear message if live search is switched on, instead of failing request by request
- README **Disclaimer** and "use at your own risk" notice
- Model lists are per edition. Paid: `gemini-3.8-flash` first for grade checks and as a last backup. A model that isn't available on your tier is skipped instead of stopping the run
- Default `GRADING_COST_USD` raised to $45 to match PSA's December 2026 prices

- **PSA 8 / 9 / 10 values for trading cards**, found with the same live search as raw prices, plus a **Graded Comps** summary. Cards with too few graded sales stay blank instead of guessed
- **Worth Grading?** on every card: Yes, PSA 10 only, No or No comps, based on your grading cost (`GRADING_COST_USD`) and minimum gain
- **Grade Estimator:** a Grade Checks tab and app form for front and back photos. Gives an estimated PSA grade and range, centering, corners, edges, surface notes, photo tips and prices. Bulk checks from a Drive **Grade Inbox** folder
- High-resolution photos over 6 MB are uploaded to Gemini's file store instead of failing
- **Dashboard:** more headline numbers, breakdowns by value band, status, location and value source, recently added, cards worth grading, and two charts
- **Browse tab:** filter by category, status, text and value range, sort several ways, with photo thumbnails and links
- **Pivot tab:** two pivot tables with slicers. **Data tab:** one worked-out row per item to build your own views on
- `startBackfill()` adds thumbnails and graded values to an existing collection in the background
- Upgrading is `setUpExistingSpreadsheet()`: new columns are added at the end, nothing you typed is changed

## [2.1.0] — Bulk import and reliability

- **Bulk import:** `importInbox()` turns every photo in a Drive "Catalogue Inbox" folder into an item. Subfolders named after a category skip classification. Optional front/back pairing
- Background worker (`bulkWorker`) identifies the queue every 10 minutes and switches itself off when done
- Backup models: if a Gemini model is overloaded (503) or retired (404), the next model in `GEMINI_MODELS` is used
- Busy servers are retried and never mark an item as Error
- Runs stop starting new items after 4 minutes to stay under the Apps Script limit
- `refreshEverything()` identifies new items, then rechecks every price, as one self-stopping background job
- `recheckAllPrices()` rechecks every price in the background; price-check notes are added to AI Notes
- Paid tier: `USE_SEARCH_FOR_PRICES` looks up live sold prices with Google Search (Value Source "AI + live search")

## [2.0.0] — Multi-collectible

- **Any collectible:** the AI classifies each item, then extracts category-specific details
- **Categories tab:** add or change categories (fields, hints, value guidance) without editing code
- Built-in categories: Watch, Coin, Camera, Trading Card, Memorabilia, Other
- One pricing rule for everything: this exact item, ungraded and as-is, at recent eBay sold prices. The AI never grades, authenticates or certifies; those columns are left for you
- **eBay Sold Search** link on every item, one tap to check real sold prices
- New **Items** tab with shared fields, plus one details tab per category linked by Item ID
- Up to 3 photos per item, sent together
- AI confidence score and a **Needs Review** status for uncertain results
- **Manual Value** and **Value Source** columns; manual values override AI estimates
- `createCatalogueSpreadsheet()` builds the whole spreadsheet, dropdowns and dashboard
- New **Catalogue Dashboard**: totals, items worth a closer look (above an amount you set), breakdown by category, top 10 with eBay links
- `recheckPrices()` refreshes old AI estimates
- `migrateCardsFromCollection()` copies a v1 card collection into the new layout
- Spreadsheet ID stored in Script Properties; API key sent in a header instead of the URL
- Columns are found by header name, so reordering columns no longer breaks the script
- v1 script kept at `src/legacy/cards-only-v1.gs`, v1 guide at `docs/v1/`

## [1.0.0] — Initial release

- Google Sheets database with Collection, PriceCharting Import and Dashboard tabs
- AppSheet mobile app with camera capture
- Standalone Apps Script for Gemini photo identification
- AppSheet Automation Bot trigger on new photo entries
- Setup and troubleshooting guides
