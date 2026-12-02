# Go-live checklist

Use this after QA on **test data** and **before** the first real customer. For the full dev sequence see the go-live plan in Cursor; technical detail is in [technical-guide.md](technical-guide.md).

## Current pending — 2 Dec 2026

What is still open before the first real customer. Check these off as they happen.

### 1. Ship the latest code — done

- [x] Commit and push to GitHub (`Order-app` / `master`) — merge/inactive, print, delivery payment, docs/QA
- [x] **Vercel** admin live: https://order-app-eta-eight.vercel.app (Root Directory `admin`)
- [x] Customer preview APK **1.1.0 / versionCode 29** — `~/Downloads/farm2flavour-customer.apk` (prod Supabase; same EAS keystore)
- [x] Delivery preview APK **1.1.0 / versionCode 8** — `~/Downloads/farm2flavour-delivery.apk`
- [x] Hosted migration `20261129010000_customer_active_merge.sql` applied (`customers.is_active` present)

### 2. P0 QA on installed APKs — do first

Install the Downloads APKs on test phones (updates existing installs). Admin: https://order-app-eta-eight.vercel.app  

Run every **Priority = P0** row in [qa-test-cases.xlsx](qa-test-cases.xlsx), plus these must-pass paths:

- [ ] Google + email link sign-in (TC-O-002, TC-O-003)
- [ ] Place → confirm → packed/out for delivery → delivered + pay; customer progress + Notifications (TC-O-019, TC-A-027/029, TC-O-040/041, TC-E2E-001)
- [ ] Customer modify (progress overlay OK) / cancel rules (TC-O-023, TC-O-025)
- [ ] Admin create order: mobile → name + address picker; Google customer saved-address-only (TC-A-023, TC-A-022)
- [ ] Customer merge phone→Google (**TC-A-020**); Active/Inactive/All filter (TC-A-017–019)
- [ ] Delivery: no double-deliver; already-paid skips payment UI but Share bill still works
- [ ] Reports + Audit log on hosted admin (TC-A-048, TC-A-050)
- [ ] End-to-end **TC-E2E-001**

Fix only blockers from this pass (new branch if code fixes are needed).

**Agent prep (2 Dec 2026):** APKs verified (`com.farm2flavour.app` 29 / `com.farm2flavour.delivery` 8); admin login page reachable; no phone connected via `adb` in this session — operator must tick the boxes above on device.

### 3. Practice data → live shop — after P0 green

`v_business_id` is set in [go-live-reset.sql](../supabase/scripts/go-live-reset.sql) to `5edd83fc-c18f-4043-a028-c777be88f30d`.

Practice snapshot (pre-wipe): ~133 products, ~169 orders (latest order # ~100169). Product JSON backup: `~/Downloads/farm2flavour-pre-cutover/products-pre-cutover.json`.

- [ ] Run [supabase/scripts/go-live-reset.sql](../supabase/scripts/go-live-reset.sql) in the Supabase SQL editor (service_role cannot DELETE these tables — SQL editor / postgres only)
- [ ] Delete test **customer** Auth users; keep admin — dry-run then apply:

```bash
node --env-file=admin/.env supabase/scripts/go-live-delete-customer-auth.mjs
node --env-file=admin/.env supabase/scripts/go-live-delete-customer-auth.mjs --apply
```

- [ ] Storage: clear `product-images/{business_id}/` if re-importing photos:

```bash
node --env-file=admin/.env supabase/scripts/go-live-clear-product-images.mjs
node --env-file=admin/.env supabase/scripts/go-live-clear-product-images.mjs --apply
```

- [ ] Re-import **real catalog**; set min order, UPI QR, shop open/closed, posters, Profile
- [ ] Confirm next order number is **100001** (`order_counters.last_number = 100000` after reset)
- [ ] Clear app data / reinstall APKs on test phones
- [ ] Spot-check one real-catalog order end-to-end

### 4. Sign-in (production)

- [ ] Supabase Auth: **Google** and **Email** on, **Phone** off
- [ ] Redirect `farm2flavour://auth/callback`
- [ ] Google Cloud: Web client (secret only in Supabase) + Android client `com.farm2flavour.app` + **Play App signing SHA-1** before a Play upload
- [ ] No custom SMTP unless you choose it later (testers see **Supabase Auth** mail)

### 5. Privacy and Google Play (customer app only) — after cutover

Out of scope for this cutover round; see [play-store-checklist.md](play-store-checklist.md).

- [ ] Business owner **approves** [privacy-policy-for-review.md](privacy-policy-for-review.md)
- [ ] Publish the policy at a **public HTTPS URL**
- [ ] Fill Play **Data safety** to match that policy
- [ ] Play listing, content rating, internal testing AAB, then production
- [ ] Delivery stays **APK-only**; admin stays on **Vercel**

### Not required for this go-live

Voice ordering, Partner API polish, **MCP** (demand-only after launch), admin “Go live wizard”, WhatsApp status messages, and other Phase 2 items in [pending-and-future-scope.md](pending-and-future-scope.md).

---

## A. Migrations on hosted Supabase

Run every file in `supabase/migrations/` **in filename order** that is not yet applied on your project. Track progress in [supabase-migration-checklist.md](supabase-migration-checklist.md).

Minimum for the current apps (Oct 2026): through `20261027220000_business_upi_qr.sql`, plus **`20261028210000_admin_audit_log.sql`** if you use **Audit log** in admin, plus **`20261030233000_customer_app_version.sql`** if the customer app should prompt for bug-fix or feature updates ([release-versions.md](release-versions.md)). Include push and notify-me migrations if you use those features. **Nov 2026:** through `20261129010000_customer_active_merge.sql` (applied on Orderhub).

After each batch that adds functions or columns:

```sql
notify pgrst, 'reload schema';
```

## B. Deploy push (optional but recommended)

1. Apply push migrations (see [supabase/documentation/push-notifications.md](../supabase/documentation/push-notifications.md)).
2. From repo root (Supabase CLI linked):

```bash
./supabase/scripts/deploy-push-functions.sh
```

   Edge functions `send-order-status-push` and `send-product-available-push` were deployed via CLI on 28 Oct 2026; redeploy after code changes.

3. Set `SUPABASE_SERVICE_ROLE_KEY` on the **hosted admin** environment (never in mobile or delivery apps). See `admin/.env.example`.

## C. Admin on HTTPS

1. Fix passes: `cd admin && npx tsc --noEmit && npm run build`
2. Deploy to **Vercel** — step-by-step: [vercel-admin-deploy.md](vercel-admin-deploy.md). Import GitHub repo **`Order-app`**, **Root Directory `admin`**, env vars:
   - `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`
   - `SUPABASE_SERVICE_ROLE_KEY` (server-only; order/product push from admin)
   - `ANDROID_APP_LINK_SHA256` (EAS keystore SHA256 — product share App Links; set on Production)
3. **Visit URL (current):** `https://order-app-eta-eight.vercel.app` (Domains tab). Do not use a hostname that is not listed there.
4. Smoke-test: login, place/update order, **push to customer device**, Reports, **Audit log** (after audit migration). Confirm https://order-app-eta-eight.vercel.app/.well-known/assetlinks.json shows `com.farm2flavour.app`, and `/p/{productId}` on a phone.

## D. Preview APKs

**Customer** (`mobile/`):

- `android.versionCode` in repo (currently **29**, version **1.1.0**)
- Built APK: `~/Downloads/farm2flavour-customer.apk`
- EAS **preview** env: `EXPO_PUBLIC_SUPABASE_URL`, `EXPO_PUBLIC_SUPABASE_ANON_KEY`, `EXPO_PUBLIC_BUSINESS_ID`, `EXPO_PUBLIC_GOOGLE_WEB_CLIENT_ID`, **`EXPO_PUBLIC_SHARE_BASE_URL`**=`https://order-app-eta-eight.vercel.app`. Do not add a microphone permission. Google Cloud needs an **Android** OAuth client (`com.farm2flavour.app` + the EAS keystore SHA-1) as well as the Web client.
- `cd mobile && npx eas-cli build -p android --profile preview`

**Delivery** (`delivery/`):

- `android.versionCode` in repo (currently **8**, app version **1.1.0**)
- Built APK: `~/Downloads/farm2flavour-delivery.apk`
- EAS project: [farm2flavour-delivery](https://expo.dev/accounts/ragavananthan/projects/farm2flavour-delivery) — set **preview** env vars (`EXPO_PUBLIC_SUPABASE_*`) before first cloud build
- Admin email/password on device (same as web admin)
- `cd delivery && npx eas-cli build -p android --profile preview`

**EAS Free plan:** Android cloud builds reset monthly. If quota is exhausted, wait for reset, upgrade Expo, or use `eas build --local`.

**QA loop:** Google sign-in and email link → place order → confirm → out for delivery → customer sees progress / UPI QR → delivered + payment → optional delivery bill PDF → Reports outstanding clear. Also check search (back arrow, categories still filter), a home poster under the categories, and Shop status blocking a new customer order while an existing order can still be updated. Create order: Coming soon products appear only when searched, grouped at the bottom. Selected payment fills the whole button. Profile logo, phone, and address print on the bill. The welcome photo is the sign-in picture, not the home poster. Use the **preview APK**, not a development client.

**Test case sheet (share with testers):** [qa-test-cases.xlsx](qa-test-cases.xlsx) — **How to use**, **Index**, then one sheet per module. Run every **P0** row on **All cases** and **TC-E2E-001** before launch ([qa-test-cases.md](qa-test-cases.md)). Merge phone→Google is **TC-A-020** (not Audit TC-A-050).

## E. Practice data cleanup (simple)

1. Run [supabase/scripts/go-live-reset.sql](../supabase/scripts/go-live-reset.sql) (business id already set for Farm2Flavours). This deletes **all** customers (active, inactive, and Google-linked rows), addresses, orders, and catalog for that business.
2. **Auth:** `node --env-file=admin/.env supabase/scripts/go-live-delete-customer-auth.mjs --apply` (keep admin emails in the script). Day-to-day admin **cannot** inactive Google customers — wipe + Auth delete is the clean slate.
3. **Storage:** `node --env-file=admin/.env supabase/scripts/go-live-clear-product-images.mjs --apply` when re-importing photos (or delete `product-images/{business_id}/` in the Supabase dashboard).
4. Confirm migration `20261129010000_customer_active_merge.sql` is applied on the live project (adds `customers.is_active`) if you use merge/inactive after go-live.
5. Re-import catalog; re-add communities if used.
6. Test phones: clear app data or reinstall APK (customer **versionCode 29+**, delivery **versionCode 8+** preview APKs).

## F. Customer sign-in (Google and email)

SMS login is **off**. Do not turn Phone on in Supabase and do not buy SMTP until you choose that later.

1. Supabase → Authentication → Providers: **Google** and **Email** on, **Phone** off.
2. Redirect URLs include `farm2flavour://auth/callback`.
3. Google Cloud: Web client (secret only in Supabase, never in the app) plus Android client for package `com.farm2flavour.app` and the signing SHA-1.
4. Email mail stays the default Supabase template (no custom SMTP). Testers should expect **Supabase Auth** in the inbox.
5. Phone OTP code and `send-auth-sms` stay in the repo unused. See [supabase/documentation/phone-otp.md](../supabase/documentation/phone-otp.md) only if you later add a new SMS provider.

## G. Google Play (customer app only)

When the business Play account is ready, follow [play-store-checklist.md](play-store-checklist.md). Delivery stays **APK-only**; privacy draft: [privacy-policy-template.md](privacy-policy-template.md).

## H. Definition of done

Track detail in [pending-and-future-scope.md](pending-and-future-scope.md). Use the **Current pending** list at the top for 2 Dec 2026.

- [x] Required migrations applied through customer merge (`20261129010000`) on Orderhub
- [x] Admin on HTTPS (Vercel); service role set for push
- [x] Customer **preview** APK 1.1.0/29 and delivery 1.1.0/8 on Downloads (install on device for P0)
- [ ] P0 + must-pass green on real phones
- [ ] Practice data wiped; order numbers start at **100001**
- [ ] Real catalog live (units, stock, min order, posters)
- [ ] Google sign-in and email link work on that APK (not a development build)
- [ ] Privacy policy approved and published; Play Data safety matches
- [ ] Customer app on Play (or internal testing) per [play-store-checklist.md](play-store-checklist.md)
