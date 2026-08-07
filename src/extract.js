/**
 * Everything in this file is serialized and executed inside the page, so each
 * exported function has to be fully self-contained — no imports, no closures
 * over module scope.
 */

/**
 * Pulls products off a listing page.
 * Strategy order: JSON-LD -> microdata -> configured selectors -> heuristic DOM.
 */
export function extractProducts(cfg) {
  const sel = cfg.selectors || {};
  const strategy = cfg.strategy || 'auto';

  const clean = (s) => (s == null ? '' : String(s).replace(/\s+/g, ' ').trim());

  const CURRENCY_SYMBOLS = { $: 'USD', '£': 'GBP', '€': 'EUR', '¥': 'JPY', '₹': 'INR', '₩': 'KRW' };

  function parsePrice(raw) {
    if (raw == null) return null;
    if (typeof raw === 'number' && Number.isFinite(raw)) return { amount: raw, currency: null, raw: String(raw) };

    const text = clean(raw);
    if (!text) return null;

    let currency = null;
    for (const sym of Object.keys(CURRENCY_SYMBOLS)) {
      if (text.includes(sym)) { currency = CURRENCY_SYMBOLS[sym]; break; }
    }
    const code = text.match(/\b(USD|GBP|EUR|CAD|AUD|JPY|CHF|SEK|DKK|NOK|PLN|MXN)\b/);
    if (code) currency = code[1];

    // Grab every number in the string; the first is the effective price and a
    // second (when present) is usually a range end or the struck-through price.
    const nums = text.match(/\d{1,3}(?:[.,]\d{3})*(?:[.,]\d{1,2})?|\d+(?:[.,]\d{1,2})?/g);
    if (!nums || !nums.length) return null;

    const toNumber = (n) => {
      let v = n;
      const lastComma = v.lastIndexOf(',');
      const lastDot = v.lastIndexOf('.');
      if (lastComma > lastDot) {
        // European format: 1.234,56
        v = v.replace(/\./g, '').replace(',', '.');
      } else {
        v = v.replace(/,/g, '');
      }
      const f = parseFloat(v);
      return Number.isFinite(f) ? f : null;
    };

    const amount = toNumber(nums[0]);
    if (amount == null) return null;

    const out = { amount, currency, raw: text };
    if (nums.length > 1) {
      const second = toNumber(nums[1]);
      if (second != null && second !== amount) out.priceRangeHigh = second;
    }
    return out;
  }

  function normAvailability(value) {
    const v = clean(value).toLowerCase();
    if (!v) return null;
    if (v.includes('outofstock') || v.includes('out of stock') || v.includes('sold out') || v.includes('soldout')) return 'OUT_OF_STOCK';
    if (v.includes('limitedavailability') || v.includes('low stock') || v.includes('only a few') || v.includes('almost gone')) return 'LIMITED';
    if (v.includes('backorder') || v.includes('back order')) return 'BACKORDER';
    if (v.includes('preorder') || v.includes('pre-order')) return 'PREORDER';
    if (v.includes('discontinued')) return 'DISCONTINUED';
    if (v.includes('instock') || v.includes('in stock') || v.includes('available')) return 'IN_STOCK';
    return null;
  }

  const absolute = (href) => {
    if (!href) return null;
    try { return new URL(href, location.href).href; } catch { return null; }
  };

  /* ----------------------------- JSON-LD ----------------------------- */

  function collectJsonLdNodes() {
    const nodes = [];
    const seen = new Set();

    const walk = (node, depth) => {
      if (!node || typeof node !== 'object' || depth > 8) return;
      if (Array.isArray(node)) { node.forEach((n) => walk(n, depth + 1)); return; }
      if (seen.has(node)) return;
      seen.add(node);

      const type = node['@type'];
      const types = Array.isArray(type) ? type : [type];
      if (types.some((t) => t === 'Product' || t === 'ProductGroup' || t === 'IndividualProduct')) {
        nodes.push(node);
      }
      for (const key of ['@graph', 'itemListElement', 'item', 'mainEntity', 'hasVariant', 'isVariantOf']) {
        if (node[key]) walk(node[key], depth + 1);
      }
    };

    for (const script of document.querySelectorAll('script[type="application/ld+json"]')) {
      let parsed;
      try { parsed = JSON.parse(script.textContent); } catch { continue; }
      walk(parsed, 0);
    }
    return nodes;
  }

  function offersOf(node) {
    let offers = node.offers;
    if (!offers) return { price: null, availability: null, currency: null, variants: [] };
    if (!Array.isArray(offers)) offers = [offers];

    const variants = [];
    let price = null;
    let currency = null;
    let availability = null;

    for (const offer of offers) {
      if (!offer || typeof offer !== 'object') continue;
      const type = offer['@type'];
      const p = offer.price ?? offer.lowPrice ?? offer.highPrice ?? offer.priceSpecification?.price;
      const parsed = parsePrice(p);
      const avail = normAvailability(offer.availability);
      const cur = offer.priceCurrency || offer.priceSpecification?.priceCurrency || null;

      if (price == null && parsed) price = parsed.amount;
      if (!currency && cur) currency = cur;
      if (!availability && avail) availability = avail;

      const label = clean(offer.name || offer.sku || offer.itemOffered?.name);
      if (type !== 'AggregateOffer' && (label || avail)) {
        variants.push({ label: label || null, sku: offer.sku || null, price: parsed ? parsed.amount : null, availability: avail });
      }
    }

    // Any variant in stock means the style is buyable.
    if (!availability && variants.length) {
      availability = variants.some((v) => v.availability === 'IN_STOCK') ? 'IN_STOCK' : (variants[0].availability || null);
    }
    return { price, availability, currency, variants };
  }

  function fromJsonLd() {
    return collectJsonLdNodes().map((node) => {
      const { price, availability, currency, variants } = offersOf(node);
      const image = Array.isArray(node.image) ? node.image[0] : (node.image?.url || node.image);
      return {
        name: clean(node.name),
        brand: clean(node.brand?.name || node.brand) || null,
        sku: clean(node.sku || node.mpn || node.productID) || null,
        price,
        currency,
        availability,
        url: absolute(node.url || node['@id']) || location.href,
        image: typeof image === 'string' ? absolute(image) : null,
        variants,
        source: 'jsonld',
      };
    }).filter((p) => p.name);
  }

  /* ---------------------------- Microdata ---------------------------- */

  function fromMicrodata() {
    const scopes = document.querySelectorAll('[itemtype*="schema.org/Product"]');
    const out = [];
    for (const scope of scopes) {
      const prop = (name) => scope.querySelector(`[itemprop="${name}"]`);
      const val = (el) => {
        if (!el) return null;
        return el.getAttribute('content') || el.getAttribute('href') || el.getAttribute('src') || clean(el.textContent);
      };
      const name = clean(val(prop('name')));
      if (!name) continue;
      const priceEl = prop('price') || prop('lowPrice');
      const parsed = parsePrice(val(priceEl));
      out.push({
        name,
        brand: clean(val(prop('brand'))) || null,
        sku: clean(val(prop('sku'))) || null,
        price: parsed ? parsed.amount : null,
        currency: clean(val(prop('priceCurrency'))) || (parsed ? parsed.currency : null),
        availability: normAvailability(val(prop('availability'))),
        url: absolute(val(prop('url')) || scope.querySelector('a')?.getAttribute('href')) || location.href,
        image: absolute(val(prop('image'))),
        variants: [],
        source: 'microdata',
      });
    }
    return out;
  }

  /* ------------------------------- DOM ------------------------------- */

  const CARD_CANDIDATES = [
    '[data-testid*="product" i]',
    '[data-product-id]',
    '[data-pid]',
    '.product-card',
    '.product-tile',
    '.product-item',
    '.product-grid-item',
    '.grid-product',
    'li.product',
    'article[class*="product" i]',
    '[class*="ProductCard" i]',
    '[class*="product-tile" i]',
    '[class*="product-card" i]',
    '[class*="productGrid" i] > *',
  ];

  const PRICE_RE = /[$£€¥₹]\s?\d|(\d+[.,]\d{2})\s?(USD|EUR|GBP|CAD|AUD)/i;

  function pickCards() {
    if (sel.card) return Array.from(document.querySelectorAll(sel.card));
    let best = [];
    for (const candidate of CARD_CANDIDATES) {
      let found;
      try { found = Array.from(document.querySelectorAll(candidate)); } catch { continue; }
      // A real product grid has several siblings and visible prices.
      const withPrice = found.filter((el) => PRICE_RE.test(el.textContent || ''));
      if (withPrice.length >= 3 && withPrice.length > best.length) best = withPrice;
    }
    return best;
  }

  function textIn(card, selector, fallbackSelectors) {
    if (selector) return clean(card.querySelector(selector)?.textContent);
    for (const fb of fallbackSelectors) {
      const el = card.querySelector(fb);
      const t = clean(el?.textContent);
      if (t) return t;
    }
    return '';
  }

  function fromDom() {
    const cards = pickCards();
    const out = [];

    for (const card of cards) {
      const name =
        textIn(card, sel.name, [
          '[class*="name" i]', '[class*="title" i]', '[data-testid*="name" i]',
          'h2', 'h3', 'h4', 'a[aria-label]',
        ]) || clean(card.querySelector('img')?.getAttribute('alt'));

      let priceText = textIn(card, sel.price, [
        '[class*="sale" i][class*="price" i]', '[data-testid*="price" i]',
        '[class*="price" i]', '[class*="Price" i]',
      ]);

      if (!priceText) {
        const m = (card.textContent || '').match(/[$£€¥₹]\s?\d[\d.,]*/);
        if (m) priceText = m[0];
      }

      const parsed = parsePrice(priceText);
      const originalText = sel.originalPrice
        ? textIn(card, sel.originalPrice, [])
        : textIn(card, null, ['[class*="strike" i]', '[class*="was" i]', '[class*="compare" i]', 'del', 's']);
      const original = parsePrice(originalText);

      const href = (sel.link ? card.querySelector(sel.link) : card.querySelector('a[href]'))?.getAttribute('href')
        || (card.matches('a[href]') ? card.getAttribute('href') : null);

      const img = sel.image ? card.querySelector(sel.image) : card.querySelector('img');
      const imgSrc = img?.getAttribute('src') || img?.getAttribute('data-src')
        || img?.getAttribute('srcset')?.split(',')[0]?.trim().split(' ')[0] || null;

      const cardText = (card.textContent || '').toLowerCase();
      let availability = normAvailability(textIn(card, sel.availability, ['[class*="stock" i]', '[class*="availab" i]']));
      if (!availability) {
        const needle = (sel.soldOutText || 'sold out').toLowerCase();
        if (cardText.includes(needle) || cardText.includes('out of stock')) availability = 'OUT_OF_STOCK';
      }

      if (!name && !parsed) continue;

      out.push({
        name: name || null,
        brand: null,
        sku: card.getAttribute('data-product-id') || card.getAttribute('data-pid') || null,
        price: parsed ? parsed.amount : null,
        currency: parsed ? parsed.currency : null,
        originalPrice: original && original.amount !== (parsed && parsed.amount) ? original.amount : null,
        priceRangeHigh: parsed?.priceRangeHigh ?? null,
        availability,
        url: absolute(href) || location.href,
        image: absolute(imgSrc),
        variants: [],
        source: 'dom',
      });
    }
    return out;
  }

  /* ----------------------------- assemble ---------------------------- */

  let products = [];
  if (strategy === 'jsonld') {
    products = fromJsonLd();
  } else if (strategy === 'dom') {
    products = fromDom();
  } else {
    products = fromJsonLd();
    if (products.length < 3) {
      const micro = fromMicrodata();
      if (micro.length > products.length) products = micro;
    }
    if (products.length < 3) {
      const dom = fromDom();
      if (dom.length > products.length) products = dom;
    }
  }

  // Merge duplicates keyed on url, then name.
  const byKey = new Map();
  for (const p of products) {
    const key = (p.url && p.url !== location.href ? p.url : '') || p.name || Math.random().toString(36);
    const existing = byKey.get(key);
    if (!existing) { byKey.set(key, p); continue; }
    for (const field of Object.keys(p)) {
      if (existing[field] == null || existing[field] === '') existing[field] = p[field];
    }
    if (p.variants?.length && !existing.variants?.length) existing.variants = p.variants;
  }

  return Array.from(byKey.values());
}

/**
 * Per-size stock on a product detail page. Reads JSON-LD offers first, then
 * falls back to reading the size buttons/selects in the DOM.
 */
export function extractSizes(cfg) {
  const sel = (cfg && cfg.sizeSelectors) || {};
  const clean = (s) => (s == null ? '' : String(s).replace(/\s+/g, ' ').trim());
  const unavailableRe = new RegExp(sel.unavailableClass || 'sold-?out|unavailable|disabled|out-?of-?stock|oos|notify', 'i');

  const optionSelector = sel.option || [
    '[data-size]', '[data-attr-value]', '[class*="size" i] button', 'button[class*="size" i]',
    '[class*="swatch" i][class*="size" i]', 'fieldset[class*="size" i] label',
    'select[name*="size" i] option', '[role="radio"][aria-label]',
  ].join(', ');

  const sizes = [];
  const seen = new Set();

  let nodes = [];
  try { nodes = Array.from(document.querySelectorAll(optionSelector)); } catch { nodes = []; }

  for (const node of nodes) {
    const label = clean(
      node.getAttribute('data-size') || node.getAttribute('aria-label') ||
      node.getAttribute('title') || node.value || node.textContent
    );
    if (!label || label.length > 24 || seen.has(label.toLowerCase())) continue;
    seen.add(label.toLowerCase());

    const flags = [
      node.className || '',
      node.getAttribute('aria-disabled') === 'true' ? 'disabled' : '',
      node.disabled ? 'disabled' : '',
      node.getAttribute('data-available') === 'false' ? 'unavailable' : '',
      node.getAttribute('aria-label') || '',
      node.parentElement?.className || '',
    ].join(' ');

    sizes.push({ size: label, inStock: !unavailableRe.test(flags) });
  }

  return sizes;
}
