<div align="center">

# 📸 Collection Catalogue

**Take a picture of anything you collect and get a catalogued, valued entry in your own Google Sheet.**

Watches, coins, cameras, trading cards, or anything else. A free, do-it-yourself collection tracker built on Google Sheets, AppSheet, Apps Script and the Gemini API.

![Free tier](https://img.shields.io/badge/free%20tier-%240-brightgreen)
![Paid tier](https://img.shields.io/badge/paid%20tier-optional%2C%20billed%20by%20Google-orange)
![Version](https://img.shields.io/badge/version-2.2-blue)
![Google Sheets](https://img.shields.io/badge/Google%20Sheets-database-34A853?logo=googlesheets&logoColor=white)
![AppSheet](https://img.shields.io/badge/AppSheet-mobile%20app-4285F4?logo=google&logoColor=white)
![Gemini](https://img.shields.io/badge/Gemini%20API-photo%20ID-8E75B2?logo=googlegemini&logoColor=white)
![License](https://img.shields.io/badge/license-MIT-blue)

[Features](#-features) · [Free or paid?](#-choose-your-edition) · [Quick start](#-quick-start) · [Setup guide](docs/SETUP.md) · [Add a category](docs/CATEGORIES.md) · [Troubleshooting](docs/TROUBLESHOOTING.md)

</div>

---

## ✨ Features

- **One photo, any collectible.** The AI first works out *what* the item is, then collects the details that matter for that kind of item.
- **Category-specific details.** Reference number and movement for watches, date and mint mark for coins, serial and mount for cameras, set and variant for cards, team and event for memorabilia.
- **Add categories without code.** Vinyl, comics, sports memorabilia: add a row to the Categories tab and a tab with the columns you want.
- **Bulk import.** Drop a whole album into a Google Drive folder and one run catalogues all of it in the background. See [BULK-IMPORT.md](docs/BULK-IMPORT.md).
- **Up to three photos per item.** Dial and caseback, obverse and reverse, front and serial plate.
- **Honest about uncertainty.** Each result has a confidence score, and low-confidence items go to a **Needs Review** list.
- **Simple, practical pricing.** Every value is a ballpark of what that exact item, ungraded and as-is, has recently sold for on eBay. Each item gets a one-tap **eBay sold listings** link so you can check real prices yourself.
- **Graded values for cards.** PSA 8, 9 and 10 sold prices next to the raw price, and a **Worth Grading?** verdict that accounts for what grading costs you.
- **Grade Estimator.** Photograph a card's front and back for an estimated PSA grade, with centering, corners, edges and surface notes. A guide for deciding what to submit, not a guarantee. See [GRADE-ESTIMATOR.md](docs/GRADE-ESTIMATOR.md).
- **Your grades stay yours.** Grade, certification and authentication columns are for you to fill in; the AI never writes to them.
- **Your values win.** Enter a manual value and it overrides the AI estimate.
- **Dashboard, Browse and Pivot.** Totals and breakdowns with charts, a filterable list with photo thumbnails, and pivot tables with slicers. See [DASHBOARD.md](docs/DASHBOARD.md).
- **Your data, your Drive.** No third-party service or subscription.
- **Built-in setup.** One function creates the whole spreadsheet, and another migrates a v1 card collection.

## 🖼️ Screenshots

> Screenshots below are from v1 (trading cards). v2 screenshots coming soon.

| Collection sheet |
|---|
| ![Collection tab](docs/images/collection-sheet.png) |

| Portfolio dashboard | Mobile app |
|---|---|
| ![Dashboard tab](docs/images/dashboard.png) | ![AppSheet app](docs/images/mobile-app.png) |

## ⚙️ How it works

```mermaid
flowchart TD
    A[📱 AppSheet app<br/>1-3 photos] -->|new item saved| B[AppSheet Automation Bot]
    B --> C[Standalone Apps Script]
    C -->|no category picked| D[Gemini: classify<br/>watch, coin, camera, card...]
    C -->|category picked| E
    D --> E[Gemini: extract details<br/>using that category's prompt]
    F[(Categories tab<br/>fields + guidance)] -.-> D
    F -.-> E
    E --> G[(Items tab<br/>shared fields)]
    E --> H[(Category tab<br/>Watches, Coins...)]
    G --> I[📊 Catalogue Dashboard]
```

1. You take photos in the app and save. Pick a category if you know it, or leave it blank.
2. An **AppSheet bot** runs the **Apps Script**.
3. If there's no category, **Gemini classifies** the item using the hints in the **Categories** tab.
4. Gemini then **extracts details** using that category's field list and guidance.
5. Shared fields go to **Items**, details go to the category's tab, and anything uncertain is marked **Needs Review**.

## 🗂️ Built-in categories

| Category | Example details |
|---|---|
| Watch | Brand, model, reference #, serial, movement, caliber, case size and material, dial, year |
| Coin | Country, denomination, date, mint mark, ruler/era, metal, weight, catalog ref |
| Camera | Brand, model, serial, type, film format, lens mount, lens attached |
| Trading Card | Genre, set, card #, variant, language |
| Memorabilia | Type, subject, team/franchise, person, event/year, maker, signed, markings |
| Other | Type, maker, model/title, year, materials, markings |

## 💳 Choose your edition

| | [**Free tier**](src/free-tier/Code.gs) (start here) | [**Paid tier**](src/paid-tier/Code.gs) ⚠️ |
|---|---|---|
| Needs | Free Gemini API key | Gemini API key **with billing enabled** |
| Cost | $0 | **Billed to your Google Cloud account**, per call and per search |
| Prices | AI estimates | Live eBay sold prices via Google Search, including PSA 8/9/10 for cards |
| Speed | Slow for big batches (free-tier limits) | Fast |
| Your photos | Google may use them to improve its products | Google says they're not used for that |

> [!WARNING]
> **The paid tier can cost you money.** Bulk imports, rechecks and backfills make hundreds of API calls in the background. Set a budget alert first. The paid edition refuses to run until you set `PAID_TIER_ACKNOWLEDGED = true`. Read **[docs/TIERS.md](docs/TIERS.md)** before using it.

## 🚀 Quick start

1. **Create the script:** make a **standalone** project at [script.google.com](https://script.google.com), paste in [`src/free-tier/Code.gs`](src/free-tier/Code.gs) (or the [paid-tier edition](docs/TIERS.md)), and run `setApiKey` with your [Gemini API key](https://aistudio.google.com/apikey).
2. **Create the spreadsheet:** run `createCatalogueSpreadsheet`. It builds every tab, dropdown and the dashboard.
3. **Build the app:** follow [APPSHEET.md](docs/APPSHEET.md).
4. **Connect the bot:** add an AppSheet bot on Items (**Adds only**) that calls `identifyNewItems`.
5. **Take a picture:** tap **+**, add photos, leave Name blank and save. Sync after about 20 seconds.

The full walkthrough is in **[docs/SETUP.md](docs/SETUP.md)**. Upgrading from the cards-only version? See **[docs/MIGRATION.md](docs/MIGRATION.md)**.

## 🧰 Requirements

| Tool | Cost | Purpose |
|---|---|---|
| Google account (Drive and Sheets) | Free | Database and photos |
| Google AppSheet | Free (Prototype mode) | Phone app with camera capture |
| Google AI Studio (Gemini API key) | Free tier, or paid with billing ([compare](docs/TIERS.md)) | Identifies items from photos |

## 🔐 Security notes

- **Never commit your API key.** `setApiKey()` stores it in Script Properties. Put the placeholder back after running it.
- The spreadsheet ID is also stored in Script Properties, so the code you share has no personal IDs in it.
- The script sends the API key in a request header rather than the URL, so it stays out of logs.

## ⚠️ Limitations

- **AI identifications and values are first drafts.** Accuracy varies a lot by category: common watches and cameras usually identify well, while worn or ancient coins are hard even for specialists. Check anything valuable.
- Price estimates are **ballpark figures, not appraisals**. On the free tier they reflect the model's knowledge rather than current listings. On the paid tier they're based on sold listings the AI found, which can still be the wrong variant or condition.
- **Estimated grades are a guide.** Photos hide light surface scratches and print lines, so a card can come back lower from PSA than the estimate.
- Tested on Android via the AppSheet app. iOS should work but hasn't been tested.

## 🗺️ Roadmap

- [x] Trading cards (v1)
- [x] Multi-collectible with classification and per-category details (v2)
- [ ] v2 screenshots
- [ ] Insurance report export (photos + values)
- [x] Optional live pricing with search grounding
- [x] Graded card values and a Grade Estimator (2.2)

## 🤖 AI disclosure

**How this was built**
- I designed the workflow, decided what it should do, and tested it on my own collection (cards, coins, cameras, watches and memorabilia).
- Gemini helped draft the original v1 setup guide and script.
- Claude (Anthropic) wrote most of the v2.x code and documentation from my direction, including the Grade Estimator, dashboard, free/paid editions and test suite. I reviewed and ran everything before publishing, but read the code before you trust it with your data.

**What the AI does when you run it**
- **Identifies items and fills in details** from your photos (Google's Gemini API).
- **Estimates prices.** Free tier: from the model's own knowledge. Paid tier: from sold listings it finds with Google Search. Either can pick the wrong variant or condition.
- **Estimates card grades** (Grade Estimator). This is a pre-grade from photos, not a grading service, and it can't see everything a grader with a lamp can.
- **Never** grades, authenticates or certifies anything in your own columns, and never overwrites values you've typed.

**Your data**
- Photos and item details are sent to the Gemini API only to identify, price and grade items. Everything else stays in your own Google Sheet and Drive.
- On the free tier, Google may use what you send to improve its products. On the paid tier, Google says it doesn't. See [docs/TIERS.md](docs/TIERS.md).

Always double-check anything valuable against real sold listings or an expert.

## 🤝 Contributing

Ideas for new categories and better field guides are especially welcome. See [CONTRIBUTING.md](CONTRIBUTING.md).

## ⚖️ Disclaimer

**Use at your own risk.** This is a personal hobby project, shared as-is with no warranty (see [LICENSE](LICENSE)).

- **You're responsible for any charges** on your Google account if you use the paid tier, including from background jobs, retries, bugs or Google price changes.
- **Values and grades are AI estimates, not appraisals.** Don't buy, sell, insure or submit cards for grading based on them alone.
- **Not affiliated with** Google, eBay, PSA or any grading company. Names are used only to describe what the script works with.
- Google can change its APIs, models, limits and prices at any time.

Full details: [docs/TIERS.md](docs/TIERS.md#use-at-your-own-risk).

## 📄 License

Released under the [MIT License](LICENSE).

<sub>Not affiliated with or endorsed by Google, PriceCharting, or any manufacturer. All trademarks belong to their respective owners.</sub>
