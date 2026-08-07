# Clothing stock + price scraper

A Playwright runner that walks a list of clothing retailers **one at a time**,
pulls product name / price / stock off each listing page, and writes CSV + JSON.

## Setup

```bash
npm install
npx playwright install chromium
```

## Run it

```bash
npm run list                          # show configured stores
npm run scrape                        # every enabled store, sequentially
npm run scrape -- --only jcrew        # one store (use this while tuning)
npm run scrape -- --headed --debug    # watch it, screenshot each store
npm run scrape -- --follow --limit 10 # per-size stock, 10 products per store
```

Output lands in `output/`:

| file | what's in it |
| --- | --- |
| `inventory-<ts>.csv` | one row per product — flat, drop it into a spreadsheet |
| `inventory-<ts>.json` | same data, nested (keeps variants) |
| `report-<ts>.json` | per-store status, counts, timings, errors |
| `debug/<store>.png` | screenshot, written whenever a store fails |

### Flags

| flag | effect |
| --- | --- |
| `--only <ids>` / `--skip <ids>` | comma-separated store ids |
| `--limit <n>` | cap products per store |
| `--pages <n>` | override pagination depth |
| `--follow` | open each product page for size-level stock (slow) |
| `--delay <ms>` / `--jitter <ms>` | pacing between requests (default 3000 / 0–2000) |
| `--timeout <ms>` | per-navigation timeout |
| `--headed` | visible browser |
| `--images` | load images (blocked by default — roughly 2–3× faster without) |
| `--no-robots` | skip the robots.txt check |
| `--proxy <url>` | route through a proxy |
| `--config <file>` | alternate site list |
| `--out <dir>` | output directory |

## Adding stores

Everything lives in `sites.config.js`. Minimum viable entry:

```js
{ id: 'my-store', name: 'My Store', url: 'https://example.com/collections/shirts' }
```

There's a fully commented template at the bottom of that file with every
option — wait selectors, pagination, per-site CSS selectors, size selectors.

## How extraction works

Per page, in order, stopping at whatever yields a decent number of products:

1. **JSON-LD** (`<script type="application/ld+json">`) — walks `@graph` and
   `ItemList`, reads `offers` for price, currency, availability, and often a
   per-size stock breakdown straight off the listing page. Most retailers ship
   this for SEO, so it's the best source when it's there.
2. **Microdata** — `itemtype="schema.org/Product"`.
3. **Configured CSS selectors** — whatever you put in `selectors`.
4. **Heuristic DOM** — tries a list of common product-card patterns, keeps the
   one that matches ≥3 elements containing prices, then digs out name / price /
   strikethrough price / link / image / sold-out text.

Availability normalizes to `IN_STOCK`, `OUT_OF_STOCK`, `LIMITED`, `BACKORDER`,
`PREORDER`, `DISCONTINUED`, or empty. Prices parse `$29.99`, `1.234,56 €`,
`$189.00 - $215.00` (range high goes in its own field), and pick up currency
from symbol or ISO code.

## When a store returns nothing

`no-products` in the report almost always means one of:

- **Lazy loading** — the grid renders after your snapshot. Set
  `waitFor: '.some-grid-selector'` and bump `maxScrolls`.
- **Bot mitigation** — check `output/debug/<store>.png`. If you see a captcha
  or "Access Denied", that's the answer. `--headed` sometimes gets through;
  often nothing will.
- **Unusual markup** — the heuristic missed. Open devtools, find the card
  container, and fill in `selectors`.

Iterate with `--only <id> --headed --debug`, not full runs.

## Notes on behaviour

- Stores run strictly sequentially, with `--delay` + random jitter between
  requests, so you're making roughly one request every few seconds.
- `robots.txt` is checked per store before scraping, including `Crawl-delay`,
  which is honoured when it's longer than `--delay`. Stores whose path is
  disallowed are skipped and marked `skipped-robots` in the report.
- The three `hard` sites in the config (Zara, Nike, ASOS) ship disabled — they
  run serious bot mitigation and mostly won't work headless. Nike in particular
  has a public product API that's a far better source than scraping.
- Scraping is fine for personal price tracking, but retailer terms of service
  vary and some prohibit it. Worth a look before you point this at anything
  that matters.
