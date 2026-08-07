export const DEFAULTS = {
  enabled: true,
  strategy: 'auto',
  waitFor: null,
  waitAfterLoad: 1500,
  scroll: true,
  maxScrolls: 12,
  scrollDelay: 400,
  pagination: null,
  selectors: {},
  followProducts: false,
  maxProducts: 20,
  sizeSelectors: {},
  timeout: 45000,
  notes: null,
  difficulty: 'unknown',
};

export function withDefaults(site) {
  return {
    ...DEFAULTS,
    ...site,
    selectors: { ...DEFAULTS.selectors, ...(site.selectors || {}) },
    sizeSelectors: { ...DEFAULTS.sizeSelectors, ...(site.sizeSelectors || {}) },
  };
}

export const USER_AGENT =
  'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';
