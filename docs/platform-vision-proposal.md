---
dest: docs/pdf/Platform-Vision-Proposal.pdf
document_title: Next-Level Order Platform — Vision, Market & Project Proposal
pdf_options:
  format: A4
  margin: 22mm 16mm 22mm 16mm
  printBackground: true
  headerTemplate: '<div></div>'
  footerTemplate: '<div style="font-size:9px;width:100%;text-align:center;color:#71717a;font-family:Arial,sans-serif;">Platform Vision Proposal &middot; Page <span class="pageNumber"></span> of <span class="totalPages"></span></div>'
---

<div class="cover">

# Next-Level Order Platform

<p class="subtitle">Vision, market size, opportunity and full project proposal for an AI-powered, fully owned B2B ordering SaaS — for approval before any new project starts.</p>

<p class="meta">Version 1.0 &middot; 29 November 2026 (Asia/Calcutta)<br/>Status: <strong>Proposal only — do not start development until approved</strong><br/>Existing Order-app / Farm2Flavour: <strong>untouched</strong></p>

</div>

## Contents

1. [Purpose of this document](#1-purpose-of-this-document)
2. [Executive summary](#2-executive-summary)
3. [Market size](#3-market-size)
4. [Market opportunity and competition](#4-market-opportunity-and-competition)
5. [Go / no-go gate](#5-go--no-go-gate)
6. [Project overview](#6-project-overview)
7. [What exists today (Order-app)](#7-what-exists-today-order-app)
8. [Target product and tenant journey](#8-target-product-and-tenant-journey)
9. [AI-powered capabilities](#9-ai-powered-capabilities)
10. [Owned backend and technology](#10-owned-backend-and-technology)
11. [What AI can build vs what you own](#11-what-ai-can-build-vs-what-you-own)
12. [Working model (you and AI)](#12-working-model-you-and-ai)
13. [Delivery cycles (slow but progressing)](#13-delivery-cycles-slow-but-progressing)
14. [Commercial model](#14-commercial-model)
15. [Risks and non-goals](#15-risks-and-non-goals)
16. [Approval checklist](#16-approval-checklist)
17. [Sources](#17-sources)

## 1. Purpose of this document

This PDF is the **complete proposal** for a new platform project. It is written so you can:

- See **market size** and whether opportunity exists
- Understand **full project details** (product, AI, owned backend, cadence)
- Decide **approve / change / drop** before any greenfield code starts

**Nothing in this proposal starts a new repository or changes production Order-app.** After written approval, development begins in a **separate** project.

## 2. Executive summary

| Item | Decision in this proposal |
|---|---|
| Buyer | Many shops directly (B2B SaaS), not one private customer |
| Beachhead | India — specialty single-brand **home delivery** (farm foods, sweets, spices, niche grocery / home products) |
| Differentiation | Ops depth + **AI catalog & insights**, not a ₹199 storefront clone |
| Backend | **Fully owned** (Postgres, auth, storage, API) — no Supabase in the new product |
| Existing Order-app | Remains as-is (reference + current live product); **not rewritten in place** |
| Your role | Testing, suggestions, ideas, interviews |
| AI role | Market checks, idea validation, architecture, development, docs |
| Cadence | Slow cycles with a demo each cycle; no big-bang rush |
| Commercial | Flat monthly fee, **0% commission** on shop orders; target ₹999–₹1,999/month |

**Market verdict:** Large adjacent markets exist, but the **generic** “online store for every shop” layer is crowded. Opportunity is **conditional** on a specialty home-delivery wedge plus AI that removes catalog and reporting friction. If shops will not pay for that, **drop** and pursue a better idea.

## 3. Market size

Figures below are published market estimates. They describe **categories we sit near**, not guaranteed revenue for this product. Currency as published (mostly USD).

### 3.1 Software markets (closest to what we sell)

| Market | 2025 | Outlook | Growth | Notes |
|---|---|---|---|---|
| India restaurant management software | **USD 303.6M** | **USD 1,580M by 2033** | CAGR **23.2%** (2026–2033) | Cloud ~**60%** of 2025 revenue; cloud also fastest-growing |
| Global restaurant management software | **USD 6.6B** | **USD 24.1B by 2033** | CAGR **18.0%** | India called out as fast-growing APAC market |
| India POS software | — | **USD 1,711M by 2033** | CAGR **14.4%** | Adjacent (billing/counter); not our launch focus |
| Global grocery delivery **software** | **USD 5.64B** | **USD 6.79B in 2026** | CAGR **20.3%** | Ordering, inventory, delivery tooling |
| India SMB spend on **vertical** software | **~USD 1.5B** | **~USD 13.4B by 2035** | CAGR ~**24%** | SaaSBoomi / 1Lattice; AI-led SMB adoption cited as a driver |

### 3.2 Demand markets (why shops need owned ordering)

| Market | Size | Outlook | Meaning for us |
|---|---|---|---|
| India online grocery GMV | **USD 12.2B (2025)** | **USD 103.7B by 2031** (CAGR ~**43%**) | Huge consumer demand; aggregators dominate; brands want own channel |
| Global on-premise ordering platforms | **USD 3.42B (2024)** | **USD 9.27B by 2033** (CAGR **11.7%**) | Shows long-term room for owned/on-prem style control; cloud still wins for SMBs first |

### 3.3 Serviceable and obtainable view (honest)

| Layer | Definition | Rough view |
|---|---|---|
| **TAM** | India restaurant/shop management + grocery delivery software spend | Hundreds of millions USD and growing |
| **SAM** | Single-brand home-delivery shops needing owned ordering (not full POS, not multi-vendor marketplace) | Smaller slice of the India vertical SMB software pool |
| **SOM (near-term)** | Specialty brands paying ₹999–₹1,999/mo for AI + ops SaaS | Example: **500 shops × ₹1,499 ≈ ₹90L ARR** — meaningful business, not “billions” |

**Bottom line on size:** The category is **large and growing**. Size alone does **not** guarantee success; competition and wedge matter more (next section).

## 4. Market opportunity and competition

### 4.1 Why opportunity exists

1. Aggregators take **20–30%** commission; shops want a **flat-fee owned channel**.
2. Specialty home-delivery brands (farm products, sweets, spices) still run on **phone / WhatsApp / spreadsheets**.
3. Catalog setup is painful — **AI draft → human approve** is a clear time saver.
4. Owners want plain-language answers on performance — **Ask AI** on their own data.
5. India SMB vertical software is expanding quickly; **AI-led** tools are explicitly called out in industry reports.

### 4.2 Competitor clusters (crowded generic layer)

| Cluster | Examples | Typical price | Gap vs our proposal |
|---|---|---|---|
| Thin storefront SaaS | Softpage, SitesPlaced, GoPozz, Dukaan | ₹0–₹999/mo; some take % of orders | Weak ops depth; not specialty home-delivery focused |
| Kirana + delivery bundles | FlexiCommerce, GrocMate | ~₹799–₹999/mo | Strong for kirana; less AI catalog / AI business coach |
| White-label / franchise OS | Pesito, Lokaly, Comixo, iMart | Higher / enterprise | Often multi-vendor or heavy; not simple specialty SaaS |
| Restaurant stacks | DotPe, Petpooja, Thrive, Ordizy | Opaque or % fees | POS/QR dine-in centre of gravity |

**Verdict:** Do **not** launch as “another Dukaan.” Compete on **specialty home-delivery operations + AI catalog + AI insights + zero commission + owned stack**.

### 4.3 Opportunity scorecard

| Factor | Score | Comment |
|---|---|---|
| Category growth | Strong | 18–24%+ software CAGRs; grocery GMV exploding |
| Generic store builder | Weak / crowded | Price war |
| Specialty + AI + ops | Moderate–strong | Conditional on interviews and paid pilots |
| On-prem day one for SMBs | Weak | Prefer cloud first; on-prem later |

## 5. Go / no-go gate

Run **before** heavy development spend (can overlap lightly with Cycle 0 docs only).

### 5.1 Validation steps

1. One-sentence niche (city + specialty type).
2. **15** conversations with shop owners who already deliver somehow.
3. Local competitor list with visible pricing.
4. Willingness to pay: at least **5** verbal yes at ≥₹999/mo, or **2** paid pilots.

### 5.2 Kill criteria (auto-drop)

- Fewer than 5 serious “I would pay” in 15 interviews, **or**
- Shops only want Instagram / WhatsApp catalogue with no admin ops, **or**
- They already use a peer tool and see **no** gap AI would close.

If kill criteria hit: **stop**. Do not build owned backend “for ownership.” Document why and pick a better idea.

### 5.3 Recommendation today

**Conditional GO** on the specialty home-delivery + AI wedge. **FULL GO** only after the gate above. This PDF seeks approval of the **plan and greenfield approach**, not a blank cheque to skip validation.

## 6. Project overview

### 6.1 Project name (working)

**Next-Level Order Platform** (final brand name TBD at approval).

### 6.2 Goal

A multi-tenant B2B SaaS where a business owner — **without hiring a developer** — can:

1. Sign up with company name  
2. Pick a vertical  
3. Get a shop website / ordering surface  
4. Build catalog largely with AI (preview & approve)  
5. Take home-delivery orders and run delivery ops  
6. Ask AI about business performance  
7. Pay a flat platform subscription  

All of this runs on **infrastructure you own**, with a later path to on-premise for buyers who need it.

### 6.3 Explicit separation from Order-app

| | Current Order-app (Farm2Flavour) | New platform project |
|---|---|---|
| Repo | This repository — **frozen for platform work** | **New** repository after approval |
| Tenancy | One shop per deployment | Many shops, one cloud |
| Backend | Supabase | Owned Postgres + API + auth + storage |
| AI catalog / Ask AI | Not productised | Core differentiator |
| Risk to live shop | None — we do not rewrite it for this vision | Isolated experiments |

Product **rules** (order statuses, COD/UPI, modify limits) may be **reimplemented** as a checklist from the Business Guide. Runtimes stay separate.

## 7. What exists today (Order-app)

Useful as **reference**, not as the multi-tenant product.

| Area | Today |
|---|---|
| Clients | Customer Android (Expo), Admin (Next.js), optional Delivery (Expo) |
| Backend | Supabase Auth + Postgres RLS/RPCs + Storage + Edge Functions |
| Multi-business schema | `business_id` exists; apps pin one `BUSINESS_ID` |
| Billing | None for the platform |
| Self-serve signup | None (manual SQL / env / EAS) |
| Strengths to carry forward | Order lifecycle, COD/UPI at door, delivery app patterns, communities, selling units, Partner API ideas |

## 8. Target product and tenant journey

```
Signup → Company profile → Vertical pack → Shop site (slug/subdomain)
      → AI catalog (approve) → Trial live orders → Subscribe (Razorpay)
      → Staff + delivery tools → Ask AI reports
```

### 8.1 Surfaces

| Surface | Who | Early form |
|---|---|---|
| Marketing / signup | New shops | Web |
| Shop admin | Owner / staff | Web |
| Customer ordering | End customers | **PWA / responsive web first** (Play Store later) |
| Delivery | Staff | Web/PWA first, native later |
| Platform billing | Owner | In admin |

### 8.2 Vertical at launch

Only one pack: **Specialty home delivery (India)** — kg/liter/pack, COD/UPI, delivery statuses. More verticals only after this one wins.

## 9. AI-powered capabilities

### 9.1 AI item creation (flagship)

**User types item name only.** System drafts:

| Field | AI behaviour |
|---|---|
| Category | Select existing or **create new** category |
| Description | Short customer-facing copy |
| Package / selling unit | e.g. 500 g, 1 kg, pack, liter |
| Image | Generated or sourced draft image |
| Optional extras | Tags, allergens hint, reorder hints (later) |

**Hard rule:** nothing goes live until the owner **previews and approves** (edit allowed). No silent auto-publish.

### 9.2 Ask AI — reports and coaching

Owner asks natural questions, for example:

- “Which products sell best this month?”
- “Why are cancellations high?”
- “What should I improve next week?”

AI answers with:

- **Strengths** grounded in that shop’s data  
- **Improvements** with a short plan  
- **Numbers only from database aggregates**, with visible source (query / metric), to reduce hallucination  

### 9.3 Future AI (not Cycle 1)

- Voice reorder for customers  
- Delivery route suggestions  
- WhatsApp order parsing  
- Auto poster / announcement copy  

## 10. Owned backend and technology

### 10.1 Principles

- No Supabase (or equivalent BaaS lock-in) in the new product  
- Every table keyed by `business_id`  
- API is the only way apps talk to data (not direct DB from clients)  
- Secrets (AI keys, Razorpay) stay server-side  
- Docker Compose for local and later on-prem packaging  

### 10.2 Proposed stack

| Layer | Choice | Why |
|---|---|---|
| API | Node.js + TypeScript (Fastify or Nest) | One language with web; AI-agent friendly |
| Database | Postgres (you host / manage) | Proven; portable to on-prem |
| Auth | Own email/password + Google OAuth | No Supabase Auth |
| Files | S3-compatible (MinIO local; R2/S3 prod) | Portable |
| Admin + site | Next.js | Fits current team skills |
| Customer / delivery | Expo later; **PWA first** | Faster iteration, less store friction |
| AI workers | Server jobs + structured tool calls | Safe tenant scoping |
| Platform billing | Razorpay Subscriptions | India-native |

### 10.3 On-premise

**Not day one.** After cloud product-market fit: single-node Docker installer + license key. Most India SMBs want cloud first.

## 11. What AI can build vs what you own

| Area | Possible with AI + your testing | Needs you (or specialists) |
|---|---|---|
| UI, API, schema, AI features, tests, docs | High | Approve UX and rules |
| Competitor / idea validation research | High | Real shop interviews |
| Cloud deploy scripts | Medium–high | Accounts, domains, KYC |
| Razorpay live billing | Medium | Merchant account, disputes |
| Play Store multi-brand apps | Medium–low early | Prefer PWA first |
| Legal (privacy, terms, GST claims) | Low for AI alone | Human review |
| Sales and support | Not AI-owned | You / partners |

**Honest limit:** AI can build most of the software. It cannot replace **discovery, trust, and money**.

## 12. Working model (you and AI)

| Role | Owns |
|---|---|
| **You** | Testing every demo, suggestions, ideas, niche interviews, “would a shop owner get this?”, approve/kill gates |
| **AI agents** | Market scans, idea validation write-ups, architecture, coding, automated tests, documentation, PR hygiene |
| **Shared** | Cycle exit decision: continue / pivot / stop |

Communication pattern per cycle:

1. AI delivers a clickable demo + short note  
2. You test and reply with bugs / ideas  
3. AI fixes and only then advances the next cycle  

## 13. Delivery cycles (slow but progressing)

No new project code until this proposal is approved. After approval:

| Cycle | Outcome you can test | Gate to next |
|---|---|---|
| **0** | Charter docs in new repo (market, AI specs, ADR) | You accept charter |
| **1** | Docker owned stack: signup → empty admin (no Supabase) | You can create a fake shop |
| **2** | AI item draft → preview → approve | 20 real product names rated usable |
| **3** | Thin orders + customer PWA + admin status/COD-UPI | Happy-path order works |
| **4** | Trial, Razorpay plan, vertical defaults, shop slug site | Non-developer signup path acceptable |
| **5** | Ask AI reports (strengths / improvements) | Answers cite real metrics |
| **Later** | Delivery staff tools, communities, on-prem installer, more verticals | Demand-driven |

**Progress rule:** every cycle ends with something you can click. No multi-month silent architecture.

## 14. Commercial model

| Element | Proposal |
|---|---|
| Pricing posture | Flat SaaS, **0% commission** on shop sales |
| Target list price | **₹999–₹1,999 / month** (ops + AI), not ₹199 race |
| Trial | Time-boxed free trial before card/UPI mandate |
| Setup | Self-serve; optional paid onboarding help later |
| Shop payments | COD / UPI at door first; online gateway later if demanded |
| On-prem license | Separate SKU only after cloud proof |

Illustrative ARR (not a forecast): 100 shops × ₹1,499 ≈ **₹18L ARR**; 500 shops ≈ **₹90L ARR**.

## 15. Risks and non-goals

### 15.1 Risks

| Risk | Mitigation |
|---|---|
| Crowded low-price market | Specialty + AI + ops; refuse ₹199 positioning |
| Building owned stack too early | Cycles 1–2 thin; validate AI catalog value fast |
| AI bad catalog / wrong advice | Always approve; cite DB for numbers |
| Support burden | Templates + self-serve; cap hand-holding |
| Distraction rewriting Order-app | Separate repo; freeze platform work on old repo |

### 15.2 Non-goals (first 1–2 years of the new project)

- Multi-vendor city marketplace (Swiggy clone)  
- Full restaurant POS / KDS as the core  
- Day-one on-premise for every SMB  
- Competing as cheapest storefront  
- Many verticals before one wins  
- Changing Farm2Flavour production to “become the platform”

## 16. Approval checklist

Use this page to record your decision.

| Question | Your answer |
|---|---|
| I have read market size (§3) and opportunity (§4) | Yes / No |
| I accept Conditional GO + Phase 0 interviews (§5) | Yes / No |
| I approve greenfield separate project (no Order-app rewrite) (§6) | Yes / No |
| I approve AI catalog + Ask AI as core differentiators (§9) | Yes / No |
| I approve owned backend stack direction (§10) | Yes / No |
| I accept roles: I test/suggest; AI builds/validates (§12) | Yes / No |
| Beachhead city + specialty niche (one sentence) | _______________________________ |
| **Decision** | **APPROVE plan** / **REVISE** / **DROP** |
| Date | _______________________________ |
| Name | _______________________________ |

**Until APPROVE plan is written, do not start the new project.**

## 17. Sources

Market figures cited for planning (verify before investor use; vendors update reports):

1. Grand View Research — India Restaurant Management Software Market Outlook (USD 303.6M in 2025; USD 1,580M by 2033; CAGR 23.2%; cloud ~60.41% in 2025).  
2. Grand View Research — Global Restaurant Management Software (USD 6.6B in 2025; USD 24.1B by 2033; CAGR 18%).  
3. Grand View Research — India Point-of-Sale Software Outlook (USD 1,711.2M by 2033; CAGR 14.4%).  
4. Ken Research — India Online Grocery Market (USD 12.16B in 2025; USD 103.7B by 2031; CAGR ~42.94%).  
5. Research and Markets — Grocery Delivery Software Market Report 2026 (USD 5.64B in 2025; USD 6.79B in 2026; CAGR 20.3%).  
6. SaaSBoomi / 1Lattice — India market opportunity materials (SMB vertical software ~USD 1.5B in 2025 to ~USD 13.4B in 2035; CAGR ~24%).  
7. Growth Market Reports — On-Premise Ordering Platform Market (USD 3.42B in 2024; USD 9.27B by 2033; CAGR 11.7%).  
8. Public competitor pricing pages (Softpage, FlexiCommerce, GrocMate, Dukaan, Thrive, Pesito, etc.) as of late 2025–2026 research for this proposal.

---

*End of proposal. Next step after approval: create a new repository and begin Cycle 0 charter only — still no production impact on Order-app.*
