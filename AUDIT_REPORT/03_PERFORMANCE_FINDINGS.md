# 03 — Performance, Database & Caching Audit Findings

## 1. Baseline Build & Dependency Snapshot

- **Client `vite build`** (baseline `99955fd`): `✓ built in 1.19s`, `2693 modules transformed`, 0 errors.
  - Largest bundles: `vendor-react` `306.39 kB` (`98.54 kB` gzip), `vendor-motion` `151.38 kB` (`51.20 kB` gzip), `index` `148.46 kB` (`36.23 kB` gzip), `api` `57.95 kB` (`21.49 kB` gzip).
  - Note: `Home.jsx` is bundled into the initial entry chunk rather than lazy-loaded, while its child sections fire overlapping catalog fetches on initial load.
- **Client `oxlint`**: `Found 2 warnings and 0 errors` (`325ms` across 78 files).
- **Caching Infrastructure**: No Redis server or client is installed; only `settings.controller.js` maintains an ad-hoc variable (`publicSettingsCache`) without singleflight coalescing, SWR, jitter, memory bounds, or delivery-zone invalidation hooks.

---

## 2. Database & Backend Hotspots

| ID | Impact | Location | Finding |
|---|---|---|---|
| **PERF-01** | **High** | `server/controllers/category.controller.js:10-24` | `GET /api/categories` executes `1` category query followed by `N` sequential/parallel `Product.countDocuments` queries (`N+1`) and has zero response caching. |
| **PERF-02** | **High** | `server/controllers/admin.controller.js:80-96` | `GET /api/admin/customers` loads all customer documents unbounded (no pagination) and executes `2*N` `Order.countDocuments` + `Rental.countDocuments` queries per customer. |
| **PERF-03** | **High** | `server/controllers/order.controller.js:23-66,93` | `createOrder` runs N+1 sequential `Product.findById` calls inside a `for...of` loop and loads `DeliveryZone.find({ is_active: true })` uncached on every checkout. |
| **PERF-04** | **High** | `server/controllers/ai.controller.js:574-587` | Every customer AI chat turn (`POST /api/ai/chat`) redundantly queries `SiteSettings`, `Product`, and `DeliveryZone` directly from MongoDB instead of reading a shared cached catalog context. |
| **PERF-05** | **High** | `server/controllers/settings.controller.js:6-83` | `publicSettingsCache` has no in-flight promise coalescing (**cache stampede vulnerability** under concurrency), no stale-while-revalidate window, and no TTL jitter. |
| **PERF-06** | **High** | `server/controllers/product.controller.js` | Hot catalog endpoints (`GET /api/products`, `GET /api/products/featured/list`, `GET /api/products/:slug`) have zero server caching, exposing MongoDB directly to repetitive storefront traffic spikes. |
| **PERF-07** | **High** | `server/models/*.js` | Missing critical compound/filter indexes:<br>- `Product`: lacks `{ is_active: 1, category: 1, available_for: 1, createdAt: -1 }`, `{ is_active: 1, is_featured: 1 }`, `{ is_active: 1, is_hot_deal: 1 }`<br>- `Order`: lacks `{ user: 1, createdAt: -1 }`, `{ order_status: 1, createdAt: -1 }`, `{ payment_status: 1, createdAt: -1 }`, unique sparse `{ razorpay_payment_id: 1 }`<br>- `Rental`: lacks `{ user: 1, createdAt: -1 }`, `{ status: 1, createdAt: -1 }`, `{ product: 1 }`<br>- `User`: lacks `{ role: 1, createdAt: -1 }`<br>- `Inquiry`, `BuybackRequest`, `GrievanceRequest`: lack `{ status: 1, createdAt: -1 }` |
| **PERF-08** | **Medium** | `server/controllers/*.js` | Unbounded `limit` parameter or absent pagination in `admin`, `grievance`, `newsletter`, `product`, `order`, `rental`, `payment`, `buyback`, `inquiry`, `demand`. |
| **PERF-09** | **Medium** | `server/middleware/securityMiddleware.js`, `rateLimiter.js` | In-memory IP tracker `Map`s can grow unbounded over long uptimes without max-size LRU eviction. |

---

## 3. Frontend Query & Rendering Hotspots

| ID | Impact | Location | Finding |
|---|---|---|---|
| **PERF-10** | **High** | `client/src/pages/Home.jsx` & home components | Rendering `Home` triggers **5+ redundant catalog/category HTTP requests** simultaneously across `EnterpriseCategoryShowcase` (`/categories` + `/products?limit=50`), `BestSellersSection` (up to 2 `/products` requests), `CompleteCollectionSection` (`/products?limit=12`), and `RentalCalculator` (`/products?available_for=rent&limit=30`). |
| **PERF-11** | **High** | `client/src/pages/admin/AdminProductForm.jsx:124` | Editing a product fetches `GET /products` (page 1, `limit=12`) and filters client-side instead of fetching by product ID/slug — breaking product editing when catalog count exceeds 12 and wasting bandwidth. |
| **PERF-12** | **Low** | `client/src/layouts/AdminLayout.jsx:33`, `client/src/pages/Signup.jsx:15` | `oxlint` warns on synchronous `setSidebarOpen(false)` inside `useEffect` and unused `MailCheck` import. |

---

## 4. Target Caching Architecture Summary

Because Redis is not present in the runtime or dependency stack, a dedicated, modular **in-memory bounded LRU + TTL + Singleflight + SWR** subsystem (`server/utils/cache.js`) will eliminate cache stampedes, DB N+1 pressure, and AI grounding latency while preserving immediate mutation consistency:

1. **Scoped Keys**: Versioned canonical keys (`v1:<namespace>:<canonicalParams>`) distinguishing public endpoints cleanly from private data.
2. **Singleflight Coalescing**: Concurrent callers requesting the same missing or expired key share a single active upstream loader promise (`50` concurrent requests -> `1` upstream query), always deleting the in-flight entry in `finally` so failed loads never wedge subsequent requests.
3. **SWR + TTL Jitter**: Serve fresh hits immediately, serve slightly stale hits while triggering non-blocking background refresh (guarded against thundering herd & background promise rejections), and randomize TTL expiry (`±10%`) to prevent synchronized expiration waves.
4. **Bounded Memory**: Strict `maxEntries` cap with LRU eviction and per-namespace stats (`hits`, `misses`, `coalesced`, `staleHits`, `errors`, `evictions`).
5. **Mutation-Driven Invalidation**: Explicit prefix invalidation (`catalog:`, `categories:`, `settings:`, `delivery:`, `ai:`) called automatically after product/category/order/rental/settings/delivery-zone writes.
