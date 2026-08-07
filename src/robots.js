/**
 * Small robots.txt checker. Not a full spec implementation, but it honours
 * User-agent groups, Allow/Disallow with `*` and `$`, and Crawl-delay.
 */

const cache = new Map();

async function fetchRobots(origin) {
  if (cache.has(origin)) return cache.get(origin);
  let text = '';
  try {
    const res = await fetch(`${origin}/robots.txt`, {
      headers: { 'user-agent': 'clothing-stock-scraper' },
      signal: AbortSignal.timeout(10000),
    });
    // Anything other than a 2xx means "no rules published" for our purposes.
    if (res.ok) text = await res.text();
  } catch {
    text = '';
  }
  const parsed = parse(text);
  cache.set(origin, parsed);
  return parsed;
}

function parse(text) {
  const groups = [];
  let current = null;

  for (const rawLine of text.split(/\r?\n/)) {
    const line = rawLine.replace(/#.*$/, '').trim();
    if (!line) continue;
    const idx = line.indexOf(':');
    if (idx === -1) continue;
    const field = line.slice(0, idx).trim().toLowerCase();
    const value = line.slice(idx + 1).trim();

    if (field === 'user-agent') {
      if (!current || current.rules.length || current.crawlDelay != null) {
        current = { agents: [], rules: [], crawlDelay: null };
        groups.push(current);
      }
      current.agents.push(value.toLowerCase());
    } else if (current && (field === 'allow' || field === 'disallow')) {
      current.rules.push({ allow: field === 'allow', path: value });
    } else if (current && field === 'crawl-delay') {
      const n = parseFloat(value);
      if (Number.isFinite(n)) current.crawlDelay = n;
    }
  }
  return groups;
}

function toRegExp(pattern) {
  let src = '';
  for (const ch of pattern) {
    if (ch === '*') src += '.*';
    else if (ch === '$') src += '$';
    else src += ch.replace(/[.+?^${}()|[\]\\]/g, '\\$&');
  }
  return new RegExp('^' + src);
}

function pickGroup(groups, agent) {
  const lower = agent.toLowerCase();
  let specific = null;
  let wildcard = null;
  for (const g of groups) {
    for (const a of g.agents) {
      if (a === '*') wildcard = wildcard || g;
      else if (lower.includes(a)) specific = specific || g;
    }
  }
  return specific || wildcard;
}

/**
 * @returns {Promise<{allowed: boolean, crawlDelay: number|null, rule: string|null}>}
 */
export async function checkRobots(targetUrl, agent = 'clothing-stock-scraper') {
  let url;
  try { url = new URL(targetUrl); } catch { return { allowed: true, crawlDelay: null, rule: null }; }

  const groups = await fetchRobots(url.origin);
  const group = pickGroup(groups, agent);
  if (!group) return { allowed: true, crawlDelay: null, rule: null };

  const path = url.pathname + url.search;
  let match = null;
  for (const rule of group.rules) {
    if (rule.path === '') continue; // empty Disallow means allow-all
    if (!toRegExp(rule.path).test(path)) continue;
    if (!match || rule.path.length > match.path.length) match = rule;
  }

  return {
    allowed: match ? match.allow : true,
    crawlDelay: group.crawlDelay,
    rule: match ? `${match.allow ? 'Allow' : 'Disallow'}: ${match.path}` : null,
  };
}
