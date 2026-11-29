# Next-level Order Platform — Market Gate & Slow Roadmap

**Status:** Planning only. No build until Phase 0 clears.  
**Decision locked:** Direct B2B SaaS to many shops (model A) — not white-label resellers first.  
**Beachhead assumed:** India, **single-brand specialty home delivery** (farm foods, sweets, spices, niche grocery / home products) — closest to what this repo already does.  
**Full proposal PDF (for approval):** [pdf/Platform-Vision-Proposal.pdf](pdf/Platform-Vision-Proposal.pdf) — source [platform-vision-proposal.md](platform-vision-proposal.md).  
**Last updated:** 29 November 2026 (Asia/Calcutta).

---

## 0. What this document is

You asked to take Order-app to a full multi-business product:

- Company name → website → business signup → vertical selection → live ordering
- Own the stack (no long-term Supabase lock-in)
- Platform billing included
- On-premise path eventually
- Usable by business owners **without developer help**
- Plan slowly; **analyse market first; drop if weak**

This file is the gate and the slow plan. It is not a build ticket list for this sprint.

---

## 1. Where we are today (truth from this repo)

| Fact | Detail |
|---|---|
| Product | Customer Android app + admin web + optional delivery app |
| Buyer today | **One shop per deployment** (Farm2Flavour-style) |
| Schema | Already has `business_id` (multi-business ready in data, not in product) |
| Backend | **Tightly coupled to Supabase** (Auth, Postgres/RLS/RPCs, Storage, Edge Functions) |
| Billing | **None** (no plans, invoices, or platform subscriptions) |
| Self-serve onboarding | **None** (manual SQL admin, env, EAS builds, branding often hardcoded) |
| Website for each shop | **No** public marketing/store website generator |
| Vertical packs | Soft (home delivery food/grocery rules), not selectable modules |
| Payment to shop | COD / UPI at door only |

**Implication:** The ops core (orders, modify/cancel rules, communities, delivery app, Partner API hooks) is real. The **platform** (tenancy UX, signup, sites, billing, owned infra) is not.

---

## 2. Phase 0 — Market opportunity (go / no-go)

### 2.1 Demand signal (real)

- India restaurant / shop management software is growing fast (cloud largest and fastest).
- Shops want **own channel** to escape 20–30% aggregator commission.
- Flat-fee “your own store + orders” is a proven ask: kirana/store tools commonly price **₹199–₹999/month**; ops-heavy bundles sit nearer **₹799–₹2,000+/month**.
- Home delivery specialty brands (the Farm2Flavour pattern) still call, WhatsApp, and spreadsheet — weak owned ordering.

### 2.2 Competition (crowded at the generic layer)

| Cluster | Examples | What they sell | Price posture |
|---|---|---|---|
| Thin storefront SaaS | Softpage, SitesPlaced, GoPozz, Dukaan | Online store / QR / basic orders | ₹0–₹999/mo; some take % |
| Kirana + delivery bundle | FlexiCommerce, GrocMate | Site + apps + delivery | ~₹799–₹999/mo |
| White-label / franchise OS | Pesito, Lokaly, Comixo, iMart | Full delivery stack, often multi-vendor | Higher / enterprise |
| Restaurant stacks | DotPe, Petpooja, Thrive, Ordizy | POS + QR + ordering | Opaque or % fees |

**Verdict on “another generic ordering SaaS”:** **No clear empty market.** Price race to the bottom. Feature parity is expensive. Do **not** position as “Dukaan but ours.”

### 2.3 Where a wedge can still exist

Compete on **operations depth for single-brand home delivery**, not on “pretty store builder”:

1. **COD/UPI at door + delivery staff app** (already in this repo).
2. **Strict order rules** shops actually need (open order per address, modify/cancel limits, shop invoice vs ordered lines) — already built.
3. **Communities / apartment delivery planning** — partial today; rare in thin builders.
4. **Zero commission, predictable SaaS** — shops understand this vs Thrive/Dukaan % fees.
5. **Specialty vertical packs** (farm foods, sweets, dairy packs by kg/liter) — selling units already exist.

Lose if you try to win POS, multi-vendor marketplace, or pan-India kirana digitisation against funded players.

### 2.4 On-premise and “own stack”

| Goal | Market reality | Plan stance |
|---|---|---|
| Own stack (leave Supabase) | Correct for control, margin, and on-prem later | **Yes, but phased** — not day one before product-market fit |
| On-premise for SMBs | Most India shops want cloud; on-prem adds IT burden | **Enterprise / regulated / offline-heavy later**, not launch MVP |
| “Build without development knowledge” | Means **shop owners self-serve**; you still need engineering (or AI-assisted engineering) to build the platform | Product UX must be no-dev for tenants; platform build is a long engineering project |

### 2.5 Unit economics sketch (direct SaaS)

Assume target plan **₹1,499/month** (ops-focused, 0% commission) after trial.

| Shops paying | ARR (approx) | Note |
|---|---|---|
| 20 | ~₹3.6L | Smoke test only |
| 100 | ~₹18L | Early sustainable if hosting/support lean |
| 500 | ~₹90L | Needs self-serve + low support |

At ₹499/month you need ~3× shops for the same revenue and still fight Softpage/Dukaan. **Do not underprice into the thin-store layer.**

### 2.6 Go / no-go decision

| Outcome | When |
|---|---|
| **DROP** | Cannot name one city + one specialty niche; or 10 discovery interviews show shops only want a ₹199 storefront; or you insist on full on-prem + leave Supabase + multi-vertical + website builder **before** any paid shops |
| **CONDITIONAL GO** | Niche = specialty single-brand home delivery in India; price ≥₹999–₹1,999/mo; cloud SaaS first; own-stack and on-prem after proof |
| **FULL GO** | After Phase 0 validation checklist below passes |

**Recommendation today: CONDITIONAL GO on the specialty home-delivery wedge. Do not start the “complete owned platform” build until Phase 0 validation passes. If validation fails, drop and pick a different idea.**

### 2.7 Phase 0 validation checklist (do this before coding platform)

Run these in order. Timebox; no major architecture rewrite yet.

1. **Niche statement (one sentence)**  
   Example: “We sell owned ordering + delivery ops to specialty food brands that deliver to homes in [city], for a flat monthly fee.”

2. **Talk to 15 shop owners** (not friends only) who already deliver somehow. Script:
   - How do you take orders today?
   - What do you pay aggregators / tools now?
   - Would you pay ₹1,499/mo for your own app + admin + delivery phone, 0% commission?
   - Must-have vs nice-to-have (website, Play Store app, WhatsApp, GST, POS)?

3. **Compete matrix for your city** — who already sells to those shops? Screenshot pricing.

4. **Willingness-to-pay** — at least **5 verbal yes** at ≥₹999/mo, or **2 paid pilots** at discounted setup + monthly.

5. **Kill criteria (auto-drop)**  
   - Fewer than 5 serious “I would pay” in 15 interviews, **or**  
   - Shops only want WhatsApp catalogue / Instagram, **or**  
   - They already use FlexiCommerce/GrocMate and see no gap.

**If kill criteria hit: stop. Document why in this file. Do not migrate off Supabase “for ownership.” Pick a better idea.**

---

## 3. Product vision (only if Phase 0 passes)

### 3.1 Who buys

**Business owner** of a single-brand home-delivery shop (or small multi-branch later). Not end consumers. Not agencies first.

### 3.2 End-to-end tenant journey (target)

```mermaid
flowchart LR
  signup[BusinessSignup] --> company[CompanyProfile]
  company --> vertical[VerticalPack]
  vertical --> site[ShopWebsite]
  site --> catalog[ImportCatalog]
  catalog --> trial[TrialLive]
  trial --> billing[SubscribeBilling]
  billing --> apps[CustomerAndDeliveryApps]
```

1. Sign up with company name, phone, GSTIN optional.  
2. Pick vertical pack (rules, units, default categories).  
3. Get subdomain site (`shop.yourplatform.in`) + admin.  
4. Import products (CSV).  
5. Invite staff; optional delivery app.  
6. Trial → paid plan (Razorpay).  
7. Custom domain later; Play Store listing later (shared app with tenant switch or PWA-first).

**No developer required for the shop.** Platform team still builds and runs the system.

### 3.3 Explicit non-goals (years 1–2)

- Multi-vendor city marketplace (Swiggy clone).  
- Full restaurant POS / KDS as primary.  
- Day-one on-premise for every SMB.  
- Competing on ₹199 storefront price.  
- Building every vertical at once.

---

## 4. Slow roadmap (years, not sprints)

Do **one layer at a time**. Each phase has an exit gate.

### Phase 0 — Market gate (this document)

- **Exit:** CONDITIONAL GO → FULL GO, or DROP.  
- **Artifacts:** interview notes, pricing choice, kill decision logged here.

### Phase 1 — Prove the wedge on current stack (keep Supabase)

Reuse Order-app as the product. Do **not** rewrite backend yet.

| Work | Why |
|---|---|
| Soft multi-tenant admin (create business + admin without SQL) | Unblocks second/third shop |
| De-hardcode Farm2Flavour branding | Required for any second brand |
| Go-live wizard (already designed) | Wipe practice data safely |
| Simple public shop web menu (read-only or order link) | “Website” MVP without full site builder |
| Manual billing outside product (invoice + UPI) | Learn willingness to pay |

**Exit:** ≥3 paying specialty shops on the same codebase/process, support load acceptable.

### Phase 2 — Self-serve SaaS shell (still may keep Supabase)

| Work | Why |
|---|---|
| Platform console: signup, plans, trial | Direct SaaS model A |
| Tenant subdomain + SSL | Website creation path |
| Vertical pack v1 (one pack: specialty home delivery) | Selection without fake multi-vertical |
| Razorpay subscriptions + dunning | Platform billing |
| Shared customer PWA or one Play app with shop code / deep link | Avoid N Play Store apps early |

**Exit:** Self-serve signup → paid without your hands on SQL; churn and support metrics known.

### Phase 3 — Own the stack (leave Supabase dependency)

Replace piece by piece behind interfaces:

| Component | Direction |
|---|---|
| Postgres | Self-hosted or managed Postgres you control |
| Auth | Own auth service (or Keycloak / better-auth style) |
| Storage | S3-compatible |
| Jobs / push | Own workers (no Supabase Edge lock-in) |
| Admin API | Real domain API (stop “apps talk only to Supabase”) |

**Exit:** Staging tenant runs with **zero** Supabase APIs; production cutover plan ready.

### Phase 4 — On-premise / air-gapped option

| Work | Why |
|---|---|
| Docker Compose / single-node installer | License for buyers who need data on-site |
| License key + update channel | Billing for on-prem |
| Offline-tolerant delivery flows | Real on-prem value |

**Exit:** One paying on-prem pilot. Skip this phase forever if Phase 0–2 show only cloud demand.

### Phase 5 — More verticals (only after one vertical wins)

Add packs (pharmacy, bakery, dairy) as **config + copy + rules**, not forks.

---

## 5. Architecture north star (for later; do not build now)

```mermaid
flowchart TB
  subgraph tenants [TenantFacing]
    web[ShopWebsitePWA]
    custApp[CustomerApp]
    delApp[DeliveryApp]
    adminUI[ShopAdmin]
  end
  subgraph platform [PlatformYouOwn]
    api[PlatformAPI]
    billing[BillingService]
    tenancy[TenancyAndVerticals]
    auth[Auth]
    db[(Postgres)]
    obj[(ObjectStorage)]
    workers[WorkersPushJobs]
  end
  web --> api
  custApp --> api
  delApp --> api
  adminUI --> api
  api --> tenancy
  api --> auth
  api --> db
  api --> obj
  billing --> db
  workers --> db
```

Today’s apps talking directly to Supabase with RLS is the opposite of this. Migration is a deliberate Phase 3, after revenue.

---

## 6. Risks

| Risk | Mitigation |
|---|---|
| Crowded ₹199–₹999 market | Stay ops-premium; specialty niche |
| Rewrite off Supabase too early | Phase 1–2 on current stack |
| Play Store N-apps pain | PWA / single app + shop slug first |
| Support burden kills margins | Self-serve + vertical templates; cap hand-holding |
| On-prem distraction | Defer until cloud PMF |
| Founder builds for years with zero shops | Phase 0 kill criteria |

---

## 7. Immediate next actions (human, not coding)

1. Confirm beachhead city + specialty niche in one sentence (edit §2.6 if wrong).  
2. Run Phase 0 interviews (15).  
3. Fill the decision box below.  
4. Only then open engineering work for Phase 1.

### Decision box

| Field | Value |
|---|---|
| Date | _TBD_ |
| Niche sentence | _TBD_ |
| Interview count | _TBD_ |
| Paid interest | _TBD_ |
| Decision | **PENDING** — FULL GO / DROP |
| If DROP, next idea | _TBD_ |

---

## 8. Relationship to existing docs

| Doc | Role |
|---|---|
| [pending-and-future-scope.md](pending-and-future-scope.md) | Near-term product backlog for current single-shop app |
| [go-live-wizard-plan.md](go-live-wizard-plan.md) | Designed wipe/finalize for one shop — feeds Phase 1 |
| [business-guide.md](business-guide.md) | Current shop-owner behaviour |
| [technical-guide.md](technical-guide.md) | Current Supabase architecture |

Do not merge “next-level platform” tickets into go-live pending until Phase 0 says FULL GO.

---

## 9. Bottom line

- **Market for generic B2B ordering SaaS in India: weak differentiation / crowded.**  
- **Market for specialty single-brand home-delivery ops at a flat fee: conditional opportunity**, using this repo’s strengths.  
- **Sell direct to shops (A).** Cloud SaaS and billing first. Own stack next. On-prem last.  
- **Plan slowly. Validate. Drop if Phase 0 fails.** Building the full owned platform before that is the wrong bet.
