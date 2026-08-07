import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';

const COLUMNS = [
  'store', 'storeId', 'scrapedAt', 'name', 'brand', 'sku',
  'price', 'currency', 'originalPrice', 'onSale', 'discountPct',
  'availability', 'sizesInStock', 'sizesOutOfStock', 'url', 'image', 'source',
];

function csvCell(value) {
  if (value == null) return '';
  const s = String(value);
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

export function toCsv(rows) {
  const lines = [COLUMNS.join(',')];
  for (const row of rows) lines.push(COLUMNS.map((c) => csvCell(row[c])).join(','));
  return lines.join('\n') + '\n';
}

/** Flattens a scraped product into one CSV-friendly row. */
export function flatten(product, site, scrapedAt) {
  // Prefer sizes read off the product page; otherwise JSON-LD offers on the
  // listing page often already break stock out per size.
  const sizes = product.sizes?.length
    ? product.sizes
    : (product.variants || [])
        .filter((v) => v.label)
        .map((v) => ({ size: v.label, inStock: v.availability !== 'OUT_OF_STOCK' }));

  const inStock = sizes.filter((s) => s.inStock).map((s) => s.size);
  const outOfStock = sizes.filter((s) => !s.inStock).map((s) => s.size);

  const price = product.price ?? null;
  const original = product.originalPrice ?? null;
  const onSale = price != null && original != null && original > price;

  return {
    store: site.name,
    storeId: site.id,
    scrapedAt,
    name: product.name ?? null,
    brand: product.brand ?? null,
    sku: product.sku ?? null,
    price,
    currency: product.currency ?? null,
    originalPrice: original,
    onSale: onSale ? 'yes' : 'no',
    discountPct: onSale ? Math.round(((original - price) / original) * 100) : null,
    availability: product.availability ?? null,
    sizesInStock: inStock.join(' | ') || null,
    sizesOutOfStock: outOfStock.join(' | ') || null,
    url: product.url ?? null,
    image: product.image ?? null,
    source: product.source ?? null,
  };
}

export async function writeResults(outDir, stamp, { rows, report }) {
  await mkdir(outDir, { recursive: true });
  const jsonPath = path.join(outDir, `inventory-${stamp}.json`);
  const csvPath = path.join(outDir, `inventory-${stamp}.csv`);
  const reportPath = path.join(outDir, `report-${stamp}.json`);

  await writeFile(jsonPath, JSON.stringify(rows, null, 2));
  await writeFile(csvPath, toCsv(rows));
  await writeFile(reportPath, JSON.stringify(report, null, 2));

  return { jsonPath, csvPath, reportPath };
}
