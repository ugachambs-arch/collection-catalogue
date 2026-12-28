#!/usr/bin/env python3
"""Builds src/paid-tier/Code.gs from src/free-tier/Code.gs.

The free-tier file is the one to edit. The paid edition differs only in its banner
and the edition settings block, so run this after every change:
    python3 tools/make_paid_edition.py
"""
import pathlib, re

ROOT = pathlib.Path(__file__).resolve().parent.parent
free = (ROOT / 'src/free-tier/Code.gs').read_text()

BANNER = """/*! ==========================================================================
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
 *  ========================================================================== */"""

SETTINGS = """// ===== Edition settings =====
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
// ===== End of edition settings ====="""

out, n1 = re.subn(r'/\*! =+.*?=+ \*/', lambda m: BANNER, free, count=1, flags=re.S)
out, n2 = re.subn(r'// ===== Edition settings =====.*?// ===== End of edition settings =====', lambda m: SETTINGS, out, count=1, flags=re.S)
assert n1 == 1 and n2 == 1, 'markers not found in src/free-tier/Code.gs'
dest = ROOT / 'src/paid-tier/Code.gs'
dest.parent.mkdir(parents=True, exist_ok=True)
dest.write_text(out)
print('Wrote', dest.relative_to(ROOT))
