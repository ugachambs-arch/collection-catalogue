# Grade Estimator

Take a photo of the front and back of one card and get an estimated PSA grade, what's holding it back, and what the card sells for raw and graded. It's a **pre-grade** to help you decide whether a card is worth sending in, not a promise of what PSA will give it.

## What it can and can't judge

| | From good photos |
|---|---|
| **Centering** (front and back) | Good. It estimates border ratios like 60/40 |
| **Corners and edges** | Reasonable, in sharp, close photos |
| **Surface** | Limited. Light scratches and print lines usually need angled light to show, so the AI is told to lean lower when unsure |
| **Back** | Only if you include a back photo. Without one, confidence drops and back centering is "not checked" |

It never estimates a 10 unless the photos are sharp and it sees no flaw at all.

## Using it in the app

1. Set up the **Grade Checks** table in AppSheet once (see [APPSHEET.md](APPSHEET.md#6-grade-checks-table)).
2. Open **Grade Check**, shoot the **Front Photo** and **Back Photo**, and save. Optional: type the card name in **Card** if you know it, and pick the catalogue **Item ID** to link it.
3. The bot runs `estimateNewGrades`, and the row fills in within a minute or two.

## Importing a batch from Drive

1. Make a Drive folder named **Grade Inbox**.
2. Add photos so that, sorted by name, each card's **front comes first and then its back** (for example `IMG_0001` front, `IMG_0002` back, `IMG_0003` front...). Phone cameras number shots in order, so shooting front then back for each card works.
3. Run `importGradeInbox`. Each pair becomes a row, and the background worker checks them.

## What you get

| Column | Meaning |
|---|---|
| Est. Grade, Grade Range | e.g. `8.5`, `8-9` |
| Confidence | How sure it is. Below about 60% means the photos didn't show enough |
| Centering (Front / Back), Corners, Edges, Surface | Short notes on each |
| Grade Notes | The main things holding the grade back |
| Photo Tips | What to reshoot, if anything. Status becomes **Needs Better Photos** when the photos weren't good enough to judge |
| Raw ($), Value at Est. Grade ($), PSA 9 ($), PSA 10 ($) | Recent sold prices (with live search on) |
| Worth Grading? | **Yes**, **PSA 10 only**, **No** or **No comps**, using your grading cost (below) |

If you linked an **Item ID**, the card's details row also gets an **AI Pre-Grade** note. Your own **Grading Company / Grade Score / Cert #** columns are never touched.

To check a card again, set its Status to **Retry**.

## Photo tips for grading

- Card flat on a plain, dark, non-shiny background, the card filling most of the frame
- Shoot straight down, not at an angle, so centering can be measured
- Even, bright light with no glare. Take it out of the sleeve or top loader if you can
- High-resolution photos are fine: big files are uploaded to Gemini automatically (`INLINE_IMAGE_MAX_BYTES`)
- For surface flaws, an extra photo under a lamp at a low angle shows scratches the AI would otherwise miss. Use it as the front photo on a second check

## Settings (top of `Code.gs`)

| Setting | Default | |
|---|---|---|
| `GRADING_COST_USD` | `45` | What grading one card costs you all in (fee plus shipping both ways). In December 2026 PSA Value was $39.99 a card, or $31.99 for Bulk with a Collectors Club membership. Check their current price list |
| `WORTH_GRADING_MIN_GAIN_USD` | `25` | "Yes" only when the graded value, minus the cost, beats raw by at least this much |
| `GRADE_MODELS` | Paid: `gemini-3.8-flash` first. Free: `gemini-3.5-flash` first | The strongest available model first, since close-up judgement matters here. 3.8 Flash costs more per call, but grade checks are few |
| `GRADE_MAX_PER_RUN` | `3` | Checks per bot run |

After changing the two money settings, run `recomputeWorthGrading` to update every card (no AI calls).
