/**
 * One entry per store. The runner walks these in order, one at a time.
 *
 * Every field except `id`, `name` and `url` is optional — defaults live in
 * src/defaults.js. Start with `strategy: 'auto'` (JSON-LD -> microdata ->
 * heuristic DOM) and only add `selectors` for the sites where auto comes up
 * short. Use `npm run scrape -- --only <id>` to iterate on one store.
 *
 * `difficulty` is just a note to you:
 *   easy   - plain server-rendered HTML, usually works out of the box
 *   medium - client-rendered, needs scrolling / a wait selector
 *   hard   - bot mitigation (Akamai, Cloudflare, PerimeterX). Expect to get
 *            challenged or blocked. Left disabled by default.
 *
 * The category URLs below are starting points and go stale — open each one in
 * a browser once and paste in whatever listing you actually care about.
 */

export default [
  {
    id: 'uniqlo',
    name: 'Uniqlo US',
    url: 'https://www.uniqlo.com/us/en/men/tops',
    difficulty: 'medium',
    scroll: true,
  },
  {
    id: 'hm',
    name: 'H&M US',
    url: 'https://www2.hm.com/en_us/men/products/view-all.html',
    difficulty: 'medium',
    scroll: true,
  },
  {
    id: 'gap',
    name: 'Gap',
    url: 'https://www.gap.com/browse/category.do?cid=1127944',
    difficulty: 'medium',
    scroll: true,
  },
  {
    id: 'oldnavy',
    name: 'Old Navy',
    url: 'https://oldnavy.gap.com/browse/category.do?cid=1152356',
    difficulty: 'medium',
    scroll: true,
  },
  {
    id: 'bananarepublic',
    name: 'Banana Republic',
    url: 'https://bananarepublic.gap.com/browse/category.do?cid=1059321',
    difficulty: 'medium',
    scroll: true,
  },
  {
    id: 'jcrew',
    name: 'J.Crew',
    url: 'https://www.jcrew.com/plp/mens/categories/clothing/shirts',
    difficulty: 'medium',
    scroll: true,
  },
  {
    id: 'madewell',
    name: 'Madewell',
    url: 'https://www.madewell.com/womens/clothing',
    difficulty: 'medium',
    scroll: true,
  },
  {
    id: 'everlane',
    name: 'Everlane',
    url: 'https://www.everlane.com/collections/mens-all-tops',
    difficulty: 'easy',
    scroll: true,
  },
  {
    id: 'patagonia',
    name: 'Patagonia',
    url: 'https://www.patagonia.com/shop/mens-tops',
    difficulty: 'easy',
    scroll: true,
  },
  {
    id: 'thenorthface',
    name: 'The North Face',
    url: 'https://www.thenorthface.com/en-us/mens/mens-jackets-and-vests',
    difficulty: 'medium',
    scroll: true,
  },
  {
    id: 'columbia',
    name: 'Columbia',
    url: 'https://www.columbia.com/c/mens-jackets/',
    difficulty: 'easy',
    scroll: true,
  },
  {
    id: 'lululemon',
    name: 'Lululemon',
    url: 'https://shop.lululemon.com/c/men-tops/_/N-1z0xcmzZ8t6',
    difficulty: 'medium',
    scroll: true,
  },
  {
    id: 'americaneagle',
    name: 'American Eagle',
    url: 'https://www.ae.com/us/en/c/men/tops/cat4840006',
    difficulty: 'medium',
    scroll: true,
  },
  {
    id: 'abercrombie',
    name: 'Abercrombie & Fitch',
    url: 'https://www.abercrombie.com/shop/us/mens-tops',
    difficulty: 'medium',
    scroll: true,
  },
  {
    id: 'urbanoutfitters',
    name: 'Urban Outfitters',
    url: 'https://www.urbanoutfitters.com/mens-tops',
    difficulty: 'medium',
    scroll: true,
  },
  {
    id: 'll-bean',
    name: 'L.L.Bean',
    url: 'https://www.llbean.com/llb/shop/1101?page=mens-shirts',
    difficulty: 'easy',
    scroll: true,
  },
  {
    id: 'carhartt',
    name: 'Carhartt',
    url: 'https://www.carhartt.com/category/men/shirts',
    difficulty: 'easy',
    scroll: true,
  },
  {
    id: 'zara',
    name: 'Zara US',
    url: 'https://www.zara.com/us/en/man-shirts-l737.html',
    difficulty: 'hard',
    enabled: false,
    notes: 'Aggressive bot mitigation + heavy lazy loading. Expect challenges.',
  },
  {
    id: 'nike',
    name: 'Nike',
    url: 'https://www.nike.com/w/mens-tops-t-shirts-9om13znik1',
    difficulty: 'hard',
    enabled: false,
    notes: 'Akamai. Usually blocks headless. Nike has a public product API worth using instead.',
  },
  {
    id: 'asos',
    name: 'ASOS',
    url: 'https://www.asos.com/us/men/new-in/cat/?cid=27110',
    difficulty: 'hard',
    enabled: false,
    notes: 'Cloudflare + geo redirects.',
  },

  /* ------------------------------------------------------------------ *
   * Template — copy this for your own stores.
   * ------------------------------------------------------------------ *
  {
    id: 'my-store',
    name: 'My Store',
    url: 'https://example.com/collections/shirts',

    enabled: true,
    strategy: 'auto',              // 'auto' | 'jsonld' | 'dom'

    waitFor: '.product-grid',      // CSS selector to wait for, or ms number
    scroll: true,                  // auto-scroll to trigger lazy loading
    maxScrolls: 15,

    pagination: {
      nextSelector: 'a[rel="next"]',
      maxPages: 3,
    },

    // Only needed when `auto` misses. Card selectors are scoped to `card`.
    selectors: {
      card: '.product-card',
      name: '.product-card__title',
      price: '.price--current',
      originalPrice: '.price--compare',
      link: 'a',
      image: 'img',
      availability: '.stock-status',
      soldOutText: 'sold out',     // if this text is in the card, mark OOS
    },

    // Open each product page for per-size stock. Slow — leave off for a
    // price sweep, turn on when you actually need size-level inventory.
    followProducts: false,
    maxProducts: 20,
    sizeSelectors: {
      option: '[data-size], .size-option, .swatch--size',
      unavailableClass: 'sold-out|unavailable|disabled|oos',
    },
  },
  */
];
