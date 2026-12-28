# Building the AppSheet App

These steps turn the Collection Catalogue spreadsheet into a phone app. AppSheet's menus change from time to time, so a label may differ slightly from what's written here.

## 1. Create the app

1. Open the **Collection Catalogue** spreadsheet and click **Extensions → AppSheet → Create an app**.
2. In the editor, click **Data** and add these tables with **+ Add table** if they aren't there already:
   - **Items**
   - Each category tab: **Watches, Coins, Cameras, Cards, Memorabilia, Other** (and any you add later)

   You don't need Catalogue Dashboard, Categories or Lists as tables.

## 2. Items table columns

Open **Data → Items** and set:

| Column | Type | Settings |
|---|---|---|
| Item ID | Text | **Key = ON.** Auto Compute → **Initial value** (not App formula): `"ITEM-" & UNIQUEID()` |
| Name | Text | **Label = ON.** Data Validity → Require?: `ISBLANK([Photo 1])` so photo-only saves don't need typing |
| Category | Enum | Values: Watch, Coin, Camera, Trading Card, Memorabilia, Other (plus any you add). Check **Allow other values**. Leave the initial value blank so the AI decides when you don't pick one |
| Photo 1, Photo 2, Photo 3 | Image | |
| Qty | Number | Initial value `1` |
| Cost Basis ($), AI Est. Value ($), Manual Value ($) | Price | |
| Value Source, Status, Entry Method | Enum | Values from the Lists tab. Status initial value `"New"`. Entry Method initial value `"Photo ID"` |
| eBay Sold Search | Url | Editable = OFF. Shows as a tappable link to eBay sold listings |
| AI Confidence | Percent | Editable = OFF |
| AI Notes | LongText | Editable = OFF |
| Date Added | Date | Initial value `TODAY()` |

**Add a value column (virtual).** Click **+ Add virtual column**, name it `Value`, type Price, App formula:
```
IF(ISNOTBLANK([Manual Value ($)]), [Manual Value ($)], [AI Est. Value ($)]) * [Qty]
```

## 3. Category table columns

For **each** category table (Watches, Coins, Cameras, Cards, Memorabilia, Other):

1. Set **Item ID** to **Key = ON** and **Type = Ref**, with Source table **Items**.
2. Turn on **Is a part of?** so details are created and shown together with the item.

AppSheet then adds a virtual column to Items called something like **Related Watches**. That's what shows the details on the item's page.

**Show only the relevant details.** In **Data → Items**, open each "Related …" virtual column and set **Show?** to match its category, for example:
```
[Category] = "Watch"
```

> If AppSheet won't let the key column be a Ref, leave Item ID as Text/Key in the category table and add the reference with a virtual column on Items instead: `REF_ROWS("Watches", "Item ID")`.

## 4. Views

- **Collection** (Views → Items): View type **Deck** or **Gallery**, Group by **Category**, Group aggregate **SUM :: Value**. Gallery shows photos large, which is nice for watches and cameras.
- **Needs Review:** Data → **Slices → + New slice** on Items with the condition `[Status] = "Needs Review"`. Then **Views → + New view** using that slice. This is your to-check list.
- **Fast camera form** (Views → Items_Form): set Column order to **Manual** and drag **Photo 1, Photo 2, Photo 3** to the top, followed by **Category**.
- **Search:** in Data → Items, check **Search** for Name, Category, Maker / Brand, Storage Location and Notes.
- **Photo browser:** Views → **+ New view**, For this data **Items**, View type **Gallery**, Sort by **Value** descending, Group by **Category**. Tap the filter icon in the app to narrow by any column. Add a slice like `[Value] >= 100` for a "Worth a look" view.

## 5. Install on your phone

Install **AppSheet** from the Google Play Store (or the App Store), sign in with the same Google account, open your app and allow camera access.

## 6. Grade Checks table

For the Grade Estimator ([GRADE-ESTIMATOR.md](GRADE-ESTIMATOR.md)).

1. **Data → + Add table → Grade Checks.**
2. Set the columns:

| Column | Type | Settings |
|---|---|---|
| Check ID | Text | **Key = ON.** Initial value `"GC-" & UNIQUEID()` |
| Card | Text | **Label = ON.** Not required |
| Front Photo, Back Photo | Image | Front Photo required |
| Item ID | Ref | Source table **Items**. Optional: link the check to a card in your catalogue |
| Status | Enum | Values: New, Done, Needs Better Photos, Error, Retry. Initial value `"New"` |
| Every result column (Est. Grade through Date Checked) | (as detected) | Editable = OFF. Show? `CONTEXT("ViewType") <> "Form"` so the form only shows the photos |
| Confidence | Percent | |
| Raw ($), Value at Est. Grade ($), PSA 9 ($), PSA 10 ($) | Price | |
| eBay Sold Search | Url | |

3. **Views → + New view**, name it **Grade Check**, For this data **Grade Checks**, View type **Deck**, position **Menu** or **Left**. Its **+** button opens the form.
4. **Bot:** Automation → **+ New bot** → event **Data change, Adds only**, table **Grade Checks** → step **Call a script**, choose your Collection Catalogue project and the function **estimateNewGrades**.

## 7. After upgrading to 2.2

The Cards tab gained six columns (PSA 8 ($), PSA 9 ($), PSA 10 ($), Graded Comps, Worth Grading?, AI Pre-Grade). Open **Data → Cards** and click **Regenerate structure** so the app sees them. Set the three PSA columns to **Price** and all six to **Editable = OFF**.

## Tips for good photos

| Category | Photos that help most |
|---|---|
| Watches | 1: dial, straight on. 2: caseback (reference and serial are often there). 3: clasp or the side between the lugs |
| Coins | 1: obverse. 2: reverse. Use a plain dark background and light from the side, not straight on, so worn details show |
| Cameras | 1: front with the lens. 2: top plate. 3: serial number plate or the bottom |
| Trading cards | 1: front. 2: back. For grade checks, see the photo tips in [GRADE-ESTIMATOR.md](GRADE-ESTIMATOR.md) |
| Memorabilia | 1: overall. 2: tags, labels or printed text. 3: any signature |
| Other | 1: overall. 2: any maker's mark, signature or label |
