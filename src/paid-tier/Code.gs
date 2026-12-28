/*! ==========================================================================
 *  PAID-TIER EDITION - READ BEFORE USING. THIS CAN COST YOU MONEY.
 *  - Needs: a Gemini API project with a billing account linked in Google AI Studio / Google Cloud.
 *    A Google One or Google AI Pro subscription does NOT cover API usage; it is billed separately.
 *  - Charges: every AI call is billed per token. Live price search (USE_SEARCH_FOR_PRICES) is billed per
 *    search after a monthly free allowance, and one item can trigger several searches. Bulk imports,
 *    rechecks and backfills make hundreds of calls in the background without asking.
 *  - Before you start: set a budget alert in Google Cloud Billing, and check current prices at
 *    https://ai.google.dev/gemini-api/docs/pricing. Prices change.
 *  - Then set PAID_TIER_ACKNOWLEDGED = true below. Until you do, the script won't call the API.
 *  - Privacy: on the paid tier, Google says your prompts and photos are not used to improve its products.
 *  - Stop all background jobs any time: stopRefresh, stopBulkProcessing, stopRecheckAll, stopBackfill.
 *  Use at your own risk. Provided as-is, with no warranty. You are responsible for any charges.
 *  ========================================================================== */
/**
 * Collection Catalogue v2.2: photo-to-database for any collectible
 * ----------------------------------------------------------------
 * Snap a photo in the AppSheet app. This script:
 *   1. Classifies the item (watch, coin, camera, trading card, ...) unless you picked a category
 *   2. Extracts category-specific details using the prompt and fields defined in the Categories tab
 *   3. Writes shared fields to the Items tab and details to that category's tab
 *   4. Flags low-confidence results as "Needs Review"
 *
 * Setup (see docs/SETUP.md):
 *   - Create this as a STANDALONE project at script.google.com (not Extensions > Apps Script)
 *   - Run setApiKey() once, then put the placeholder back
 *   - Run createCatalogueSpreadsheet() once to build a new spreadsheet (or setSpreadsheetId() to use one you made)
 *   - Optional: run migrateCardsFromCollection() to bring over a v1 card Collection tab
 *
 * Adding a category needs no code changes: add a row to the Categories tab and a tab with
 * "Item ID" plus the columns you want. See docs/CATEGORIES.md.
 *
 * New in 2.2:
 *   - Trading cards get PSA 8 / 9 / 10 values and a "Worth Grading?" verdict. startBackfill() fills them in for cards you already have
 *   - Grade Estimator: front + back photos in the Grade Checks tab -> estimated PSA grade (docs/GRADE-ESTIMATOR.md)
 *   - Bigger dashboard, plus Browse (filters, sorting, photos) and Pivot (slicers) tabs. rebuildDashboard() rebuilds them (docs/DASHBOARD.md)
 */

// ===== Edition settings =====
// PAID-TIER EDITION. Bills your Google Cloud account. See docs/TIERS.md.
const EDITION = 'paid';
// Set to true only after reading docs/TIERS.md and setting a budget alert.
const PAID_TIER_ACKNOWLEDGED = false;
const DELAY_MS = 1000;                  // pause between Gemini calls (paid rate limits are much higher)
const USE_SEARCH_FOR_PRICES = true;     // live eBay sold prices via Google Search. Billed per search after the monthly free allowance
const BULK_MAX_ITEMS_PER_RUN = 100;     // the bulk worker keeps going until this many or the 4-minute limit
const BULK_TRIGGER_MINUTES = 5;         // how often the bulk worker runs while there is a queue (1, 5, 10, 15 or 30)
// Models to try, in order. If one is overloaded or unavailable, the script moves to the next.
// Check current names and prices at https://ai.google.dev/gemini-api/docs/models and edit these any time.
const GEMINI_MODELS = ['gemini-3.5-flash-lite', 'gemini-3.5-flash', 'gemini-3.8-flash'];  // identifying and pricing: cheapest first
// Grade Estimator: the strongest Flash model first. It costs more per call (a few cents per check), but grading is low volume
const GRADE_MODELS = ['gemini-3.8-flash', 'gemini-3.5-flash', 'gemini-3.5-flash-lite'];
// ===== End of edition settings =====

// ===== Settings =====
const MAX_ITEMS_PER_RUN = 5;       // each item can take 2 calls; keeps runs well under the 6-minute limit
const REVIEW_THRESHOLD = 0.75;     // below this AI confidence, Status becomes "Needs Review"
const MAX_PHOTOS = 3;
const BUSY_RETRY_WAITS_MS = [4000, 12000];  // waits before retrying the same model when it's overloaded, before moving to the next
const RUN_TIME_LIMIT_MS = 4 * 60 * 1000;     // stop starting new items after 4 minutes (Apps Script stops at 6)
// Bulk import: drop photos in this Drive folder (or a subfolder named after a category, e.g. "Trading Card")
const INBOX_FOLDER = 'Catalogue Inbox';
const IMPORT_PAIR_PHOTOS = false;            // true: every 2 photos in a folder (by file name order) are the front and back of ONE item
const WORTH_A_LOOK_USD = 100;      // dashboard counts items at or above this unit value (editable on the dashboard)
const RECHECK_DAYS = 90;           // recheckPrices() refreshes AI estimates older than this
const MAX_RECHECKS_PER_RUN = 10;

// Trading cards: values at PSA 8, 9 and 10 (best with USE_SEARCH_FOR_PRICES on), and a "Worth Grading?" verdict
const GRADING_COST_USD = 45;            // what grading one card costs you, all in (fee + shipping both ways). Check PSA's current prices
const WORTH_GRADING_MIN_GAIN_USD = 25;  // "Yes" only if the graded value, minus the grading cost, beats raw by at least this much

// Grade Estimator: front + back photos of one card -> estimated PSA grade (a pre-grade, not a guarantee)
const GRADE_TAB = 'Grade Checks';
const GRADE_INBOX_FOLDER = 'Grade Inbox';  // Drive folder for bulk grade checks: photos in name order, front then back
const GRADE_MAX_PER_RUN = 3;
const INLINE_IMAGE_MAX_BYTES = 6 * 1024 * 1024;  // bigger photos are uploaded to Gemini's file store instead of sent inline

const ITEMS_TAB = 'Items';
const CATEGORIES_TAB = 'Categories';
const DASHBOARD_TAB = 'Catalogue Dashboard';   // separate name so a v1 'Dashboard' tab is never overwritten
const LISTS_TAB = 'Lists';
const DATA_TAB = 'Data';        // one formula row per item with values worked out; feeds the dashboard, Browse and Pivot
const BROWSE_TAB = 'Browse';    // filter, sort and click through photos
const PIVOT_TAB = 'Pivot';      // a pivot table with slicers you can rearrange
const THUMBS_TAB = 'Thumbs';    // hidden: a small photo per item, used by Browse
const BROWSE_ROWS = 300;        // Browse shows photos for up to this many results

// Card columns the AI fills on every price check (these are overwritten, unlike your own columns)
const GRADED_FIELDS = ['PSA 8 ($)', 'PSA 9 ($)', 'PSA 10 ($)', 'Graded Comps'];
// Card columns the script works out itself (never asked of the AI)
const SCRIPT_FIELDS = ['Worth Grading?', 'AI Pre-Grade'];

const GRADE_HEADERS = [
  'Check ID', 'Front Photo', 'Back Photo', 'Item ID', 'Status', 'Card',
  'Est. Grade', 'Grade Range', 'Confidence', 'Centering (Front)', 'Centering (Back)',
  'Corners', 'Edges', 'Surface', 'Grade Notes', 'Photo Tips',
  'Raw ($)', 'Value at Est. Grade ($)', 'PSA 9 ($)', 'PSA 10 ($)', 'Worth Grading?', 'eBay Sold Search',
  'Entry Method', 'Date Checked', 'Notes'
];
const GRADE_STATUS = { NEW: 'New', PROCESSING: 'Processing...', DONE: 'Done', PHOTOS: 'Needs Better Photos', ERROR: 'Error', RETRY: 'Retry' };

const ITEMS_HEADERS = [
  'Item ID', 'Category', 'Name', 'Maker / Brand', 'Year / Era',
  'Photo 1', 'Photo 2', 'Photo 3',
  'Qty', 'Cost Basis ($)', 'AI Est. Value ($)', 'Manual Value ($)', 'Value Source',
  'AI Confidence', 'Status', 'Storage Location', 'Entry Method',
  'Date Added', 'Last Price Check', 'eBay Sold Search', 'AI Notes', 'Notes'
];

const CATEGORIES_HEADERS = ['Category', 'Tab Name', 'Active', 'Recognition Hints', 'Field Guide', 'Value Guidance'];

const STATUS = {
  NEW: 'New', PROCESSING: 'Processing...', IDENTIFIED: 'Identified', REVIEW: 'Needs Review',
  ERROR: 'Error', RETRY: 'Retry', SOLD: 'Sold'
};

const LISTS = {
  'Status': ['New', 'Identified', 'Needs Review', 'Retry', 'Error', 'Sold'],
  'Value Source': ['AI estimate', 'AI + live search', 'eBay sold (checked)', 'My estimate', 'PriceCharting', 'Appraisal'],
  'Entry Method': ['Photo ID', 'Bulk Import', 'Manual Entry', 'PriceCharting Import', 'Migrated']
};

// How every value is estimated: what this exact item, as-is and ungraded, has recently sold for on eBay.
const PRICING_RULES = 'Price this exact item (same model, variant, year, and edition) as it appears, ungraded and without certificates, ' +
  'based on typical recent eBay SOLD listings in the US, not asking prices. If it is a common variant of a rarer one, price the common one ' +
  'unless the photo clearly shows the rare one. Do not assess grade, authenticity, or certification.';

const SEARCH_PRICING_NOTE = 'Use Google Search to check recent eBay SOLD listings (or other recent completed sales) for this exact item ' +
  'before you set estimated_value_usd. Base the number on actual sold prices you found, and in notes say roughly how many sales you saw and their range.';

// Starter categories. Edit these in the Categories tab after setup; this list is only used once.
const DEFAULT_CATEGORIES = [
  {
    category: 'Watch', tab: 'Watches',
    hints: 'Wristwatches and pocket watches: dial, hands, case, crown, bracelet or strap, caseback.',
    fields: ['Brand', 'Model', 'Reference #', 'Serial #', 'Movement Type', 'Caliber', 'Case Size (mm)',
      'Case Material', 'Dial Color', 'Strap / Bracelet', 'Year / Era', 'Box & Papers', 'Service History', 'Condition'],
    guide: 'Reference # is the model reference printed on the dial, caseback, or between the lugs (e.g. SKX007K, A168WA-1). ' +
      'Movement Type: Automatic, Manual, Quartz, Solar, Kinetic, or Spring Drive. Caliber is the movement number if visible or well known (e.g. 7S26, NH35). ' +
      'Read the serial # only if it is clearly visible. Leave Box & Papers and Service History blank; the owner fills those in.',
    value: 'Price this reference in the condition shown, watch only, without box and papers.'
  },
  {
    category: 'Coin', tab: 'Coins',
    hints: 'Coins, tokens, and medals, including ancient and antique coins. Often photographed obverse and reverse.',
    fields: ['Country / Issuer', 'Denomination', 'Year / Date', 'Mint Mark', 'Ruler / Era', 'Metal', 'Weight (g)',
      'Diameter (mm)', 'Catalog Ref', 'Obverse', 'Reverse', 'Grade', 'Certification', 'Condition Notes'],
    guide: 'Read dates and mint marks exactly as struck; do not guess digits that are worn away (write "worn" instead). ' +
      'For ancient coins give the ruler, mint, and approximate date range, and a catalog reference (Sear, RIC, RPC) only if you are confident. ' +
      'For modern coins use a Krause (KM) number if known. Obverse/Reverse: short description of each side. ' +
      'Leave Grade and Certification blank; the owner adds those later if wanted.',
    value: 'Price this type in roughly the condition shown. Bullion coins: note in notes that value tracks metal price. Use low confidence for worn or ancient coins.'
  },
  {
    category: 'Camera', tab: 'Cameras',
    hints: 'Film and vintage cameras, lenses, and camera accessories.',
    fields: ['Brand', 'Model', 'Serial #', 'Year / Era', 'Camera Type', 'Film Format', 'Lens Mount',
      'Lens Attached', 'Shutter Working', 'Meter Working', 'Cosmetic Condition', 'Accessories'],
    guide: 'Camera Type: SLR, Rangefinder, TLR, Point & Shoot, Medium Format, Instant, Folding, Box, etc. ' +
      'Film Format: 35mm, 120, 4x5, APS, Instant, etc. Read the serial # from the body if visible; some brands date cameras by serial. ' +
      'Lens Attached: full lens name if visible (e.g. Canon FD 50mm f/1.8). Leave Shutter Working and Meter Working blank; the owner tests those.',
    value: 'Price this body (with the attached lens if visible) as untested, which is how most eBay sales are listed.'
  },
  {
    category: 'Trading Card', tab: 'Cards',
    hints: 'Sports, Pokemon, Magic: The Gathering, Yu-Gi-Oh!, One Piece, Lorcana, Star Wars, and other trading cards, raw or in a grading slab.',
    fields: ['Genre', 'Set Name', 'Release Date', 'Card #', 'Variant', 'Card Description', 'Language',
      'Condition', 'Grading Company', 'Grade Score', 'Cert #', 'Ungraded ($)', 'Graded ($)', 'PriceCharting ID',
      'PSA 8 ($)', 'PSA 9 ($)', 'PSA 10 ($)', 'Graded Comps', 'Worth Grading?', 'AI Pre-Grade'],
    guide: 'Genre: Pokemon, Baseball, Basketball, Football, Hockey, Soccer, F1, Star Wars, Magic: The Gathering, Yu-Gi-Oh!, One Piece, Lorcana, Non-Sport, or Other. ' +
      'Set Name without the franchise prefix (e.g. Surging Sparks, 2026 Topps Chrome F1). Card # without the # symbol. ' +
      'Variant: Base, Holo, Reverse Holo, Refractor, Checker Flag, 1st Edition, etc. ' +
      'Leave Condition, Grading Company, Grade Score, Cert #, Graded ($) and PriceCharting ID blank; the owner adds those later if wanted.',
    value: 'Ungraded ($) is a number in USD for this exact card and variant, raw. The estimated value equals Ungraded ($).'
  },
  {
    category: 'Memorabilia', tab: 'Memorabilia',
    hints: 'Sports, music, film, and pop-culture memorabilia: jerseys, balls, bats, helmets, programs, ticket stubs, pennants, posters, figures, pins, signed items, and promotional pieces.',
    fields: ['Type', 'Subject', 'Team / Franchise', 'Person / Player', 'Event / Year', 'Maker / Brand', 'Signed', 'Size',
      'Markings', 'Authentication'],
    guide: 'Type: what it is (e.g. game program, replica jersey, signed baseball, ticket stub). Subject: sport, band, film, or brand. ' +
      'Event / Year: the game, season, tour, or year it is from, only if printed on it. Signed: "Yes" only if a signature is visible, otherwise blank; never judge if it is genuine. ' +
      'Markings: printed text, tags, or labels you can read. Leave Authentication blank; the owner adds that later if wanted.',
    value: 'Price it as an unauthenticated item. If it looks signed, price the unsigned version and mention the signature in notes.'
  },
  {
    category: 'Other', tab: 'Other',
    hints: 'Anything that does not fit another category: memorabilia, toys, vinyl, art, antiques, etc.',
    fields: ['Type', 'Maker', 'Model / Title', 'Year / Era', 'Materials', 'Markings', 'Condition', 'Description'],
    guide: 'Type: what kind of object this is (e.g. signed baseball, vinyl record, die-cast car). Markings: any maker marks, signatures, serials, or labels you can read.',
    value: 'Estimate a typical resale value if the item is identifiable; otherwise use 0 and low confidence.'
  }
];

// ===== One-time setup =====

// Run ONCE with your real key, then put the placeholder back and Save. Never commit or share your real key.
function setApiKey() {
  PropertiesService.getScriptProperties().setProperty('GEMINI_API_KEY', 'PASTE_YOUR_API_KEY_HERE');
  Logger.log('API key saved.');
}

// Use this if you already made a spreadsheet yourself. Paste its ID (between /d/ and /edit in the URL) and run once.
function setSpreadsheetId() {
  PropertiesService.getScriptProperties().setProperty('SPREADSHEET_ID', 'YOUR_SPREADSHEET_ID');
  Logger.log('Spreadsheet ID saved.');
}

// Creates a new, fully set-up spreadsheet in your Drive and remembers its ID. Run once.
function createCatalogueSpreadsheet() {
  const ss = SpreadsheetApp.create('Collection Catalogue');
  buildCatalogue_(ss);
  PropertiesService.getScriptProperties().setProperty('SPREADSHEET_ID', ss.getId());
  Logger.log('Created: ' + ss.getUrl());
  Logger.log('Spreadsheet ID saved to Script Properties. Next: open it and create the AppSheet app (docs/APPSHEET.md).');
}

// Adds any missing tabs, headers, and the dashboard to the spreadsheet set with setSpreadsheetId(). Safe to re-run.
function setUpExistingSpreadsheet() {
  buildCatalogue_(getSpreadsheet_());
  Logger.log('Set-up complete.');
}

function buildCatalogue_(ss) {
  const items = ensureSheet_(ss, ITEMS_TAB, ITEMS_HEADERS);
  ensureSheet_(ss, CATEGORIES_TAB, CATEGORIES_HEADERS);
  ensureSheet_(ss, LISTS_TAB, Object.keys(LISTS));

  // Categories rows and their tabs
  const catSheet = ss.getSheetByName(CATEGORIES_TAB);
  const existing = readTable_(catSheet).rows.map(r => String(r['Category']).trim());
  DEFAULT_CATEGORIES.forEach(c => {
    if (existing.indexOf(c.category) === -1) {
      catSheet.appendRow([c.category, c.tab, true, c.hints, c.guide, c.value]);
    }
    ensureSheet_(ss, c.tab, ['Item ID'].concat(c.fields));
  });

  // Lists tab (used by dropdowns here and by AppSheet Enum values if you like)
  const listsSheet = ss.getSheetByName(LISTS_TAB);
  const keys = Object.keys(LISTS);
  keys.forEach((k, i) => {
    const vals = LISTS[k].map(v => [v]);
    listsSheet.getRange(2, i + 1, vals.length, 1).setValues(vals);
  });

  // Dropdowns and formats on Items
  const h = headerIndex_(ITEMS_HEADERS);
  const catNames = DEFAULT_CATEGORIES.map(c => c.category);
  setDropdown_(items, h['Category'], catNames);
  setDropdown_(items, h['Status'], LISTS['Status']);
  setDropdown_(items, h['Value Source'], LISTS['Value Source']);
  setDropdown_(items, h['Entry Method'], LISTS['Entry Method']);
  ['Cost Basis ($)', 'AI Est. Value ($)', 'Manual Value ($)'].forEach(name => {
    items.getRange(2, h[name] + 1, items.getMaxRows() - 1, 1).setNumberFormat('$#,##0.00');
  });
  items.getRange(2, h['AI Confidence'] + 1, items.getMaxRows() - 1, 1).setNumberFormat('0%');
  ['Date Added', 'Last Price Check'].forEach(name => {
    items.getRange(2, h[name] + 1, items.getMaxRows() - 1, 1).setNumberFormat('yyyy-mm-dd');
  });

  // Grade Estimator tab
  const grades = ensureSheet_(ss, GRADE_TAB, GRADE_HEADERS);
  const g = headerIndex_(readTable_(grades).headers);
  setDropdown_(grades, g['Status'], Object.keys(GRADE_STATUS).map(k => GRADE_STATUS[k]).filter(s => s !== GRADE_STATUS.PROCESSING));
  ['Raw ($)', 'Value at Est. Grade ($)', 'PSA 9 ($)', 'PSA 10 ($)'].forEach(name => {
    grades.getRange(2, g[name] + 1, grades.getMaxRows() - 1, 1).setNumberFormat('$#,##0.00');
  });
  grades.getRange(2, g['Confidence'] + 1, grades.getMaxRows() - 1, 1).setNumberFormat('0%');
  grades.getRange(2, g['Date Checked'] + 1, grades.getMaxRows() - 1, 1).setNumberFormat('yyyy-mm-dd');

  buildViews_(ss);

  // Tidy up the default blank sheet if it is still there
  const sheet1 = ss.getSheetByName('Sheet1');
  if (sheet1 && ss.getSheets().length > 1 && sheet1.getLastRow() === 0) ss.deleteSheet(sheet1);
}

function ensureSheet_(ss, name, headers) {
  let sheet = ss.getSheetByName(name);
  if (!sheet) sheet = ss.insertSheet(name);
  const lastCol = sheet.getLastColumn();
  const current = lastCol > 0 ? sheet.getRange(1, 1, 1, lastCol).getValues()[0].map(String) : [];
  if (current.filter(String).length === 0) {
    sheet.getRange(1, 1, 1, headers.length).setValues([headers]);
  } else {
    // Append any missing headers without disturbing existing columns
    const missing = headers.filter(x => current.indexOf(x) === -1);
    if (missing.length) sheet.getRange(1, lastCol + 1, 1, missing.length).setValues([missing]);
  }
  const width = sheet.getLastColumn();
  sheet.getRange(1, 1, 1, width).setFontWeight('bold').setBackground('#1f3a5f').setFontColor('#ffffff');
  sheet.setFrozenRows(1);
  return sheet;
}

function setDropdown_(sheet, colIndex, values) {
  const rule = SpreadsheetApp.newDataValidation().requireValueInList(values, true).setAllowInvalid(true).build();
  sheet.getRange(2, colIndex + 1, sheet.getMaxRows() - 1, 1).setDataValidation(rule);
}

function colLetter_(index0) {
  let n = index0 + 1, s = '';
  while (n > 0) { const m = (n - 1) % 26; s = String.fromCharCode(65 + m) + s; n = Math.floor((n - 1) / 26); }
  return s;
}

// ===== Dashboard, Browse, Pivot =====
// Run rebuildDashboard() any time to rebuild these tabs (your Items and category tabs are never touched).
function rebuildDashboard() {
  buildViews_(getSpreadsheet_());
  Logger.log('Dashboard, Browse, Pivot and Data tabs rebuilt.');
}

function buildViews_(ss) {
  buildData_(ss);
  const thumbs = ensureSheet_(ss, THUMBS_TAB, ['Item ID', 'Thumbnail', 'Photo Link', 'Photo Path']);
  try { thumbs.hideSheet(); } catch (e) { /* already hidden */ }
  buildDashboard_(ss);
  buildBrowse_(ss);
  try { buildPivot_(ss); } catch (e) { Logger.log('Pivot tab skipped: ' + e.message); }
}

const DATA_HEADERS = ['Item ID', 'Category', 'Name', 'Maker / Brand', 'Year / Era', 'Status', 'Storage Location', 'Entry Method',
  'Date Added', 'Qty', 'Unit Value ($)', 'Total Value ($)', 'Cost Basis ($)', 'Gain / Loss ($)', 'Value Band', 'Value Source',
  'Last Price Check', 'eBay Sold Search', 'PSA 9 ($)', 'PSA 10 ($)', 'Worth Grading?'];
// Data columns by letter: A Item ID ... L Total Value, O Value Band, R eBay, S PSA 9, T PSA 10, U Worth Grading?

// One row per item, worked out by a single formula, so every view uses the same numbers
function buildData_(ss) {
  const items = ss.getSheetByName(ITEMS_TAB);
  const ih = headerIndex_(readTable_(items).headers);
  const r = name => {
    if (!(name in ih)) throw new Error(`Items tab is missing the "${name}" column.`);
    const L = colLetter_(ih[name]);
    return `${ITEMS_TAB}!${L}2:${L}`;
  };

  // Card columns, looked up by Item ID from the trading card tab (blank for other categories)
  const cardCat = DEFAULT_CATEGORIES.find(c => c.category === 'Trading Card');
  let cardTab = cardCat.tab;
  try { const c = findCategory_(loadCategories_(ss), 'Trading Card'); if (c) cardTab = c.tab; } catch (e) { /* use default */ }
  const cards = ss.getSheetByName(cardTab);
  const ch = cards ? headerIndex_(readTable_(cards).headers) : {};
  const lastCard = cards ? colLetter_(Math.max(cards.getLastColumn(), 1) - 1) : 'A';
  const card = name => (cards && ch['Item ID'] === 0 && name in ch)
    ? `ARRAYFORMULA(IF(id="","",IFERROR(VLOOKUP(id,'${cardTab}'!$A$2:$${lastCard},${ch[name] + 1},FALSE),nil)))`
    : 'ARRAYFORMULA(IF(id="","",nil))';

  // nil = a truly empty cell (not ""), so QUERY keeps number columns as numbers
  const formula = '=LET(' +
    'nil,IFERROR(0/0),' +
    `id,${r('Item ID')},` +
    `qty,ARRAYFORMULA(IF(id="","",IF(${r('Qty')}="",1,IFERROR(${r('Qty')}+0,1)))),` +
    `unit,ARRAYFORMULA(IF(id="","",IFERROR(IF(${r('Manual Value ($)')}<>"",${r('Manual Value ($)')}+0,${r('AI Est. Value ($)')}+0),0))),` +
    'line,ARRAYFORMULA(IF(id="","",IFERROR(qty*unit,0))),' +
    `cost,ARRAYFORMULA(IF(id="","",IF(${r('Cost Basis ($)')}="",nil,IFERROR(${r('Cost Basis ($)')}+0,nil)))),` +
    'gain,ARRAYFORMULA(IF(id="","",IF(ISNUMBER(cost),line-cost,nil))),' +
    'band,ARRAYFORMULA(IF(id="","",IF(unit<5,"1. Under $5",IF(unit<25,"2. $5-25",IF(unit<100,"3. $25-100",IF(unit<500,"4. $100-500","5. $500+")))))),' +
    'IFERROR(FILTER({' + [
      'id', r('Category'), r('Name'), r('Maker / Brand'), r('Year / Era'), r('Status'), r('Storage Location'), r('Entry Method'),
      r('Date Added'), 'qty', 'unit', 'line', 'cost', 'gain', 'band', r('Value Source'), r('Last Price Check'), r('eBay Sold Search'),
      card('PSA 9 ($)'), card('PSA 10 ($)'), card('Worth Grading?')
    ].join(',') + '},id<>""),""))';

  let d = ss.getSheetByName(DATA_TAB);
  if (!d) d = ss.insertSheet(DATA_TAB);
  d.clear();
  d.getRange(1, 1, 1, DATA_HEADERS.length).setValues([DATA_HEADERS])
    .setFontWeight('bold').setBackground('#1f3a5f').setFontColor('#ffffff');
  d.setFrozenRows(1);
  // Room for the whole collection plus growth
  const need = items.getLastRow() + 1000;
  if (d.getMaxRows() < need) d.insertRowsAfter(d.getMaxRows(), need - d.getMaxRows());
  d.getRange('A2').setFormula(formula);
  const n = d.getMaxRows() - 1;
  ['K', 'L', 'M', 'N', 'S', 'T'].forEach(c => d.getRange(`${c}2:${c}`).setNumberFormat('$#,##0.00'));
  ['I', 'Q'].forEach(c => d.getRange(`${c}2:${c}`).setNumberFormat('yyyy-mm-dd'));
  return n;
}

function buildDashboard_(ss) {
  let d = ss.getSheetByName(DASHBOARD_TAB);
  if (!d) d = ss.insertSheet(DASHBOARD_TAB, 0);
  d.clear();
  try { d.getCharts().forEach(c => d.removeChart(c)); } catch (e) { /* no charts */ }
  const D = c => `${DATA_TAB}!${c}2:${c}`;
  const RANGE = `${DATA_TAB}!A1:U`;
  const q = (sql, empty) => `=IFERROR(QUERY(${RANGE},"${sql}",1),"${empty || 'Nothing yet'}")`;
  const head = (cell, text) => d.getRange(cell).setValue(text).setFontWeight('bold').setFontSize(12);

  d.getRange('A1').setValue('Collection Catalogue').setFontSize(18).setFontWeight('bold');
  d.getRange('A2').setValue('Value = Manual Value if you entered one, otherwise the AI estimate. Browse tab: filter, sort and open photos. Pivot tab: build your own breakdowns.')
    .setFontColor('#666666');

  // Headline numbers
  d.getRange('A4:E4').setValues([['Total Value', 'Total Cost Basis', 'Gain / Loss', 'Items', 'Total Qty']]).setFontWeight('bold').setBackground('#e8eef6');
  d.getRange('A5:E5').setFormulas([[`=SUM(${D('L')})`, `=SUM(${D('M')})`, '=A5-B5', `=COUNTIF(${D('A')},"?*")`, `=SUM(${D('J')})`]])
    .setFontSize(14).setFontWeight('bold');
  d.getRange('A5:C5').setNumberFormat('$#,##0.00');
  d.getRange('A7:E7').setValues([['Avg Value per Piece', 'Needs Review', 'Worth a Look', 'Cards Worth Grading', `Prices Over ${RECHECK_DAYS} Days Old`]])
    .setFontWeight('bold').setBackground('#e8eef6');
  d.getRange('A8:E8').setFormulas([[
    '=IFERROR(A5/E5,0)',
    `=COUNTIF(${D('F')},"${STATUS.REVIEW}")`,
    `=COUNTIF(${D('K')},">="&$H$8)`,
    `=COUNTIF(${D('U')},"Yes")`,
    `=COUNTIFS(${D('A')},"?*",${D('Q')},"<"&(TODAY()-${RECHECK_DAYS}))`
  ]]).setFontSize(14).setFontWeight('bold');
  d.getRange('A8').setNumberFormat('$#,##0.00');
  d.getRange('H7:H8').setValues([['Worth a look at ($)'], [WORTH_A_LOOK_USD]]);
  d.getRange('H7').setFontWeight('bold').setBackground('#e8eef6');
  d.getRange('H8').setNumberFormat('$#,##0').setBackground('#fff4d6');
  d.getRange('I8').setValue('<- change this; "Worth a Look" counts pieces worth at least this much').setFontColor('#666666');

  // By category, with gain and share of total
  head('A10', 'By category');
  d.getRange('A11').setFormula(q("select B, count(A), sum(J), sum(L) where A <> '' group by B order by sum(L) desc label B 'Category', count(A) 'Items', sum(J) 'Qty', sum(L) 'Value'", 'No items yet'));
  d.getRange('E11:G11').setValues([['Cost Basis', 'Gain / Loss', 'Share of Value']]).setFontWeight('bold');
  const cf = [];
  for (let r = 12; r <= 31; r++) cf.push([
    `=IF(A${r}="","",SUMIF(${D('B')},A${r},${D('M')}))`, `=IF(A${r}="","",D${r}-E${r})`, `=IF(A${r}="","",IFERROR(D${r}/$A$5,0))`]);
  d.getRange('E12:G31').setFormulas(cf);
  d.getRange('D12:F31').setNumberFormat('$#,##0.00');
  d.getRange('G12:G31').setNumberFormat('0%');

  // Value bands and status
  head('A33', 'By value (per piece)');
  d.getRange('A34').setFormula(q("select O, count(A), sum(L) where A <> '' group by O order by O label O 'Value Band', count(A) 'Items', sum(L) 'Value'"));
  d.getRange('C35:C41').setNumberFormat('$#,##0.00');
  head('E33', 'By status');
  d.getRange('E34').setFormula(q("select F, count(A), sum(L) where A <> '' group by F order by count(A) desc label F 'Status', count(A) 'Items', sum(L) 'Value'"));
  d.getRange('G35:G41').setNumberFormat('$#,##0.00');

  // Where things are, and where the values came from
  head('A43', 'By storage location (top 15)');
  d.getRange('A44').setFormula(q("select G, count(A), sum(L) where A <> '' group by G order by sum(L) desc limit 15 label G 'Location', count(A) 'Items', sum(L) 'Value'"));
  d.getRange('C45:C60').setNumberFormat('$#,##0.00');
  head('E43', 'By value source');
  d.getRange('E44').setFormula(q("select P, count(A), sum(L) where A <> '' group by P order by sum(L) desc label P 'Value Source', count(A) 'Items', sum(L) 'Value'"));
  d.getRange('G45:G60').setNumberFormat('$#,##0.00');

  // Lists
  head('A62', 'Top 15 by value');
  d.getRange('A63').setFormula(q("select C, B, K, J, L, R where A <> '' order by L desc limit 15 label C 'Name', B 'Category', K 'Each', J 'Qty', L 'Value', R 'eBay sold'"));
  d.getRange('C64:C78').setNumberFormat('$#,##0.00');
  d.getRange('E64:E78').setNumberFormat('$#,##0.00');
  head('A80', 'Recently added');
  d.getRange('A81').setFormula(q("select C, B, L, I where A <> '' order by I desc limit 10 label C 'Name', B 'Category', L 'Value', I 'Added'"));
  d.getRange('C82:C91').setNumberFormat('$#,##0.00');
  d.getRange('D82:D91').setNumberFormat('yyyy-mm-dd');
  head('A93', 'Cards worth grading');
  d.getRange('A94').setFormula(q("select C, K, S, T, U where U = 'Yes' or U = 'PSA 10 only' order by S desc limit 25 label C 'Card', K 'Raw', S 'PSA 9', T 'PSA 10', U 'Worth Grading?'",
    'None yet. Graded values fill in as cards are priced (run startBackfill once for existing cards).'));
  d.getRange('B95:D119').setNumberFormat('$#,##0.00');

  d.setColumnWidth(1, 260);
  for (let c = 2; c <= 8; c++) d.setColumnWidth(c, 120);

  // Charts (skipped quietly if the chart service isn't available)
  try {
    d.insertChart(d.newChart().setChartType(Charts.ChartType.BAR)
      .addRange(d.getRange('A11:A31')).addRange(d.getRange('D11:D31'))
      .setNumHeaders(1).setOption('title', 'Value by category').setOption('legend', { position: 'none' })
      .setPosition(10, 10, 0, 0).build());
    d.insertChart(d.newChart().setChartType(Charts.ChartType.PIE)
      .addRange(d.getRange('A34:A41')).addRange(d.getRange('B34:B41'))
      .setNumHeaders(1).setOption('title', 'Pieces by value band')
      .setPosition(33, 10, 0, 0).build());
  } catch (e) { Logger.log('Charts skipped: ' + e.message); }
}

const SORT_OPTIONS = ['Value: high to low', 'Value: low to high', 'Total value (x qty): high to low', 'Newest first', 'Oldest first',
  'Name A-Z', 'Category', 'Gain: high to low'];

function buildBrowse_(ss) {
  let b = ss.getSheetByName(BROWSE_TAB);
  if (!b) b = ss.insertSheet(BROWSE_TAB, 1);
  b.clear();
  const first = 7, last = first + BROWSE_ROWS - 1;

  // Lists for the dropdowns: categories stay in step with the Categories tab
  const lists = ss.getSheetByName(LISTS_TAB);
  const lc = Object.keys(LISTS).length + 1;
  lists.getRange(1, lc).setValue('Browse Category').setFontWeight('bold');
  lists.getRange(2, lc).setFormula(`=IFERROR({"All";FILTER(${CATEGORIES_TAB}!A2:A,${CATEGORIES_TAB}!A2:A<>"")},"All")`);
  const lcl = colLetter_(lc - 1);

  b.getRange('A1').setValue('Browse your collection').setFontSize(18).setFontWeight('bold');
  b.getRange('A2').setValue('Set the yellow filters. Results update as you change them. Click "Open photo" for the full picture.').setFontColor('#666666');
  b.getRange('B3:H3').setValues([['Category', 'Status', 'Search name / maker / year', 'Min value ($)', 'Max value ($)', 'Sort by', 'Results']])
    .setFontWeight('bold').setBackground('#e8eef6');
  b.getRange('B4:G4').setValues([['All', 'All', '', '', '', SORT_OPTIONS[0]]]).setBackground('#fff4d6');
  b.getRange('B4').setDataValidation(SpreadsheetApp.newDataValidation()
    .requireValueInRange(lists.getRange(`${lcl}2:${lcl}`), true).setAllowInvalid(false).build());
  b.getRange('C4').setDataValidation(SpreadsheetApp.newDataValidation()
    .requireValueInList(['All'].concat(LISTS['Status']), true).setAllowInvalid(false).build());
  b.getRange('G4').setDataValidation(SpreadsheetApp.newDataValidation()
    .requireValueInList(SORT_OPTIONS, true).setAllowInvalid(false).build());
  b.getRange('E4:F4').setNumberFormat('$#,##0');
  b.getRange('H4').setFormula(`=COUNTIF(N${first}:N,"?*")`).setFontWeight('bold');

  // Sort column (position in the result) and direction, from the Sort by choice. Kept in hidden columns R:S.
  b.getRange('R4').setFormula('=SWITCH($G$4,"Value: low to high",6,"Total value (x qty): high to low",7,"Newest first",12,"Oldest first",12,"Name A-Z",1,"Category",2,"Gain: high to low",9,6)');
  b.getRange('S4').setFormula('=OR($G$4="Value: low to high",$G$4="Oldest first",$G$4="Name A-Z",$G$4="Category")');

  b.getRange('A6:P6').setValues([['Photo', 'Name', 'Category', 'Maker / Brand', 'Year / Era', 'Qty', 'Each', 'Total', 'Cost Basis',
    'Gain / Loss', 'Status', 'Location', 'Added', 'Item ID', 'Photo', 'eBay']])
    .setFontWeight('bold').setBackground('#1f3a5f').setFontColor('#ffffff');
  b.setFrozenRows(6);

  const X = c => `${DATA_TAB}!${c}2:${c}`;
  b.getRange(`B${first}`).setFormula('=IFERROR(SORT(FILTER({' +
    ['C', 'B', 'D', 'E', 'J', 'K', 'L', 'M', 'N', 'F', 'G', 'I', 'A'].map(X).join(',') + '},' +
    `${X('A')}<>"",` +
    `($B$4="All")+($B$4="")+(${X('B')}=$B$4),` +
    `($C$4="All")+($C$4="")+(${X('F')}=$C$4),` +
    `($D$4="")+ISNUMBER(SEARCH($D$4,${X('C')}&" "&${X('D')}&" "&${X('E')})),` +
    `($E$4="")+(${X('K')}>=N($E$4)),` +
    `($F$4="")+(${X('K')}<=N($F$4))` +
    '),$R$4,$S$4),"No matches. Loosen a filter.")');

  // Per row: thumbnail, a link to the full photo, and the eBay sold search
  const rows = [];
  for (let r = first; r <= last; r++) {
    rows.push([
      `=IF($N${r}="","",IFERROR(XLOOKUP($N${r},${THUMBS_TAB}!$A$2:$A,${THUMBS_TAB}!$B$2:$B,""),""))`
    ]);
  }
  b.getRange(`A${first}:A${last}`).setFormulas(rows);
  const links = [];
  for (let r = first; r <= last; r++) {
    links.push([
      `=IF($N${r}="","",IFERROR(LET(u,XLOOKUP($N${r},${THUMBS_TAB}!$A$2:$A,${THUMBS_TAB}!$C$2:$C,""),IF(u="","",HYPERLINK(u,"Open photo"))),""))`,
      `=IF($N${r}="","",IFERROR(LET(u,XLOOKUP($N${r},${DATA_TAB}!$A$2:$A,${DATA_TAB}!$R$2:$R,""),IF(u="","",HYPERLINK(u,"eBay sold"))),""))`
    ]);
  }
  b.getRange(`O${first}:P${last}`).setFormulas(links);

  b.getRange(`G${first}:J${last}`).setNumberFormat('$#,##0.00');
  b.getRange(`M${first}:M${last}`).setNumberFormat('yyyy-mm-dd');
  b.setRowHeights(first, BROWSE_ROWS, 64);
  b.setColumnWidth(1, 72);
  b.setColumnWidth(2, 260);
  b.setColumnWidth(4, 200);
  b.hideColumns(18, 2);
}

function buildPivot_(ss) {
  let p = ss.getSheetByName(PIVOT_TAB);
  if (!p) p = ss.insertSheet(PIVOT_TAB, 2);
  try { p.getPivotTables().forEach(t => t.remove()); } catch (e) { /* none */ }
  try { p.getSlicers().forEach(s => s.remove()); } catch (e) { /* none */ }
  p.clear();
  const data = ss.getSheetByName(DATA_TAB);
  const src = data.getRange(1, 1, data.getMaxRows(), DATA_HEADERS.length);
  const col = name => DATA_HEADERS.indexOf(name) + 1;
  const F = SpreadsheetApp.PivotTableSummarizeFunction;
  const notBlank = SpreadsheetApp.newFilterCriteria().whenCellNotEmpty().build();

  p.getRange('A1').setValue('Pivot').setFontSize(18).setFontWeight('bold');
  p.getRange('A2').setValue('Use the slicers to filter both tables. To rearrange, click a table and use the Pivot table editor on the right (drag fields into Rows, Columns, Values).')
    .setFontColor('#666666');

  const t1 = p.getRange('A9').createPivotTable(src);
  t1.addRowGroup(col('Category'));
  t1.addPivotValue(col('Item ID'), F.COUNTA).setDisplayName('Items');
  t1.addPivotValue(col('Qty'), F.SUM).setDisplayName('Qty');
  t1.addPivotValue(col('Total Value ($)'), F.SUM).setDisplayName('Value');
  t1.addPivotValue(col('Cost Basis ($)'), F.SUM).setDisplayName('Cost Basis');
  t1.addFilter(col('Item ID'), notBlank);

  const t2 = p.getRange('H9').createPivotTable(src);
  t2.addRowGroup(col('Value Band'));
  t2.addColumnGroup(col('Category'));
  t2.addPivotValue(col('Item ID'), F.COUNTA).setDisplayName('Items');
  t2.addFilter(col('Item ID'), notBlank);

  // Slicers across the top
  [['Category', 1], ['Status', 3], ['Value Band', 5], ['Storage Location', 7]].forEach(([name, at]) => {
    try {
      const s = p.insertSlicer(src, 4, at);
      s.setColumnFilterCriteria(col(name), null);
      s.setTitle(name);
      s.setApplyToPivotTables(true);
    } catch (e) { Logger.log(`Slicer "${name}" skipped: ${e.message}`); }
  });
}

// ===== Thumbnails for the Browse tab =====
// Saves a small copy of each item's first photo in the hidden Thumbs tab, plus a link to the full photo.
// New items get one automatically; refreshThumbnails() fills in the rest.
function refreshThumbnails() {
  const r = refreshThumbnails_(Date.now() + RUN_TIME_LIMIT_MS);
  Logger.log(`Thumbnails: ${r.done} added, ${r.remaining} still to do.` + (r.remaining ? ' Run again, or use startBackfill.' : ''));
}

function refreshThumbnails_(deadline) {
  const ss = getSpreadsheet_();
  const items = readTable_(ss.getSheetByName(ITEMS_TAB));
  const thumbs = ensureSheet_(ss, THUMBS_TAB, ['Item ID', 'Thumbnail', 'Photo Link', 'Photo Path']);
  const t = readTable_(thumbs);
  const have = {};
  t.rows.forEach(r => have[String(r['Item ID']).trim()] = String(r['Photo Path'] || ''));
  let done = 0, remaining = 0, missing = 0;
  for (const row of items.rows) {
    const id = String(row['Item ID'] || '').trim();
    const path = String(row['Photo 1'] || '').trim();
    if (!id || !path || have[id] === path) continue;
    if (Date.now() > deadline) { remaining++; continue; }
    const f = findDriveImage_(path);
    if (!f) { missing++; continue; }
    upsertThumb_(ss, id, f, path);
    have[id] = path;
    done++;
  }
  return { done: done, remaining: remaining, missing: missing };
}

function upsertThumb_(ss, itemId, file, path) {
  const sheet = ensureSheet_(ss, THUMBS_TAB, ['Item ID', 'Thumbnail', 'Photo Link', 'Photo Path']);
  const t = readTable_(sheet);
  const existing = t.rows.find(r => String(r['Item ID']).trim() === itemId);
  const rowNum = existing ? existing._rowNum : sheet.getLastRow() + 1;
  sheet.getRange(rowNum, 1, 1, 4).setValues([[itemId, '', file.getUrl(), path || '']]);
  try {
    const blob = file.getThumbnail();
    if (blob) {
      const img = SpreadsheetApp.newCellImage()
        .setSourceUrl('data:' + (blob.getContentType() || 'image/png') + ';base64,' + Utilities.base64Encode(blob.getBytes()))
        .setAltTextTitle(itemId).build();
      sheet.getRange(rowNum, 2).setValue(img);
    }
  } catch (e) {
    Logger.log(`No thumbnail for ${itemId} (the photo link still works): ${e.message}`);
  }
}

// ===== Main: called by the AppSheet Automation Bot (or run manually) =====

function identifyNewItems() { return runIdentify_(MAX_ITEMS_PER_RUN); }

// Returns { processed, stoppedBusy, locked }
function runIdentify_(maxItems, deadline) {
  deadline = deadline || Date.now() + RUN_TIME_LIMIT_MS;
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(1000)) { Logger.log('Another run is already in progress. Exiting.'); return { processed: 0, locked: true }; }
  let processed = 0, stoppedBusy = false;

  try {
    const apiKey = getApiKey_();
    const ss = getSpreadsheet_();
    const itemsSheet = ss.getSheetByName(ITEMS_TAB);
    const items = readTable_(itemsSheet);
    const categories = loadCategories_(ss);
    if (!categories.length) throw new Error('No active categories. Check the Categories tab.');

    const started = Date.now();
    for (const row of items.rows) {
      if (Date.now() > deadline) { Logger.log('Running out of time for this run. The rest will run next time.'); break; }
      if (processed >= maxItems) { Logger.log(`Batch limit reached (${maxItems}). The rest will run next time.`); break; }
      if (!needsIdentification_(row)) continue;

      const rowNum = row._rowNum;
      const photos = ['Photo 1', 'Photo 2', 'Photo 3'].map(k => String(row[k] || '').trim()).filter(String).slice(0, MAX_PHOTOS);
      const files = photos.map(findDriveImage_).filter(f => f);
      if (!files.length) { Logger.log(`Row ${rowNum}: photo not found in Drive yet (${photos[0]}).`); continue; }

      const originalStatus = row['Status'];
      setCell_(itemsSheet, items.h, rowNum, 'Status', STATUS.PROCESSING);
      SpreadsheetApp.flush();

      const images = files.map(f => fileToPart_(f, apiKey));
      const result = identifyItem_(row, images, categories, apiKey);

      if (result.rateLimited) {
        setCell_(itemsSheet, items.h, rowNum, 'Status', originalStatus || STATUS.NEW);
        Logger.log(`Row ${rowNum}: Gemini is busy or rate-limited. Put back to "${originalStatus || STATUS.NEW}"; run again later.`);
        stoppedBusy = true;
        break;
      }
      if (result.error) {
        setCell_(itemsSheet, items.h, rowNum, 'Status', STATUS.ERROR);
        setCell_(itemsSheet, items.h, rowNum, 'AI Notes', String(result.error).slice(0, 500));
        Logger.log(`Row ${rowNum}: ${result.error}`);
        processed++;
        continue;
      }

      writeResult_(ss, itemsSheet, items.h, row, result);
      try { upsertThumb_(ss, String(itemsSheet.getRange(rowNum, items.h['Item ID'] + 1).getValue()), files[0], photos[0]); }
      catch (e) { Logger.log(`Row ${rowNum}: thumbnail skipped (${e.message}).`); }
      processed++;
      Logger.log(`Row ${rowNum}: ${result.category.category} - ${result.data.name} (confidence ${result.confidence})`);
    }
  } finally {
    lock.releaseLock();
  }
  return { processed: processed, stoppedBusy: stoppedBusy };
}

// ===== Grade Estimator =====
// Add a row to the Grade Checks tab with a Front Photo and a Back Photo (the AppSheet "Grade Check" form does this),
// or drop photo pairs in the "Grade Inbox" Drive folder and run importGradeInbox().
// The AI gives a pre-grade on PSA's scale with what's holding it back, plus raw and graded prices.
// It can't see light surface scratches the way a grader with a lamp can, so treat it as a guide.
function estimateNewGrades() { return runGradeChecks_(GRADE_MAX_PER_RUN); }

function needsGrade_(row) {
  const status = String(row['Status'] || '').trim();
  if (!String(row['Front Photo'] || '').trim()) return false;
  return status === '' || status === GRADE_STATUS.NEW || status === GRADE_STATUS.RETRY;
}

// Returns { processed, locked }
function runGradeChecks_(maxItems, deadline) {
  deadline = deadline || Date.now() + RUN_TIME_LIMIT_MS;
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(1000)) { Logger.log('Another run is already in progress. Exiting.'); return { processed: 0, locked: true }; }
  let processed = 0;
  try {
    const apiKey = getApiKey_();
    const ss = getSpreadsheet_();
    const sheet = ss.getSheetByName(GRADE_TAB);
    if (!sheet) { Logger.log(`No "${GRADE_TAB}" tab yet. Run setUpExistingSpreadsheet() first.`); return { processed: 0 }; }
    const t = readTable_(sheet);
    const set = (rowNum, k, v) => setCell_(sheet, t.h, rowNum, k, v);

    for (const row of t.rows) {
      if (!needsGrade_(row)) continue;
      if (processed >= maxItems || Date.now() > deadline) { Logger.log('Grade checks: the rest will run next time.'); break; }
      const rowNum = row._rowNum;
      const front = findDriveImage_(row['Front Photo']);
      const backPath = String(row['Back Photo'] || '').trim();
      const back = backPath ? findDriveImage_(backPath) : null;
      if (!front || (backPath && !back)) { Logger.log(`Grade check row ${rowNum}: photo not in Drive yet.`); continue; }

      if (!String(row['Check ID'] || '').trim()) set(rowNum, 'Check ID', 'GC-' + Utilities.getUuid().replace(/-/g, '').slice(0, 8).toUpperCase());
      const original = row['Status'];
      set(rowNum, 'Status', GRADE_STATUS.PROCESSING);
      SpreadsheetApp.flush();

      const parts = [{ text: 'Photo A: FRONT of the card' }, fileToPart_(front, apiKey)];
      if (back) parts.push({ text: 'Photo B: BACK of the card' }, fileToPart_(back, apiKey));
      const hint = String(row['Card'] || '').trim();
      const r = callGemini_(gradePrompt_(!!back, hint), parts, apiKey, { search: USE_SEARCH_FOR_PRICES, models: GRADE_MODELS, highRes: true });

      if (r.rateLimited || r.busy) { set(rowNum, 'Status', original || GRADE_STATUS.NEW); Logger.log('Gemini busy; grade checks paused until the next run.'); break; }
      if (!r.data) { set(rowNum, 'Status', GRADE_STATUS.ERROR); set(rowNum, 'Grade Notes', String(r.error || 'no answer').slice(0, 500)); processed++; continue; }
      writeGradeResult_(ss, sheet, t.h, row, r.data, !!back);
      processed++;
      Utilities.sleep(DELAY_MS);
    }
  } finally {
    lock.releaseLock();
  }
  return { processed: processed };
}

function writeGradeResult_(ss, sheet, h, row, d, hadBack) {
  const rowNum = row._rowNum;
  const set = (k, v) => setCell_(sheet, h, rowNum, k, v);
  const n = v => { const x = toNumber_(v); return x === null || x <= 0 ? '' : x; };
  const grade = toNumber_(d.estimated_grade);
  if (!String(row['Card'] || '').trim() && d.card) set('Card', d.card);
  set('Est. Grade', grade === null ? '' : grade);
  set('Grade Range', String(d.grade_range || '').trim());
  set('Confidence', toConfidence_(d.confidence));
  set('Centering (Front)', d.centering_front || '');
  set('Centering (Back)', hadBack ? (d.centering_back || '') : 'not checked (no back photo)');
  set('Corners', d.corners || '');
  set('Edges', d.edges || '');
  set('Surface', d.surface || '');
  set('Grade Notes', String(d.notes || '').slice(0, 500));
  set('Photo Tips', String(d.photo_tips || '').slice(0, 300));
  const raw = n(d.raw_value_usd), atGrade = n(d.value_at_grade_usd), p9 = n(d.psa9_usd), p10 = n(d.psa10_usd);
  set('Raw ($)', raw); set('Value at Est. Grade ($)', atGrade); set('PSA 9 ($)', p9); set('PSA 10 ($)', p10);
  set('Worth Grading?', (p9 === '' && p10 === '') ? 'No comps' : worthVerdict_(p9 === '' ? null : p9, p10 === '' ? null : p10, raw === '' ? 0 : raw));
  const q = String(d.ebay_search || d.card || '').trim();
  if (q) set('eBay Sold Search', ebaySoldUrl_(q));
  if (!String(row['Entry Method'] || '').trim()) set('Entry Method', 'Photo ID');
  set('Date Checked', new Date());
  const poor = String(d.photo_quality || '').toLowerCase() === 'poor';
  set('Status', poor ? GRADE_STATUS.PHOTOS : GRADE_STATUS.DONE);

  // Linked to a card in the catalogue? Note the pre-grade on its details row (your own grade columns are left alone)
  const itemId = String(row['Item ID'] || '').trim();
  if (itemId && grade !== null && !poor) {
    const items = readTable_(ss.getSheetByName(ITEMS_TAB));
    const item = items.rows.find(x => String(x['Item ID']).trim() === itemId);
    const cat = item ? findCategory_(loadCategories_(ss), item['Category']) : null;
    if (cat && cat.fields.indexOf('AI Pre-Grade') !== -1) {
      setDetails_(ss, cat, itemId, { 'AI Pre-Grade': `PSA ${d.grade_range || grade} (est. ${Utilities.formatDate(new Date(), 'GMT', 'yyyy-MM-dd')})` });
    }
  }
  SpreadsheetApp.flush();
  Logger.log(`Grade check row ${rowNum}: ${d.card || 'card'} -> ${grade} (${d.grade_range || ''})`);
}

function gradePrompt_(hasBack, hint) {
  const pricing = USE_SEARCH_FOR_PRICES
    ? 'Prices: use Google Search to find recent eBay SOLD prices for this exact card (same set, number and variant): raw (ungraded), ' +
      'PSA 9, PSA 10, and PSA at your estimated grade. Use only sales you found; leave a price null if you found fewer than 2 sales.'
    : 'Prices: give raw and graded prices only if you are confident about this card; otherwise use null.';
  return `You are pre-grading ONE trading card from photos, the way a careful PSA grader would, so the owner can decide whether it is worth submitting.
${hint ? `The owner says the card is: ${hint}\n` : ''}Photo A is the front.${hasBack ? ' Photo B is the back.' : ' There is no back photo.'}

Judge on PSA's 1-10 scale:
- Centering: compare border widths left vs right and top vs bottom, as ratios like 55/45. Roughly, PSA 10 needs about 55/45 or better on the front and 75/25 on the back; PSA 9 about 60/40 front and 90/10 back; PSA 8 about 65/35 front; PSA 7 about 70/30 front; PSA 6 about 80/20 front.
- Corners: sharp, slight touch of wear, fraying, or rounded. Visible whitening on a corner usually caps the grade at 8 or lower.
- Edges: clean, light whitening, chipping, or rough cut.
- Surface: scratches, print lines, dents, stains, wax or ink marks, creases. Any crease usually means PSA 5 or lower.
Be conservative. Photos hide light scratches and print lines, so when you are unsure between two grades, pick the lower one.
Never estimate a 10 unless the photos are sharp, the card fills most of the frame, and you can see no flaw at all.
${hasBack ? '' : 'Without the back you cannot check back centering or back flaws: lower your confidence and say so in notes.\n'}If the card is in a slab or a thick holder, judge what you can see and say so.
If the photos are too blurry, small, angled, glared, or cropped to judge, set photo_quality to "poor" and say what to reshoot in photo_tips.

${pricing}

Return ONLY a JSON object:
{
  "card": "year, set, player or character, card number, variant",
  "ebay_search": "the eBay search for sold listings of this exact card, under 80 characters, no grade words",
  "estimated_grade": <number, whole or .5>,
  "grade_range": "e.g. 8-9",
  "confidence": <number from 0 to 1>,
  "centering_front": "e.g. 60/40 left-right, 55/45 top-bottom",
  "centering_back": "",
  "corners": "short note, e.g. 'three sharp, bottom-left slightly soft'",
  "edges": "",
  "surface": "",
  "notes": "the main things holding the grade back",
  "photo_quality": "good, ok, or poor",
  "photo_tips": "how to shoot it better next time, or empty",
  "raw_value_usd": <number or null>,
  "value_at_grade_usd": <number or null>,
  "psa9_usd": <number or null>,
  "psa10_usd": <number or null>
}`;
}

// Bulk grade checks: put photos in a Drive folder named "Grade Inbox", in name order front then back for each card
// (e.g. IMG_0001 front, IMG_0002 back, IMG_0003 front...). Run importGradeInbox(); the background worker does the rest.
function importGradeInbox() {
  const started = Date.now();
  const ss = getSpreadsheet_();
  const sheet = ss.getSheetByName(GRADE_TAB);
  if (!sheet) throw new Error(`No "${GRADE_TAB}" tab yet. Run setUpExistingSpreadsheet() first.`);
  const t = readTable_(sheet);
  const it = DriveApp.getFoldersByName(GRADE_INBOX_FOLDER);
  if (!it.hasNext()) {
    DriveApp.createFolder(GRADE_INBOX_FOLDER);
    Logger.log(`Created a "${GRADE_INBOX_FOLDER}" folder in your Drive. Add photos (front, then back, for each card) and run importGradeInbox again.`);
    return;
  }
  const inbox = it.next();
  const imgIt = DriveApp.getFoldersByName(GRADE_TAB + '_Images');
  let dest, prefix;
  if (imgIt.hasNext()) { dest = imgIt.next(); prefix = GRADE_TAB + '_Images/'; }
  else {
    const doneIt = inbox.getFoldersByName('Imported');
    dest = doneIt.hasNext() ? doneIt.next() : inbox.createFolder('Imported');
    prefix = '';
  }
  const files = [];
  const fi = inbox.getFiles();
  while (fi.hasNext()) { const f = fi.next(); if (String(f.getMimeType()).indexOf('image/') === 0) files.push(f); }
  files.sort((a, b) => a.getName().localeCompare(b.getName(), undefined, { numeric: true }));
  if (files.length % 2) Logger.log('Odd number of photos: the last one is checked front-only.');

  const width = t.headers.length, rows = [];
  for (let i = 0; i < files.length; i += 2) {
    if (Date.now() - started > RUN_TIME_LIMIT_MS) { Logger.log('Ran out of time: run importGradeInbox again for the rest.'); break; }
    const id = 'GC-' + Utilities.getUuid().replace(/-/g, '').slice(0, 8).toUpperCase();
    const row = new Array(width).fill('');
    files.slice(i, i + 2).forEach((f, n) => {
      const ext = (f.getName().match(/\.[A-Za-z0-9]+$/) || ['.jpg'])[0];
      const col = n === 0 ? 'Front Photo' : 'Back Photo';
      const name = `${id}.${col}${ext}`;
      f.setName(name);
      f.moveTo(dest);
      row[t.h[col]] = prefix + name;
    });
    row[t.h['Check ID']] = id;
    row[t.h['Status']] = GRADE_STATUS.NEW;
    row[t.h['Entry Method']] = 'Bulk Import';
    rows.push(row);
  }
  if (rows.length) sheet.getRange(sheet.getLastRow() + 1, 1, rows.length, width).setValues(rows);
  Logger.log(`Imported ${rows.length} card(s) for grade checks.`);
  if (rows.length) startBulkProcessing();
}

// ===== Bulk import from a Google Drive folder =====
// 1. Put photos in a Drive folder named "Catalogue Inbox". Optional: subfolders named after a category
//    (e.g. "Catalogue Inbox/Trading Card") so the AI skips the classify step for those.
// 2. Run importInbox(). Each photo (or front/back pair, if IMPORT_PAIR_PHOTOS is true) becomes a New row in Items,
//    and the files are moved out of the inbox so they're never imported twice.
// 3. A background worker then identifies everything, every 10 minutes, and switches itself off when the queue is empty.
function importInbox() {
  const started = Date.now();
  const ss = getSpreadsheet_();
  const itemsSheet = ss.getSheetByName(ITEMS_TAB);
  const items = readTable_(itemsSheet);
  const categories = loadCategories_(ss);

  const inboxIt = DriveApp.getFoldersByName(INBOX_FOLDER);
  if (!inboxIt.hasNext()) {
    DriveApp.createFolder(INBOX_FOLDER);
    Logger.log(`Created a "${INBOX_FOLDER}" folder in your Drive. Put photos in it (or in subfolders named after a category) and run importInbox again.`);
    return;
  }
  const inbox = inboxIt.next();

  // Move photos into AppSheet's image folder when it exists, so they show up in the app too
  const imgIt = DriveApp.getFoldersByName(ITEMS_TAB + '_Images');
  let dest, prefix;
  if (imgIt.hasNext()) { dest = imgIt.next(); prefix = ITEMS_TAB + '_Images/'; }
  else {
    const doneIt = inbox.getFoldersByName('Imported');
    dest = doneIt.hasNext() ? doneIt.next() : inbox.createFolder('Imported');
    prefix = '';
    Logger.log('No "Items_Images" folder found (it appears after you save a photo in the app once). Photos go to Catalogue Inbox/Imported; the AI still works, but the app may not show them.');
  }

  // Root of the inbox = AI decides the category; a subfolder named after a category = that category
  const groups = [{ folder: inbox, category: '' }];
  const subs = inbox.getFolders();
  while (subs.hasNext()) {
    const f = subs.next();
    if (f.getName() === 'Imported') continue;
    const cat = findCategory_(categories, f.getName());
    if (!cat) Logger.log(`Subfolder "${f.getName()}" doesn't match a category; the AI will choose the category for its photos.`);
    groups.push({ folder: f, category: cat ? cat.category : '' });
  }

  const h = items.h, width = items.headers.length;
  const newRows = [];
  let outOfTime = false;
  for (const g of groups) {
    const files = [];
    const it = g.folder.getFiles();
    while (it.hasNext()) { const f = it.next(); if (String(f.getMimeType()).indexOf('image/') === 0) files.push(f); }
    files.sort((a, b) => a.getName().localeCompare(b.getName(), undefined, { numeric: true }));
    const size = IMPORT_PAIR_PHOTOS ? 2 : 1;
    for (let i = 0; i < files.length; i += size) {
      if (Date.now() - started > RUN_TIME_LIMIT_MS) { outOfTime = true; break; }
      const id = 'ITEM-' + Utilities.getUuid().replace(/-/g, '').slice(0, 8).toUpperCase();
      const row = new Array(width).fill('');
      files.slice(i, i + size).forEach((f, n) => {
        const ext = (f.getName().match(/\.[A-Za-z0-9]+$/) || ['.jpg'])[0];
        const name = `${id}.Photo ${n + 1}${ext}`;   // unique names, so the right photo is always found
        f.setName(name);
        f.moveTo(dest);
        row[h['Photo ' + (n + 1)]] = prefix + name;
      });
      row[h['Item ID']] = id;
      row[h['Category']] = g.category;
      row[h['Qty']] = 1;
      row[h['Status']] = STATUS.NEW;
      row[h['Entry Method']] = 'Bulk Import';
      row[h['Date Added']] = new Date();
      newRows.push(row);
    }
    if (outOfTime) break;
  }

  if (newRows.length) itemsSheet.getRange(itemsSheet.getLastRow() + 1, 1, newRows.length, width).setValues(newRows);
  Logger.log(`Imported ${newRows.length} item(s) from "${INBOX_FOLDER}".` + (outOfTime ? ' Ran out of time: run importInbox again for the rest.' : ''));
  if (newRows.length) startBulkProcessing();
}

// Starts the background worker (safe to run again; it never makes two)
function startBulkProcessing() {
  PropertiesService.getScriptProperties().setProperty('BULK_IDLE_RUNS', '0');
  const exists = ScriptApp.getProjectTriggers().some(t => t.getHandlerFunction() === 'bulkWorker');
  if (!exists) ScriptApp.newTrigger('bulkWorker').timeBased().everyMinutes(BULK_TRIGGER_MINUTES).create();
  Logger.log(`Bulk worker running every ${BULK_TRIGGER_MINUTES} minutes until the queue is empty. Watch progress in the Items tab.`);
}

function stopBulkProcessing() {
  ScriptApp.getProjectTriggers().filter(t => t.getHandlerFunction() === 'bulkWorker').forEach(t => ScriptApp.deleteTrigger(t));
  Logger.log('Bulk worker stopped.');
}

function bulkWorker() {
  const deadline = Date.now() + RUN_TIME_LIMIT_MS;
  const r = runIdentify_(BULK_MAX_ITEMS_PER_RUN, deadline);
  if (r.locked) return;
  const g = Date.now() < deadline ? runGradeChecks_(BULK_MAX_ITEMS_PER_RUN, deadline) : { processed: 0 };
  if (g.locked) return;
  const props = PropertiesService.getScriptProperties();
  let idle = Number(props.getProperty('BULK_IDLE_RUNS') || 0);
  idle = (r.processed + g.processed) > 0 ? 0 : idle + 1;
  props.setProperty('BULK_IDLE_RUNS', String(idle));
  // Nothing left (or nothing could be done 3 runs in a row, e.g. Gemini busy for 30 min): switch off
  if (countPending_() === 0 || idle >= 3) {
    stopBulkProcessing();
    if (idle >= 3) Logger.log('Stopped after 3 runs with no progress. Run startBulkProcessing to resume.');
    else Logger.log('Queue empty: everything is identified.');
  }
}

function countPending_() {
  const ss = getSpreadsheet_();
  const items = readTable_(ss.getSheetByName(ITEMS_TAB));
  const grades = ss.getSheetByName(GRADE_TAB);
  return items.rows.filter(needsIdentification_).length + (grades ? readTable_(grades).rows.filter(needsGrade_).length : 0);
}

// Kept so a v1 AppSheet bot that calls the old function name keeps working
function identifyNewCardPhotos() { identifyNewItems(); }

function needsIdentification_(row) {
  const photo = String(row['Photo 1'] || '').trim();
  const status = String(row['Status'] || '').trim();
  const name = String(row['Name'] || '').trim();
  if (!photo) return false;
  if (status === STATUS.RETRY) return true;
  if (status !== '' && status !== STATUS.NEW) return false;
  return name === '' || name === '?' || name.toLowerCase() === 'pending';
}

function identifyItem_(row, images, categories, apiKey) {
  // Step 1: classify, unless the user already picked a valid category
  let category = findCategory_(categories, row['Category']);
  let classifyConfidence = 1;
  if (!category) {
    const c = callGemini_(buildClassifyPrompt_(categories), images, apiKey);
    if (c.rateLimited || c.busy) return { rateLimited: true };
    if (!c.data) return { error: 'Classification failed: ' + (c.error || 'no response') };
    category = findCategory_(categories, c.data.category) || findCategory_(categories, 'Other') || categories[0];
    classifyConfidence = toConfidence_(c.data.confidence);
    Utilities.sleep(DELAY_MS);
  }

  // Step 2: extract details with that category's prompt and fields
  const e = callGemini_(buildExtractPrompt_(category), images, apiKey, { search: USE_SEARCH_FOR_PRICES });
  if (e.rateLimited || e.busy) return { rateLimited: true };
  if (!e.data) return { error: 'Detail extraction failed: ' + (e.error || 'no response') };
  Utilities.sleep(DELAY_MS);

  const confidence = Math.min(classifyConfidence, toConfidence_(e.data.confidence));
  return { category: category, data: e.data, confidence: confidence };
}

function writeResult_(ss, itemsSheet, h, row, result) {
  const rowNum = row._rowNum;
  const d = result.data;
  const setIfBlank = (key, value) => {
    if (value === undefined || value === null || value === '') return;
    const current = String(row[key] || '').trim();
    // Name is always replaced unless it was typed by you (blank, "?" and "pending" are placeholders)
    const placeholder = current === '' || current === '?' || current.toLowerCase() === 'pending';
    if (placeholder || (key === 'Name' && String(row['Status']).trim() === STATUS.RETRY)) setCell_(itemsSheet, h, rowNum, key, value);
  };

  // Item ID: AppSheet normally sets this; create one if a row was added in Sheets directly
  let itemId = String(row['Item ID'] || '').trim();
  if (!itemId) {
    itemId = 'ITEM-' + Utilities.getUuid().slice(0, 8).toUpperCase();
    setCell_(itemsSheet, h, rowNum, 'Item ID', itemId);
  }

  setCell_(itemsSheet, h, rowNum, 'Category', result.category.category);
  setIfBlank('Name', d.name || 'Unidentified item');
  setIfBlank('Maker / Brand', d.maker);
  setIfBlank('Year / Era', d.year);
  if (String(row['Qty'] || '').trim() === '') setCell_(itemsSheet, h, rowNum, 'Qty', 1);

  const value = toNumber_(d.estimated_value_usd);
  if (value !== null) {
    setCell_(itemsSheet, h, rowNum, 'AI Est. Value ($)', value);
    setCell_(itemsSheet, h, rowNum, 'Last Price Check', new Date());
    if (String(row['Value Source'] || '').trim() === '') setCell_(itemsSheet, h, rowNum, 'Value Source', USE_SEARCH_FOR_PRICES ? 'AI + live search' : 'AI estimate');
  }

  const query = String(d.ebay_search || d.name || '').trim();
  if (query && String(row['eBay Sold Search'] || '').trim() === '') setCell_(itemsSheet, h, rowNum, 'eBay Sold Search', ebaySoldUrl_(query));
  setCell_(itemsSheet, h, rowNum, 'AI Confidence', result.confidence);
  setCell_(itemsSheet, h, rowNum, 'AI Notes', String(d.notes || '').slice(0, 500));
  if (String(row['Entry Method'] || '').trim() === '') setCell_(itemsSheet, h, rowNum, 'Entry Method', 'Photo ID');
  if (String(row['Date Added'] || '').trim() === '') setCell_(itemsSheet, h, rowNum, 'Date Added', new Date());
  setCell_(itemsSheet, h, rowNum, 'Status', result.confidence < REVIEW_THRESHOLD ? STATUS.REVIEW : STATUS.IDENTIFIED);

  // Category details tab: update the row for this Item ID, or add one
  upsertDetails_(ss, result.category, itemId, d.details || {});
  if (hasGradedFields_(result.category)) {
    const unit = String(row['Manual Value ($)'] || '').trim() !== '' ? toNumber_(row['Manual Value ($)']) : value;
    updateWorthGrading_(ss, result.category, itemId, unit);
  }
  SpreadsheetApp.flush();
}

function upsertDetails_(ss, category, itemId, details) {
  const sheet = ss.getSheetByName(category.tab);
  if (!sheet) { Logger.log(`Tab "${category.tab}" not found for category ${category.category}.`); return; }
  const table = readTable_(sheet);
  let target = table.rows.find(r => String(r['Item ID']).trim() === itemId);
  if (!target) {
    const blank = table.headers.map(() => '');
    blank[table.h['Item ID']] = itemId;
    sheet.appendRow(blank);
    target = { _rowNum: sheet.getLastRow() };
    table.headers.forEach(x => target[x] = '');
  }
  table.headers.forEach(field => {
    if (field === 'Item ID' || !(field in details) || SCRIPT_FIELDS.indexOf(field) !== -1) return;
    let v = details[field];
    if (v === null || v === undefined || v === '') return;
    // never overwrite what you typed; the graded price columns are the AI's and are refreshed each time
    if (String(target[field] || '').trim() !== '' && GRADED_FIELDS.indexOf(field) === -1) return;
    if (/\(\$\)\s*$/.test(field)) { const n = toNumber_(v); if (n === null) return; v = n; }
    sheet.getRange(target._rowNum, table.h[field] + 1).setValue(v);
  });
}

// ===== Prompts =====

function buildClassifyPrompt_(categories) {
  const list = categories.map(c => `- ${c.category}: ${c.hints}`).join('\n');
  return `You are cataloguing a personal collection. Look at the photo(s) of ONE item and decide which category it belongs to.

Categories:
${list}

Return ONLY a JSON object:
{"category": "exact category name from the list", "confidence": number from 0 to 1, "reason": "a few words"}`;
}

function buildExtractPrompt_(category) {
  const fieldList = category.fields.filter(f => SCRIPT_FIELDS.indexOf(f) === -1).map(f => `    "${f}": ""`).join(',\n');
  return `You are cataloguing a personal collection. The photo(s) show ONE item in the category "${category.category}". Several photos may show different sides of the same item.

Field guide:
${category.guide || '(none)'}

Pricing:
${PRICING_RULES}
${category.value || ''}
${USE_SEARCH_FOR_PRICES ? SEARCH_PRICING_NOTE : ''}
${hasGradedFields_(category) ? gradedPricingNote_() : ''}

Rules:
- Only state what you can see or are confident about. Leave a field as an empty string rather than guessing.
- "confidence" is your overall confidence (0 to 1) that the identification is correct. Be honest: worn, blurry, rare, or ambiguous items should be below 0.7.
- "estimated_value_usd" is a number in USD per unit, or 0 if unknown.
- "ebay_search" is the eBay search you would type to find sold listings of this exact item: specific (maker, model or reference, year, variant), no condition words, under 80 characters.
- Use "notes" for anything the owner should check (e.g. "date partly worn", "could also be the 1978 variant").

Return ONLY a JSON object with exactly these keys:
{
  "name": "short descriptive name, e.g. 'Seiko SKX007 Diver' or '1921 Morgan Silver Dollar'",
  "maker": "brand, manufacturer, mint, or issuer",
  "year": "year or era, e.g. 1978, 1970s, c. 320 AD",
  "estimated_value_usd": <number>,
  "confidence": <number from 0 to 1>,
  "notes": "",
  "ebay_search": "",
  "details": {
${fieldList}
  }
}`;
}

function hasGradedFields_(category) {
  return !!category && category.fields.indexOf('PSA 9 ($)') !== -1;
}

// keys: names to use for the three prices and the summary (the card's column names, or JSON keys for rechecks)
function gradedPricingNote_(keys) {
  const k = keys || ['"PSA 8 ($)"', '"PSA 9 ($)"', '"PSA 10 ($)"', '"Graded Comps"'];
  return USE_SEARCH_FOR_PRICES
    ? 'Graded values: also find recent eBay SOLD prices for this exact card (same set, number and variant) graded PSA 8, PSA 9 and PSA 10, ' +
      `and put the typical price of each in ${k[0]}, ${k[1]} and ${k[2]} as numbers. Use only sales you actually found. ` +
      'If you found fewer than 2 sales at a grade, leave that grade blank rather than guessing. ' +
      `In ${k[3]} write a short summary, e.g. "PSA 9: 6 sales $40-55; PSA 10: 2 sales ~$140; PSA 8: none", or "no graded sales found". ` +
      'These graded values never change estimated_value_usd, which stays the raw (ungraded) price.'
    : `Graded values: fill ${k[0]}, ${k[1]} and ${k[2]} only for well-known cards whose graded prices you are confident about; ` +
      `otherwise leave them blank and write "not checked (live search is off)" in ${k[3]}. estimated_value_usd stays the raw (ungraded) price.`;
}

// ===== Gemini =====

// opts: search (Google Search grounding), models (list to try instead of GEMINI_MODELS),
//       highRes (ask for full image detail, used by the Grade Estimator)
function callGemini_(prompt, imageParts, apiKey, opts) {
  opts = opts || {};
  const search = !!opts.search;
  const models = opts.models || GEMINI_MODELS;
  const payload = {
    contents: [{ parts: [{ text: prompt }].concat(imageParts) }],
    // With search on, the model answers in text (JSON mode and search don't always mix), and the JSON is pulled out below
    generationConfig: search ? { temperature: 0.1 } : { responseMimeType: 'application/json', temperature: 0.1 }
  };
  if (opts.highRes) payload.generationConfig.mediaResolution = 'MEDIA_RESOLUTION_HIGH';
  if (search) payload.tools = [{ google_search: {} }];
  const options = {
    method: 'post',
    contentType: 'application/json',
    headers: { 'x-goog-api-key': apiKey },   // key in a header keeps it out of URLs and logs
    payload: JSON.stringify(payload),
    muteHttpExceptions: true
  };
  const BUSY = [500, 502, 503, 504];

  // Try each model in turn. Within a model, wait and retry a couple of times if it's overloaded.
  let response = null, code = 0;
  for (let m = 0; m < models.length; m++) {
    const model = models[m];
    const url = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`;
    for (let attempt = 0; attempt <= BUSY_RETRY_WAITS_MS.length; attempt++) {
      response = UrlFetchApp.fetch(url, options);
      code = response.getResponseCode();
      // A model that doesn't take the image-detail setting: drop it and ask again
      if (code === 400 && payload.generationConfig.mediaResolution && /media.?resolution/i.test(response.getContentText())) {
        delete payload.generationConfig.mediaResolution;
        options.payload = JSON.stringify(payload);
        response = UrlFetchApp.fetch(url, options);
        code = response.getResponseCode();
      }
      if (BUSY.indexOf(code) === -1) break;
      if (attempt < BUSY_RETRY_WAITS_MS.length) {
        Logger.log(`${model} busy (${code}); retrying in ${BUSY_RETRY_WAITS_MS[attempt] / 1000}s...`);
        Utilities.sleep(BUSY_RETRY_WAITS_MS[attempt]);
      }
    }
    const unavailable = code === 404 || ((code === 400 || code === 403) &&
      /model|not (found|supported|available)|free tier|permission/i.test(response.getContentText()) &&
      !/media.?resolution/i.test(response.getContentText()));
    const tryNext = BUSY.indexOf(code) !== -1 || unavailable;
    if (!tryNext) { if (m > 0) Logger.log(`Using backup model ${model}.`); break; }
    Logger.log(unavailable ? `${model} isn't available (${code}); trying the next model.` : `${model} still busy; trying the next model.`);
  }
  if (BUSY.indexOf(code) !== -1) {
    Logger.log('All models busy. The item will be retried on the next run.');
    return { busy: true };
  }
  if (code === 429) { Logger.log('Gemini 429: ' + response.getContentText()); return { rateLimited: true }; }
  if (code !== 200) return { error: `Gemini API error ${code}: ${response.getContentText().slice(0, 300)}` };

  try {
    const json = JSON.parse(response.getContentText());
    const parts = (json.candidates && json.candidates[0] && json.candidates[0].content && json.candidates[0].content.parts) || [];
    let text = parts.map(p => p.text || '').join('').trim();
    text = text.replace(/^```(?:json)?\s*/i, '').replace(/```\s*$/i, '').trim();
    if (!text) return { error: 'Empty response' };
    try { return { data: JSON.parse(text) }; } catch (e) {
      // Searched answers can wrap the JSON in a sentence or two: take the outermost {...}
      const a = text.indexOf('{'), b = text.lastIndexOf('}');
      if (a !== -1 && b > a) return { data: JSON.parse(text.slice(a, b + 1)) };
      throw e;
    }
  } catch (err) {
    return { error: 'Could not read the AI response: ' + err.message };
  }
}

// Small photos go inline. Big ones (high-res card scans) are uploaded to Gemini's file store first,
// because a request can only carry about 20 MB. Uploaded files are deleted by Google after 48 hours.
function fileToPart_(file, apiKey) {
  const blob = file.getBlob();
  const mime = blob.getContentType() || 'image/jpeg';
  const bytes = blob.getBytes();
  if (bytes.length > INLINE_IMAGE_MAX_BYTES && apiKey) {
    try { return uploadToGemini_(blob, mime, bytes.length, file.getName(), apiKey); }
    catch (e) { Logger.log(`Upload of ${file.getName()} failed (${e.message}); sending it inline instead.`); }
  }
  return { inline_data: { mime_type: mime, data: Utilities.base64Encode(bytes) } };
}

function uploadToGemini_(blob, mime, size, name, apiKey) {
  const start = UrlFetchApp.fetch('https://generativelanguage.googleapis.com/upload/v1beta/files', {
    method: 'post', contentType: 'application/json', muteHttpExceptions: true,
    headers: {
      'x-goog-api-key': apiKey, 'X-Goog-Upload-Protocol': 'resumable', 'X-Goog-Upload-Command': 'start',
      'X-Goog-Upload-Header-Content-Length': String(size), 'X-Goog-Upload-Header-Content-Type': mime
    },
    payload: JSON.stringify({ file: { display_name: String(name).slice(0, 100) } })
  });
  const hdrs = start.getAllHeaders();
  const key = Object.keys(hdrs).find(k => k.toLowerCase() === 'x-goog-upload-url');
  if (start.getResponseCode() !== 200 || !key) throw new Error('start ' + start.getResponseCode());
  const up = UrlFetchApp.fetch(hdrs[key], {
    method: 'post', contentType: mime, muteHttpExceptions: true, payload: blob,
    headers: { 'X-Goog-Upload-Offset': '0', 'X-Goog-Upload-Command': 'upload, finalize' }
  });
  if (up.getResponseCode() !== 200) throw new Error('upload ' + up.getResponseCode());
  const f = JSON.parse(up.getContentText()).file;
  return { file_data: { mime_type: f.mimeType || mime, file_uri: f.uri } };
}

// ===== Optional: refresh AI price estimates (text-only, no photos) =====
// recheckPrices: refreshes AI estimates older than RECHECK_DAYS, 10 per run. Good for a weekly trigger.
// recheckAllPrices: rechecks EVERY item with an AI or PriceCharting value right now, in the background.
// Items with a Manual Value are always left alone.
const RECHECK_PRICECHARTING_TOO = true;   // recheckAllPrices also updates cards whose value came from a PriceCharting import

function recheckPrices() {
  runRecheck_(new Date(Date.now() - RECHECK_DAYS * 24 * 3600 * 1000), MAX_RECHECKS_PER_RUN, false);
}

function recheckAllPrices() {
  const props = PropertiesService.getScriptProperties();
  props.setProperty('RECHECK_ALL_SINCE', new Date().toISOString());
  const exists = ScriptApp.getProjectTriggers().some(t => t.getHandlerFunction() === 'recheckWorker');
  if (!exists) ScriptApp.newTrigger('recheckWorker').timeBased().everyMinutes(BULK_TRIGGER_MINUTES).create();
  Logger.log(`Rechecking every item${USE_SEARCH_FOR_PRICES ? ' with live search' : ''}. Starting now, then every ${BULK_TRIGGER_MINUTES} minutes until done.`);
  recheckWorker();
}

function stopRecheckAll() {
  ScriptApp.getProjectTriggers().filter(t => t.getHandlerFunction() === 'recheckWorker').forEach(t => ScriptApp.deleteTrigger(t));
  PropertiesService.getScriptProperties().deleteProperty('RECHECK_ALL_SINCE');
  Logger.log('Recheck stopped.');
}

function recheckWorker() {
  const since = PropertiesService.getScriptProperties().getProperty('RECHECK_ALL_SINCE');
  if (!since) { stopRecheckAll(); return; }
  // Anything last checked before the recheck started still needs doing; finished items get a newer date and drop out
  const r = runRecheck_(new Date(since), BULK_MAX_ITEMS_PER_RUN, RECHECK_PRICECHARTING_TOO);
  if (r.locked) return;
  Logger.log(`Rechecked ${r.done} item(s); ${r.remaining} to go.`);
  if (r.remaining === 0) { stopRecheckAll(); Logger.log('All prices rechecked.'); }
}

// ===== One-step catch-up: identify everything new, then refresh every price =====
// Run refreshEverything() once. It replaces any bulk or recheck workers that are running, works through
// new items first and then prices, every BULK_TRIGGER_MINUTES, and switches itself off when both are done.
function refreshEverything() {
  ['bulkWorker', 'recheckWorker', 'catchUpWorker'].forEach(fn =>
    ScriptApp.getProjectTriggers().filter(t => t.getHandlerFunction() === fn).forEach(t => ScriptApp.deleteTrigger(t)));
  const props = PropertiesService.getScriptProperties();
  props.setProperty('RECHECK_ALL_SINCE', new Date().toISOString());
  props.setProperty('BULK_IDLE_RUNS', '0');
  ScriptApp.newTrigger('catchUpWorker').timeBased().everyMinutes(BULK_TRIGGER_MINUTES).create();
  Logger.log(`Catching up: new items first, then every price${USE_SEARCH_FOR_PRICES ? ' (with live search)' : ''}. Runs every ${BULK_TRIGGER_MINUTES} minutes until done. Starting now.`);
  catchUpWorker();
}

function stopRefresh() {
  ['bulkWorker', 'recheckWorker', 'catchUpWorker'].forEach(fn =>
    ScriptApp.getProjectTriggers().filter(t => t.getHandlerFunction() === fn).forEach(t => ScriptApp.deleteTrigger(t)));
  PropertiesService.getScriptProperties().deleteProperty('RECHECK_ALL_SINCE');
  Logger.log('Stopped. Run refreshEverything to start again; finished items are not redone.');
}

function catchUpWorker() {
  const deadline = Date.now() + RUN_TIME_LIMIT_MS;   // one shared time budget for both steps
  const props = PropertiesService.getScriptProperties();
  const a = runIdentify_(BULK_MAX_ITEMS_PER_RUN, deadline);
  if (a.locked) return;
  const pending = readTable_(getSpreadsheet_().getSheetByName(ITEMS_TAB)).rows.filter(needsIdentification_).length;
  let b = { done: 0, remaining: -1 };
  const since = props.getProperty('RECHECK_ALL_SINCE');
  if (pending === 0 && since && Date.now() < deadline) {
    b = runRecheck_(new Date(since), BULK_MAX_ITEMS_PER_RUN, RECHECK_PRICECHARTING_TOO, deadline);
    if (b.locked) return;
  }
  Logger.log(`This run: identified ${a.processed}, repriced ${b.done}. Still to identify: ${pending}.` + (b.remaining >= 0 ? ` Still to reprice: ${b.remaining}.` : ''));

  let idle = Number(props.getProperty('BULK_IDLE_RUNS') || 0);
  idle = (a.processed + b.done) > 0 ? 0 : idle + 1;
  props.setProperty('BULK_IDLE_RUNS', String(idle));
  if ((pending === 0 && b.remaining === 0) || !since && pending === 0) { stopRefresh(); Logger.log('All caught up.'); }
  else if (idle >= 3) { stopRefresh(); Logger.log('Stopped after 3 runs with no progress (Gemini busy or daily limit). Run refreshEverything later to continue.'); }
}

// Rechecks eligible items last priced before `cutoff`. Returns { done, remaining, locked }
// opts.graded: instead, price every identified trading card that has no graded values yet (used by startBackfill)
function runRecheck_(cutoff, maxItems, includePriceCharting, deadline, opts) {
  deadline = deadline || Date.now() + RUN_TIME_LIMIT_MS;
  const gradedOnly = !!(opts && opts.graded);
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(1000)) { Logger.log('Another run is already in progress. Exiting.'); return { done: 0, remaining: -1, locked: true }; }
  let done = 0, remaining = 0;
  try {
    const apiKey = getApiKey_();
    const ss = getSpreadsheet_();
    const sheet = ss.getSheetByName(ITEMS_TAB);
    const items = readTable_(sheet);
    const categories = loadCategories_(ss);
    const okSources = ['', 'AI estimate', 'AI + live search'].concat(includePriceCharting ? ['PriceCharting'] : []);
    const tabs = {};   // category tab -> { Item ID -> details }, read once
    const detailsFor = (category, id) => {
      if (!tabs[category.tab]) {
        const s2 = ss.getSheetByName(category.tab);
        const map = {};
        if (s2) readTable_(s2).rows.forEach(r => {
          const out = {};
          Object.keys(r).forEach(k => { if (k !== '_rowNum' && k !== 'Item ID' && r[k] !== '') out[k] = r[k]; });
          map[String(r['Item ID']).trim()] = out;
        });
        tabs[category.tab] = map;
      }
      return tabs[category.tab][id] || {};
    };
    let stop = false;

    for (const row of items.rows) {
      const src = String(row['Value Source'] || '').trim();
      const hasManual = String(row['Manual Value ($)'] || '').trim() !== '';
      if (!String(row['Name'] || '').trim()) continue;
      if ([STATUS.SOLD, STATUS.PROCESSING, STATUS.ERROR, STATUS.NEW, STATUS.RETRY].indexOf(String(row['Status'])) !== -1) continue;
      const category = findCategory_(categories, row['Category']);
      const id = String(row['Item ID']).trim();
      const details = category ? detailsFor(category, id) : {};
      if (gradedOnly) {
        if (!hasGradedFields_(category) || String(details['Graded Comps'] || '').trim() !== '') continue;
      } else {
        if (hasManual || okSources.indexOf(src) === -1) continue;
        const last = row['Last Price Check'] instanceof Date ? row['Last Price Check'] : null;
        if (last && last >= cutoff) continue;
      }
      if (stop || done >= maxItems || Date.now() > deadline) { remaining++; continue; }

      const graded = hasGradedFields_(category);
      const r = callGemini_(pricePrompt_(row, category, details), [], apiKey, { search: USE_SEARCH_FOR_PRICES });
      if (r.rateLimited || r.busy) { Logger.log('Gemini busy or rate-limited; pausing until the next run.'); stop = true; remaining++; continue; }
      if (r.data) {
        const v = toNumber_(r.data.estimated_value_usd);
        const mayReprice = !hasManual && okSources.indexOf(src) !== -1;
        if (v !== null && mayReprice) {
          setCell_(sheet, items.h, row._rowNum, 'AI Est. Value ($)', v);
          setCell_(sheet, items.h, row._rowNum, 'Value Source', USE_SEARCH_FOR_PRICES ? 'AI + live search' : 'AI estimate');
        }
        if (r.data.notes && mayReprice) {
          const prev = String(row['AI Notes'] || '').replace(/\s*\|?\s*Price check:.*$/, '').trim();
          setCell_(sheet, items.h, row._rowNum, 'AI Notes', ((prev ? prev + ' | ' : '') + 'Price check: ' + r.data.notes).slice(0, 500));
        }
        if (graded) {
          const unit = hasManual ? toNumber_(row['Manual Value ($)']) : (v !== null && mayReprice ? v : toNumber_(row['AI Est. Value ($)']));
          writeGraded_(ss, category, id, r.data, unit);
        }
        Logger.log(`Row ${row._rowNum}: ${row['Name']} -> $${v}` + (graded ? ` (PSA 9: ${r.data.psa9_usd || '-'}, PSA 10: ${r.data.psa10_usd || '-'})` : ''));
      } else {
        Logger.log(`Row ${row._rowNum}: price check failed (${r.error || 'no answer'}); skipping it this time.`);
        if (graded && gradedOnly) writeGraded_(ss, category, id, { graded_comps: 'check failed; will retry on the next full recheck' }, null);
      }
      // Mark as checked either way, so one bad item can't block the queue
      setCell_(sheet, items.h, row._rowNum, 'Last Price Check', new Date());
      done++;
      Utilities.sleep(DELAY_MS);
    }
  } finally {
    lock.releaseLock();
  }
  return { done: done, remaining: remaining };
}

function pricePrompt_(row, category, details) {
  const graded = hasGradedFields_(category);
  const clean = {};
  Object.keys(details || {}).forEach(k => { if (GRADED_FIELDS.indexOf(k) === -1 && SCRIPT_FIELDS.indexOf(k) === -1) clean[k] = details[k]; });
  return `Estimate the current typical resale value in USD of this collectible.
Category: ${row['Category']}
Name: ${row['Name']}
Maker: ${row['Maker / Brand']}
Year / Era: ${row['Year / Era']}
Details: ${JSON.stringify(clean)}
${PRICING_RULES}
${category && category.value ? category.value : ''}
${USE_SEARCH_FOR_PRICES ? SEARCH_PRICING_NOTE : ''}
${graded ? gradedPricingNote_(['psa8_usd', 'psa9_usd', 'psa10_usd', 'graded_comps']) : ''}
Return ONLY JSON: {"estimated_value_usd": number, ${graded ? '"psa8_usd": number or null, "psa9_usd": number or null, "psa10_usd": number or null, "graded_comps": "", ' : ''}"confidence": number from 0 to 1, "notes": "a few words"}`;
}

// Saves graded prices for one card and works out its Worth Grading? verdict
function writeGraded_(ss, category, itemId, data, rawUnit) {
  const n = v => { const x = toNumber_(v); return x === null || x <= 0 ? '' : x; };
  const details = {
    'PSA 8 ($)': n(data.psa8_usd), 'PSA 9 ($)': n(data.psa9_usd), 'PSA 10 ($)': n(data.psa10_usd),
    'Graded Comps': String(data.graded_comps || '').trim() || 'no graded sales found'
  };
  setDetails_(ss, category, itemId, details);
  updateWorthGrading_(ss, category, itemId, rawUnit);
}

// "Yes": PSA 9 minus grading cost beats raw by WORTH_GRADING_MIN_GAIN_USD. "PSA 10 only": only a 10 would. Else "No" / "No comps".
function worthVerdict_(psa9, psa10, raw) {
  raw = raw || 0;
  if (psa9 === null && psa10 === null) return 'No comps';
  if (psa9 !== null && psa9 - GRADING_COST_USD - raw >= WORTH_GRADING_MIN_GAIN_USD) return 'Yes';
  if (psa10 !== null && psa10 - GRADING_COST_USD - raw >= WORTH_GRADING_MIN_GAIN_USD) return 'PSA 10 only';
  return 'No';
}

function updateWorthGrading_(ss, category, itemId, rawUnit) {
  const sheet = ss.getSheetByName(category.tab);
  if (!sheet) return;
  const t = readTable_(sheet);
  if (!('Worth Grading?' in t.h)) return;
  const r = t.rows.find(x => String(x['Item ID']).trim() === itemId);
  if (!r) return;
  const p9 = toNumber_(r['PSA 9 ($)']), p10 = toNumber_(r['PSA 10 ($)']);
  const comps = String(r['Graded Comps'] || '').trim();
  const verdict = (!comps && p9 === null && p10 === null) ? '' : worthVerdict_(p9, p10, rawUnit);
  sheet.getRange(r._rowNum, t.h['Worth Grading?'] + 1).setValue(verdict);
}

// Recalculates every card's Worth Grading? (no AI calls). Run after changing GRADING_COST_USD or WORTH_GRADING_MIN_GAIN_USD.
function recomputeWorthGrading() {
  const ss = getSpreadsheet_();
  const categories = loadCategories_(ss);
  const items = readTable_(ss.getSheetByName(ITEMS_TAB));
  const unit = {};
  items.rows.forEach(r => {
    const m = String(r['Manual Value ($)'] || '').trim() !== '' ? toNumber_(r['Manual Value ($)']) : toNumber_(r['AI Est. Value ($)']);
    unit[String(r['Item ID']).trim()] = m;
  });
  let n = 0;
  categories.filter(hasGradedFields_).forEach(cat => {
    const sheet = ss.getSheetByName(cat.tab);
    const t = readTable_(sheet);
    if (!('Worth Grading?' in t.h) || !t.rows.length) return;
    const out = t.rows.map(r => {
      const p9 = toNumber_(r['PSA 9 ($)']), p10 = toNumber_(r['PSA 10 ($)']);
      const comps = String(r['Graded Comps'] || '').trim();
      if (!comps && p9 === null && p10 === null) return [''];
      n++;
      return [worthVerdict_(p9, p10, unit[String(r['Item ID']).trim()])];
    });
    sheet.getRange(2, t.h['Worth Grading?'] + 1, out.length, 1).setValues(out);
  });
  Logger.log(`Worth Grading? updated for ${n} card(s) (grading cost $${GRADING_COST_USD}, minimum gain $${WORTH_GRADING_MIN_GAIN_USD}).`);
}

// Writes values to a category tab row, overwriting (for AI- and script-owned columns)
function setDetails_(ss, category, itemId, values) {
  const sheet = ss.getSheetByName(category.tab);
  if (!sheet) return;
  let t = readTable_(sheet);
  let r = t.rows.find(x => String(x['Item ID']).trim() === itemId);
  if (!r) {
    const blank = t.headers.map(() => '');
    blank[t.h['Item ID']] = itemId;
    sheet.appendRow(blank);
    r = { _rowNum: sheet.getLastRow() };
  }
  Object.keys(values).forEach(k => { if (k in t.h) sheet.getRange(r._rowNum, t.h[k] + 1).setValue(values[k]); });
}

// ===== One-time backfill: thumbnails for every item, then graded values for every card =====
// Run startBackfill() once after upgrading. It works in the background and switches itself off when done.
function startBackfill() {
  ScriptApp.getProjectTriggers().filter(t => t.getHandlerFunction() === 'backfillWorker').forEach(t => ScriptApp.deleteTrigger(t));
  PropertiesService.getScriptProperties().setProperty('BACKFILL_IDLE_RUNS', '0');
  ScriptApp.newTrigger('backfillWorker').timeBased().everyMinutes(BULK_TRIGGER_MINUTES).create();
  Logger.log(`Backfill started: photo thumbnails first, then PSA 8/9/10 values for every card. Runs every ${BULK_TRIGGER_MINUTES} minutes until done. Starting now.`);
  backfillWorker();
}

function stopBackfill() {
  ScriptApp.getProjectTriggers().filter(t => t.getHandlerFunction() === 'backfillWorker').forEach(t => ScriptApp.deleteTrigger(t));
  Logger.log('Backfill stopped. Run startBackfill to continue; finished items are not redone.');
}

function backfillWorker() {
  const deadline = Date.now() + RUN_TIME_LIMIT_MS;
  const props = PropertiesService.getScriptProperties();
  const t = refreshThumbnails_(deadline);
  let g = { done: 0, remaining: -1 };
  if (t.remaining === 0 && Date.now() < deadline) {
    g = runRecheck_(null, BULK_MAX_ITEMS_PER_RUN, RECHECK_PRICECHARTING_TOO, deadline, { graded: true });
    if (g.locked) return;
  }
  Logger.log(`This run: ${t.done} thumbnail(s), ${g.done} card(s) priced at PSA grades.` +
    ` Thumbnails left: ${t.remaining}.` + (g.remaining >= 0 ? ` Cards left: ${g.remaining}.` : '') +
    (t.missing ? ` (${t.missing} photo(s) not found in Drive, skipped.)` : ''));
  let idle = Number(props.getProperty('BACKFILL_IDLE_RUNS') || 0);
  idle = (t.done + g.done) > 0 ? 0 : idle + 1;
  props.setProperty('BACKFILL_IDLE_RUNS', String(idle));
  if (t.remaining === 0 && g.remaining === 0) { stopBackfill(); recomputeWorthGrading(); Logger.log('Backfill complete.'); }
  else if (idle >= 3) { stopBackfill(); Logger.log('Stopped after 3 runs with no progress (Gemini busy or daily limit). Run startBackfill later to continue.'); }
}

// ===== Optional: migrate a v1 card "Collection" tab =====
// Copies each card into Items + Cards. Your old Collection tab is left untouched. Safe to re-run: skips IDs already in Items.
function migrateCardsFromCollection() {
  const ss = getSpreadsheet_();
  const old = ss.getSheetByName('Collection');
  if (!old) throw new Error('No "Collection" tab found in this spreadsheet.');
  buildCatalogue_(ss);
  const src = readTable_(old);
  const itemsSheet = ss.getSheetByName(ITEMS_TAB);
  const items = readTable_(itemsSheet);
  const cardsSheet = ss.getSheetByName('Cards');
  const cards = readTable_(cardsSheet);
  const have = {};
  items.rows.forEach(r => have[String(r['Item ID']).trim()] = true);

  const itemRows = [], cardRows = [];
  src.rows.forEach((r, i) => {
    const id = String(r['Card ID'] || '').trim() || ('CARD-M' + (i + 1));
    if (have[id] || !String(r['Card Name'] || '').trim()) return;
    // Keep v1's value logic so totals match: graded price for graded cards, otherwise ungraded
    const graded = String(r['Grading Company'] || '').trim();
    const isGraded = graded && graded !== 'Ungraded';
    const unit = num_(isGraded ? r['Graded ($)'] : r['Ungraded ($)']);
    const q = [r['Set Name'], r['Card Name'], r['Card #'] ? '#' + r['Card #'] : '', r['Variant'] && r['Variant'] !== 'Base' ? r['Variant'] : '']
      .map(x => String(x || '').trim()).filter(String).join(' ');
    const entry = String(r['Entry Method'] || '');
    const item = {
      'Item ID': id, 'Category': 'Trading Card', 'Name': r['Card Name'], 'Maker / Brand': r['Set Name'],
      'Year / Era': r['Release Date'], 'Photo 1': r['Photo (Front)'], 'Photo 2': r['Photo (Back)'],
      'Qty': r['Qty'] || 1, 'Cost Basis ($)': r['Cost Basis ($)'], 'AI Est. Value ($)': unit,
      'Value Source': entry === 'PriceCharting Import' ? 'PriceCharting' : 'AI estimate',
      'Status': STATUS.IDENTIFIED, 'Storage Location': r['Storage Location'], 'Entry Method': 'Migrated',
      'eBay Sold Search': q ? ebaySoldUrl_(q) : '',
      'Date Added': new Date(), 'Last Price Check': r['Last Price Check'], 'Notes': r['Notes']
    };
    itemRows.push(items.headers.map(x => item[x] === undefined ? '' : item[x]));
    const card = {
      'Item ID': id, 'Genre': r['Genre'], 'Set Name': r['Set Name'], 'Release Date': r['Release Date'],
      'Card #': r['Card #'], 'Variant': r['Variant'], 'Card Description': r['Card Description (Subject)'],
      'Language': r['Language'], 'Condition': r['Condition'], 'Grading Company': r['Grading Company'],
      'Grade Score': r['Grade Score'], 'Cert #': r['Cert #'], 'Ungraded ($)': r['Ungraded ($)'],
      'Graded ($)': r['Graded ($)'], 'PriceCharting ID': r['PriceCharting ID']
    };
    cardRows.push(cards.headers.map(x => card[x] === undefined ? '' : card[x]));
  });

  if (itemRows.length) itemsSheet.getRange(itemsSheet.getLastRow() + 1, 1, itemRows.length, items.headers.length).setValues(itemRows);
  if (cardRows.length) cardsSheet.getRange(cardsSheet.getLastRow() + 1, 1, cardRows.length, cards.headers.length).setValues(cardRows);
  Logger.log(`Migrated ${itemRows.length} cards into Items and Cards.`);
}

// ===== Helpers =====

function getApiKey_() {
  if (EDITION === 'paid' && !PAID_TIER_ACKNOWLEDGED) {
    throw new Error('This is the PAID-TIER edition, which bills your Google Cloud account. Read docs/TIERS.md, set a budget alert, ' +
      'then set PAID_TIER_ACKNOWLEDGED = true at the top of the script. Nothing has been sent to the API.');
  }
  if (EDITION === 'free' && USE_SEARCH_FOR_PRICES) {
    throw new Error('USE_SEARCH_FOR_PRICES needs the paid tier (free-tier search requests fail). Set it back to false, or switch to the paid-tier edition.');
  }
  const key = PropertiesService.getScriptProperties().getProperty('GEMINI_API_KEY');
  if (!key || key === 'PASTE_YOUR_API_KEY_HERE') throw new Error('Missing GEMINI_API_KEY. Run setApiKey() first.');
  return key;
}

function getSpreadsheet_() {
  const id = PropertiesService.getScriptProperties().getProperty('SPREADSHEET_ID');
  if (!id || id === 'YOUR_SPREADSHEET_ID') throw new Error('No spreadsheet set. Run createCatalogueSpreadsheet() or setSpreadsheetId() first.');
  return SpreadsheetApp.openById(id);
}

function readTable_(sheet) {
  const values = sheet.getDataRange().getValues();
  const headers = (values[0] || []).map(x => String(x).trim());
  const h = headerIndex_(headers);
  const rows = [];
  for (let i = 1; i < values.length; i++) {
    const obj = { _rowNum: i + 1 };
    headers.forEach((x, j) => { if (x) obj[x] = values[i][j]; });
    rows.push(obj);
  }
  return { headers: headers, h: h, rows: rows };
}

function headerIndex_(headers) {
  const h = {};
  headers.forEach((x, i) => { if (x && !(x in h)) h[x] = i; });
  return h;
}

function setCell_(sheet, h, rowNum, header, value) {
  if (!(header in h)) return;
  sheet.getRange(rowNum, h[header] + 1).setValue(value);
}

function loadCategories_(ss) {
  const sheet = ss.getSheetByName(CATEGORIES_TAB);
  if (!sheet) throw new Error('No Categories tab. Run setUpExistingSpreadsheet().');
  return readTable_(sheet).rows
    .filter(r => String(r['Category']).trim() && r['Active'] !== false && String(r['Active']).toUpperCase() !== 'FALSE')
    .map(r => {
      const tab = String(r['Tab Name'] || r['Category']).trim();
      const s = ss.getSheetByName(tab);
      const fields = s ? readTable_(s).headers.filter(x => x && x !== 'Item ID') : [];
      return {
        category: String(r['Category']).trim(), tab: tab, fields: fields,
        hints: String(r['Recognition Hints'] || ''), guide: String(r['Field Guide'] || ''), value: String(r['Value Guidance'] || '')
      };
    });
}

function findCategory_(categories, name) {
  const n = String(name || '').trim().toLowerCase();
  if (!n) return null;
  return categories.find(c => c.category.toLowerCase() === n || c.tab.toLowerCase() === n) || null;
}

function readDetails_(ss, category, itemId) {
  const s = ss.getSheetByName(category.tab);
  if (!s) return {};
  const row = readTable_(s).rows.find(r => String(r['Item ID']).trim() === itemId);
  if (!row) return {};
  const out = {};
  Object.keys(row).forEach(k => { if (k !== '_rowNum' && k !== 'Item ID' && row[k] !== '') out[k] = row[k]; });
  return out;
}

// Finds the image AppSheet saved (e.g. "Items_Images/ITEM-1A2B.Photo 1.083512.jpg"). Uses the newest if names repeat.
function findDriveImage_(photoPath) {
  const fileName = String(photoPath).split('/').pop();
  if (!fileName) return null;
  const files = DriveApp.getFilesByName(fileName);
  let newest = null;
  while (files.hasNext()) {
    const f = files.next();
    if (!newest || f.getLastUpdated() > newest.getLastUpdated()) newest = f;
  }
  return newest;
}

// A link to eBay's completed + sold listings for this search: one tap to check real prices
function ebaySoldUrl_(query) {
  return 'https://www.ebay.com/sch/i.html?_nkw=' + encodeURIComponent(query) + '&LH_Sold=1&LH_Complete=1';
}

function toNumber_(v) {
  if (typeof v === 'number') return isFinite(v) ? v : null;
  const n = parseFloat(String(v || '').replace(/[^0-9.\-]/g, ''));
  return isFinite(n) ? n : null;
}

function num_(v) { const n = toNumber_(v); return n === null ? '' : n; }

function toConfidence_(v) {
  let n = toNumber_(v);
  if (n === null) return 0.5;
  if (n > 1) n = n / 100; // tolerate 0-100 answers
  return Math.max(0, Math.min(1, n));
}
