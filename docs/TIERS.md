# Free tier or paid tier?

There are two editions of the script. They're the same code with different settings, so you can switch later without losing anything.

| | **Free-tier edition** | **Paid-tier edition** |
|---|---|---|
| File | [`src/free-tier/Code.gs`](../src/free-tier/Code.gs) | [`src/paid-tier/Code.gs`](../src/paid-tier/Code.gs) |
| You need | A Google account and a free Gemini API key | The same, **plus a billing account linked to your Gemini API project** |
| Cost | $0 | **Pay as you go.** Billed to your Google Cloud account (see below) |
| Prices | The AI's own estimates, without looking anything up | **Live:** checks recent eBay sold listings with Google Search |
| PSA 8/9/10 values for cards | Mostly blank (only for very well-known cards) | Filled in from graded sales it finds |
| Grade Estimator | Works; prices mostly blank | Works, with raw and graded prices |
| Speed | About 13 requests a minute, plus Google's daily caps | Much faster; big imports finish in hours, not days |
| Your photos and prompts | Google **may use them to improve its products** | Google says they're **not used to improve its products** |
| Starts working | Right away | Only after you set `PAID_TIER_ACKNOWLEDGED = true` |

**Start with the free tier** unless you specifically want live prices. You can switch at any time by pasting the other file into your script project; your spreadsheet stays as it is.

---

## ⚠️ Before you use the paid tier

**The paid tier can cost you money, and the script makes calls in the background without asking each time.** Read all of this first.

### Requirements

1. A Gemini API key from [Google AI Studio](https://aistudio.google.com/apikey) in a project with **billing enabled** (AI Studio → your project → **Set up billing**).
2. A payment method on that Google Cloud billing account.
3. **A budget alert.** In [Google Cloud Billing](https://console.cloud.google.com/billing) → **Budgets & alerts**, create a budget (say $5 or $10 a month) with email alerts at 50%, 90% and 100%. Note that a budget alert **warns you; it doesn't stop charges**.

A **Google One / Google AI Pro subscription does not cover API usage.** It's billed separately.

### What you're charged for

Check current prices on the [Gemini API pricing page](https://ai.google.dev/gemini-api/docs/pricing). They change, and some rise on set dates. As of December 2026:

- **Every AI call** is billed by the amount of text and image data sent and received ("tokens"). For a personal collection this is usually small, but high-resolution photos and long answers cost more.
- **Live search** (`USE_SEARCH_FOR_PRICES`) has a monthly free allowance shared across Gemini 3 models, then a charge per 1,000 searches. **One item can trigger more than one search**, and each one counts.
- **Background jobs multiply calls:** `importInbox` / the bulk worker, `refreshEverything`, `recheckAllPrices`, `startBackfill` and `importGradeInbox` each work through your whole queue or collection. Price checks on 400 items mean about 400 calls and at least 400 searches.

### Keeping costs under control

- Watch usage at [AI Studio → Usage](https://aistudio.google.com/usage) and in Cloud Billing reports, especially for the first few days.
- Stop every background job at once: run `stopRefresh`, then `stopBulkProcessing`, `stopRecheckAll` and `stopBackfill`. You can also delete triggers under **Triggers** in the script editor.
- To pause all spending immediately, unlink billing from the project in Google Cloud. The script then gets errors instead of making charged calls.
- Turn `USE_SEARCH_FOR_PRICES` to `false` to keep the speed of the paid tier without search charges.
- Don't share your API key. Anyone with it can run up charges on your account.

### Turning it on

1. Paste [`src/paid-tier/Code.gs`](../src/paid-tier/Code.gs) into your script project.
2. Read the banner at the top of the file.
3. Change `PAID_TIER_ACKNOWLEDGED = false` to `true` and save. Until you do, the script stops with a message and sends nothing to the API.

---

## Use at your own risk

This is a personal hobby project shared as-is, with no warranty of any kind (see the [license](../LICENSE)).

- **You're responsible for any API charges** on your Google account, including charges from background jobs, retries, bugs, or Google changing its prices.
- **Values and grades are AI estimates, not appraisals.** They can be wrong, sometimes badly. Don't buy, sell, insure or submit for grading based on them alone; check real sold listings and ask an expert for anything valuable.
- **The Grade Estimator is not affiliated with PSA** or any grading company, and an estimate is not a prediction of the grade you'll get.
- **Your data:** photos are sent to Google's Gemini API to be identified. Everything else stays in your own Google Drive and Sheets. Read Google's terms for the tier you use.
- Google can change its APIs, models, limits and prices at any time, which can break the script or change what it costs.
