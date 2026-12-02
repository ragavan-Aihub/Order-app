#!/usr/bin/env node
/**
 * Clear Storage objects under product-images/{business_id}/ before re-importing photos.
 *
 *   node --env-file=admin/.env supabase/scripts/go-live-clear-product-images.mjs
 *   node --env-file=admin/.env supabase/scripts/go-live-clear-product-images.mjs --apply
 */

const APPLY = process.argv.includes('--apply');
const BUSINESS_ID =
  process.env.EXPO_PUBLIC_BUSINESS_ID || '5edd83fc-c18f-4043-a028-c777be88f30d';
const url = process.env.NEXT_PUBLIC_SUPABASE_URL || process.env.EXPO_PUBLIC_SUPABASE_URL;
const key = process.env.SUPABASE_SERVICE_ROLE_KEY;

if (!url || !key) {
  console.error('Need NEXT_PUBLIC_SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY');
  process.exit(1);
}

const headers = {
  apikey: key,
  Authorization: `Bearer ${key}`,
  'Content-Type': 'application/json',
};

async function listAll(prefix) {
  const out = [];
  let offset = 0;
  for (;;) {
    const res = await fetch(`${url}/storage/v1/object/list/product-images`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ prefix, limit: 100, offset }),
    });
    if (!res.ok) throw new Error(`list ${res.status}: ${await res.text()}`);
    const batch = await res.json();
    if (!Array.isArray(batch) || batch.length === 0) break;
    out.push(...batch);
    if (batch.length < 100) break;
    offset += batch.length;
  }
  return out;
}

const entries = await listAll(BUSINESS_ID);
const files = entries.filter((e) => e.id); // folders often have null id
const paths = files.map((e) => `${BUSINESS_ID}/${e.name}`);

console.log(`Mode: ${APPLY ? 'APPLY' : 'dry-run'}`);
console.log(`Prefix: product-images/${BUSINESS_ID}/`);
console.log(`Objects: ${paths.length}`);
for (const p of paths.slice(0, 20)) console.log(`  ${p}`);
if (paths.length > 20) console.log(`  … +${paths.length - 20} more`);

if (!APPLY) {
  console.log('\nRe-run with --apply to delete these objects.');
  process.exit(0);
}

if (paths.length === 0) {
  console.log('Nothing to delete.');
  process.exit(0);
}

// Storage remove accepts batches
const chunk = 50;
for (let i = 0; i < paths.length; i += chunk) {
  const slice = paths.slice(i, i + chunk);
  const res = await fetch(`${url}/storage/v1/object/product-images`, {
    method: 'DELETE',
    headers,
    body: JSON.stringify({ prefixes: slice }),
  });
  // Some API versions want array of paths as body
  if (!res.ok) {
    const res2 = await fetch(`${url}/storage/v1/object/product-images`, {
      method: 'DELETE',
      headers,
      body: JSON.stringify(slice),
    });
    if (!res2.ok) throw new Error(`delete ${res2.status}: ${await res2.text()}`);
  }
  console.log(`Deleted ${slice.length}`);
}
console.log('Done.');
