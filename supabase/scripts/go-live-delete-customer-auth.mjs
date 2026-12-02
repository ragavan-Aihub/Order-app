#!/usr/bin/env node
/**
 * After go-live-reset.sql: delete Auth users that are NOT shop admins.
 *
 * Usage (from repo root, with admin/.env loaded):
 *   node --env-file=admin/.env supabase/scripts/go-live-delete-customer-auth.mjs
 *   node --env-file=admin/.env supabase/scripts/go-live-delete-customer-auth.mjs --apply
 *
 * Default is dry-run. Pass --apply to delete.
 *
 * Keep list: shop admin emails (never delete these).
 */

const APPLY = process.argv.includes('--apply');

const KEEP_EMAILS = new Set(
  [
    'farm2flavours@gmail.com',
    'ragavan.natarajan@gmail.com',
    // add extra admin emails here before --apply
  ].map((e) => e.toLowerCase())
);

const url = process.env.NEXT_PUBLIC_SUPABASE_URL || process.env.EXPO_PUBLIC_SUPABASE_URL;
const key = process.env.SUPABASE_SERVICE_ROLE_KEY;

if (!url || !key) {
  console.error('Need NEXT_PUBLIC_SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY');
  process.exit(1);
}

async function listUsers() {
  const users = [];
  let page = 1;
  for (;;) {
    const res = await fetch(`${url}/auth/v1/admin/users?page=${page}&per_page=50`, {
      headers: { apikey: key, Authorization: `Bearer ${key}` },
    });
    if (!res.ok) throw new Error(`list users ${res.status}: ${await res.text()}`);
    const body = await res.json();
    const batch = body.users || [];
    users.push(...batch);
    if (batch.length < 50) break;
    page += 1;
  }
  return users;
}

async function deleteUser(id) {
  const res = await fetch(`${url}/auth/v1/admin/users/${id}`, {
    method: 'DELETE',
    headers: { apikey: key, Authorization: `Bearer ${key}` },
  });
  if (!res.ok) throw new Error(`delete ${id} ${res.status}: ${await res.text()}`);
}

const users = await listUsers();
const keep = [];
const remove = [];

for (const u of users) {
  const email = (u.email || '').toLowerCase();
  if (email && KEEP_EMAILS.has(email)) keep.push(u);
  else remove.push(u);
}

console.log(`Mode: ${APPLY ? 'APPLY (deletes)' : 'dry-run'}`);
console.log(`Keep (${keep.length}):`);
for (const u of keep) console.log(`  KEEP  ${u.email || u.phone || u.id}`);
console.log(`Remove (${remove.length}):`);
for (const u of remove) {
  const label = u.email || u.phone || u.id;
  const provider = u.app_metadata?.provider || '?';
  console.log(`  DROP  ${label} (${provider})`);
}

if (!APPLY) {
  console.log('\nRe-run with --apply after go-live-reset.sql to delete DROP users.');
  process.exit(0);
}

for (const u of remove) {
  process.stdout.write(`Deleting ${u.email || u.phone || u.id}… `);
  await deleteUser(u.id);
  console.log('ok');
}
console.log('Done.');
