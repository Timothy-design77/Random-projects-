#!/usr/bin/env node
import { chromium } from 'playwright';
import { mkdir } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

import { withDefaults, USER_AGENT } from './defaults.js';
import { extractProducts, extractSizes } from './extract.js';
import { checkRobots } from './robots.js';
import { flatten, writeResults } from './output.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

/* ------------------------------- CLI ------------------------------- */

function parseArgs(argv) {
  const args = {
    only: null, skip: [], headed: false, limit: null, delay: 3000, jitter: 2000,
    pages: null, follow: false, robots: true, images: false, timeout: null,
    out: path.join(ROOT, 'output'), list: false, proxy: null, debug: false,
    config: path.join(ROOT, 'sites.config.js'),
  };

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    const next = () => argv[++i];
    switch (arg) {
      case '--only': args.only = next().split(',').map((s) => s.trim()); break;
      case '--skip': args.skip = next().split(',').map((s) => s.trim()); break;
      case '--headed': args.headed = true; break;
      case '--limit': args.limit = parseInt(next(), 10); break;
      case '--delay': args.delay = parseInt(next(), 10); break;
      case '--jitter': args.jitter = parseInt(next(), 10); break;
      case '--pages': args.pages = parseInt(next(), 10); break;
      case '--follow': args.follow = true; break;
      case '--no-robots': args.robots = false; break;
      case '--images': args.images = true; break;
      case '--timeout': args.timeout = parseInt(next(), 10); break;
      case '--out': args.out = path.resolve(next()); break;
      case '--proxy': args.proxy = next(); break;
      case '--debug': args.debug = true; break;
      case '--config': args.config = path.resolve(next()); break;
      case '--list': args.list = true; break;
      case '--help': case '-h': usage(); process.exit(0);
      default:
        if (arg.startsWith('-')) { console.error(`Unknown flag: ${arg}`); usage(); process.exit(1); }
    }
  }
  return args;
}

function usage() {
  console.log(`
Clothing stock + price scraper

  npm run scrape                       scrape every enabled store, one at a time
  npm run scrape -- --only jcrew       just one store (use this while tuning selectors)
  npm run scrape -- --headed --debug   watch it work, dump a screenshot per store
  npm run scrape -- --follow           open each product page for per-size stock
  npm run list                         show the configured stores

Flags
  --only <ids>      comma-separated store ids
  --skip <ids>      comma-separated store ids to skip
  --limit <n>       max products per store
  --pages <n>       override pagination depth
  --follow          visit product pages for size-level inventory (slow)
  --delay <ms>      base pause between requests (default 3000)
  --jitter <ms>     random extra pause, 0..n (default 2000)
  --timeout <ms>    per-navigation timeout
  --headed          run with a visible browser
  --images          load images (blocked by default for speed)
  --no-robots       skip the robots.txt check
  --proxy <url>     route through a proxy
  --config <file>   alternate site list (default ./sites.config.js)
  --out <dir>       output directory (default ./output)
`);
}

/* ----------------------------- helpers ----------------------------- */

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function politePause(args, crawlDelay) {
  const base = crawlDelay != null ? Math.max(args.delay, crawlDelay * 1000) : args.delay;
  return sleep(base + Math.floor(Math.random() * Math.max(0, args.jitter)));
}

async function autoScroll(page, maxScrolls, delay) {
  let previousHeight = 0;
  for (let i = 0; i < maxScrolls; i++) {
    const height = await page.evaluate(() => {
      window.scrollBy(0, window.innerHeight * 0.9);
      return document.body.scrollHeight;
    });
    await page.waitForTimeout(delay);
    if (height === previousHeight) break;
    previousHeight = height;
  }
  await page.evaluate(() => window.scrollTo(0, 0));
}

async function settle(page, site) {
  if (typeof site.waitFor === 'number') {
    await page.waitForTimeout(site.waitFor);
  } else if (typeof site.waitFor === 'string') {
    await page.waitForSelector(site.waitFor, { timeout: 15000 }).catch(() => {});
  }
  await page.waitForLoadState('domcontentloaded').catch(() => {});
  if (site.waitAfterLoad) await page.waitForTimeout(site.waitAfterLoad);
  if (site.scroll) await autoScroll(page, site.maxScrolls, site.scrollDelay);
}

/** Best-effort dismissal of cookie banners — they often overlay the grid. */
async function dismissBanners(page) {
  const labels = [
    'Accept All', 'Accept all', 'Accept All Cookies', 'Accept Cookies',
    'I Accept', 'Agree', 'Got it', 'Continue', 'Allow all',
  ];
  for (const label of labels) {
    const button = page.getByRole('button', { name: label, exact: false }).first();
    try {
      if (await button.isVisible({ timeout: 500 })) {
        await button.click({ timeout: 2000 });
        await page.waitForTimeout(500);
        return;
      }
    } catch { /* nothing to dismiss */ }
  }
}

/* ---------------------------- scraping ----------------------------- */

async function scrapeListing(page, site, args) {
  const collected = [];
  const seen = new Set();
  const maxPages = args.pages ?? site.pagination?.maxPages ?? 1;

  for (let pageNum = 1; pageNum <= maxPages; pageNum++) {
    await settle(page, site);

    const found = await page.evaluate(extractProducts, {
      strategy: site.strategy,
      selectors: site.selectors,
    });

    for (const product of found) {
      const key = product.url || product.name;
      if (!key || seen.has(key)) continue;
      seen.add(key);
      collected.push(product);
    }

    console.log(`      page ${pageNum}: +${found.length} (${collected.length} unique)`);

    if (pageNum >= maxPages) break;
    const nextSelector = site.pagination?.nextSelector;
    if (!nextSelector) break;

    const next = page.locator(nextSelector).first();
    if (!(await next.count()) || !(await next.isVisible().catch(() => false))) break;

    await politePause(args, null);
    await Promise.all([
      page.waitForLoadState('domcontentloaded').catch(() => {}),
      next.click({ timeout: 10000 }).catch(() => {}),
    ]);
  }

  return args.limit ? collected.slice(0, args.limit) : collected;
}

async function scrapeSizes(page, site, products, args) {
  const budget = Math.min(products.length, site.maxProducts ?? 20);
  for (let i = 0; i < budget; i++) {
    const product = products[i];
    if (!product.url) continue;

    try {
      await politePause(args, null);
      await page.goto(product.url, { waitUntil: 'domcontentloaded', timeout: site.timeout });
      await page.waitForTimeout(site.waitAfterLoad);

      product.sizes = await page.evaluate(extractSizes, { sizeSelectors: site.sizeSelectors });

      // A product page usually carries richer JSON-LD than the grid card did.
      const detail = await page.evaluate(extractProducts, { strategy: 'jsonld', selectors: {} });
      const match = detail[0];
      if (match) {
        if (product.price == null) product.price = match.price;
        if (!product.currency) product.currency = match.currency;
        if (!product.availability) product.availability = match.availability;
        if (!product.sku) product.sku = match.sku;
        if (!product.brand) product.brand = match.brand;
        if (!product.sizes?.length && match.variants?.length) {
          product.sizes = match.variants
            .filter((v) => v.label)
            .map((v) => ({ size: v.label, inStock: v.availability !== 'OUT_OF_STOCK' }));
        }
      }
      console.log(`      ${i + 1}/${budget} ${product.name ?? product.url} — ${product.sizes?.length ?? 0} sizes`);
    } catch (err) {
      product.sizeError = err.message;
    }
  }
}

async function scrapeSite(browser, site, args) {
  const started = Date.now();
  const result = { id: site.id, name: site.name, url: site.url, products: 0, status: 'ok', error: null };

  if (args.robots) {
    const robots = await checkRobots(site.url, 'clothing-stock-scraper');
    if (!robots.allowed) {
      console.log(`   robots.txt disallows this path (${robots.rule}) — skipping.`);
      return { result: { ...result, status: 'skipped-robots', error: robots.rule }, products: [] };
    }
    result.crawlDelay = robots.crawlDelay ?? null;
    if (robots.crawlDelay) console.log(`   robots.txt Crawl-delay: ${robots.crawlDelay}s`);
  }

  const context = await browser.newContext({
    userAgent: USER_AGENT,
    viewport: { width: 1440, height: 900 },
    locale: 'en-US',
    timezoneId: 'America/New_York',
    javaScriptEnabled: true,
  });
  context.setDefaultTimeout(site.timeout);
  context.setDefaultNavigationTimeout(site.timeout);

  if (!args.images) {
    await context.route('**/*', (route) => {
      const type = route.request().resourceType();
      if (type === 'image' || type === 'media' || type === 'font') return route.abort();
      return route.continue();
    });
  }

  const page = await context.newPage();
  let products = [];

  try {
    const response = await page.goto(site.url, { waitUntil: 'domcontentloaded', timeout: site.timeout });
    const status = response?.status();
    if (status && status >= 400) {
      result.status = `http-${status}`;
      result.error = `Server returned ${status}`;
    }

    await dismissBanners(page);
    products = await scrapeListing(page, site, args);

    if ((args.follow || site.followProducts) && products.length) {
      console.log(`   following ${Math.min(products.length, site.maxProducts)} product pages...`);
      await scrapeSizes(page, site, products, args);
    }

    if (!products.length && result.status === 'ok') {
      result.status = 'no-products';
      result.error = 'Nothing extracted — likely blocked, or the selectors need tuning.';
    }
  } catch (err) {
    result.status = 'error';
    result.error = err.message.split('\n')[0];
  }

  if (args.debug || result.status !== 'ok') {
    const debugDir = path.join(args.out, 'debug');
    await mkdir(debugDir, { recursive: true });
    await page.screenshot({ path: path.join(debugDir, `${site.id}.png`), fullPage: false }).catch(() => {});
  }

  await context.close();

  result.products = products.length;
  result.durationMs = Date.now() - started;
  return { result, products };
}

/* ------------------------------ main ------------------------------- */

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const sites = (await import(pathToFileURL(args.config).href)).default;
  const configured = sites.map(withDefaults);

  if (args.list) {
    console.log('\nid                  enabled  difficulty  url');
    for (const s of configured) {
      console.log(`${s.id.padEnd(19)} ${String(s.enabled).padEnd(8)} ${String(s.difficulty).padEnd(11)} ${s.url}`);
    }
    console.log();
    return;
  }

  const queue = configured.filter((s) => {
    if (args.only) return args.only.includes(s.id);
    if (args.skip.includes(s.id)) return false;
    return s.enabled;
  });

  if (!queue.length) {
    console.error('No stores matched. Try `npm run list`.');
    process.exitCode = 1;
    return;
  }

  if (args.timeout) queue.forEach((s) => { s.timeout = args.timeout; });

  console.log(`\nScraping ${queue.length} store(s), one at a time.\n`);

  const browser = await chromium.launch({
    headless: !args.headed,
    // Escape hatch for environments with a pre-installed Chromium that doesn't
    // match this Playwright build (CI images, sandboxes).
    executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE || undefined,
    proxy: args.proxy ? { server: args.proxy } : undefined,
    args: ['--disable-blink-features=AutomationControlled'],
  });

  const scrapedAt = new Date().toISOString();
  const rows = [];
  const results = [];

  try {
    for (let i = 0; i < queue.length; i++) {
      const site = queue[i];
      console.log(`[${i + 1}/${queue.length}] ${site.name}  ${site.url}`);

      const { result, products } = await scrapeSite(browser, site, args);
      results.push(result);
      for (const product of products) rows.push(flatten(product, site, scrapedAt));

      const suffix = result.status === 'ok' ? '' : `  <- ${result.status}${result.error ? `: ${result.error}` : ''}`;
      console.log(`   ${result.products} products in ${(result.durationMs / 1000).toFixed(1)}s${suffix}\n`);

      if (i < queue.length - 1) await politePause(args, result.crawlDelay);
    }
  } finally {
    await browser.close();
  }

  const stamp = scrapedAt.replace(/[:.]/g, '-');
  const report = {
    scrapedAt,
    stores: results.length,
    products: rows.length,
    options: { follow: args.follow, limit: args.limit, pages: args.pages, robots: args.robots },
    results,
  };
  const files = await writeResults(args.out, stamp, { rows, report });

  const ok = results.filter((r) => r.status === 'ok').length;
  console.log('─'.repeat(60));
  console.log(`${rows.length} products from ${ok}/${results.length} stores`);
  console.log(`  ${path.relative(process.cwd(), files.csvPath)}`);
  console.log(`  ${path.relative(process.cwd(), files.jsonPath)}`);
  console.log(`  ${path.relative(process.cwd(), files.reportPath)}`);

  const failed = results.filter((r) => r.status !== 'ok');
  if (failed.length) {
    console.log(`\nNeeds attention (screenshots in ${path.relative(process.cwd(), path.join(args.out, 'debug'))}/):`);
    for (const f of failed) console.log(`  ${f.id.padEnd(18)} ${f.status}${f.error ? ` — ${f.error}` : ''}`);
  }
  console.log();
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
