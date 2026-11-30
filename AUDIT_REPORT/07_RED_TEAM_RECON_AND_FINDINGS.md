# Red-Team Security Reconnaissance & Initial Findings Report

**Target**: InfinityHub B2B IT Hardware, Enterprise Rentals & Asset Management Platform  
**Repository State Evaluated**: Branch `main` at commit `43aac1e` (read-only analysis prior to remediation)  
**Assessment Methodology**: Authorized adversarial source, architecture, configuration, and business-logic review across frontend, Express API, database schemas, authentication, payments, file uploads, email dispatch, and AI integration.

---

## 1. Executive Reconnaissance Summary

Commit baseline `43aac1e` incorporates extensive prior hardening (documented in [06_FINAL_SECURITY_REPORT.md](file:///c:/Users/Mohd%20Zaid/Desktop/Pojects/MERN/infinityhub/AUDIT_REPORT/06_FINAL_SECURITY_REPORT.md)), including `HttpOnly` cookie session transport, atomic stock reservation helpers, strict `pickAllowedFields` whitelists, magic-byte file verification, raw-body Razorpay webhook verification, OTP hashing with server pepper, and prompt delimiters for Gemini AI.

An independent red-team reconnaissance across every route, controller, middleware, configuration file, and frontend component identified **8 concrete security and abuse-resilience gaps** remaining on `main`, led by **environment-gated fail-open checks (`NODE_ENV === 'production'`)** that silently weaken defenses whenever a cloud deployment runs without `NODE_ENV=production` explicitly set (as previously observed on Render `/api/health`).

| Severity | Count | Primary Categories |
| :--- | :---: | :--- |
| **Critical** | 0 | (Core auth/RBAC/webhook HMAC/atomic checkout controls held) |
| **High** | 1 | Environment-gated fail-open controls on payment verification, order gateway creation, CORS origins, secret validation, and error stack suppression |
| **Medium** | 5 | Missing Vercel static HTTP security headers/CSP; permissive headerless cookie CSRF exception + substring host match; unthrottled public POST forms triggering admin emails/DB inserts; missing pending unpaid rental quota + optional `shipping_address` delivery charge bypass; unsanitized Mixed objects (`Product.specs` / `SiteSettings` nested objects) and unnormalized catalog price cache keys |
| **Low** | 2 | Unvalidated `?redirect=` parameter in React auth flows + `window.open` missing `noopener,noreferrer`; hardcoded personal Gmail fallback, `Math.random()`, and Gemini API key prefix logging |
| **Informational** | 1 | Orphaned root prototype `index.html` + outstanding external secret rotation / Git history hygiene |

---

## 2. Complete Attack Surface Map

### Technology Stack Detected
- **Frontend**: React SPA with Vite (`client/`), Tailwind CSS, `axios` (`withCredentials: true`), React Router v6/v7 (`client/src/`). Hosted on Vercel (`vercel.json`, `client/vercel.json`) with `/api/:path*` same-origin rewrite to Render backend.
- **Backend**: Node.js + Express (`server/server.js`), Mongoose ODM + MongoDB (`server/models/`), JWT (`HS256`, cookie `technova_auth` + optional `Authorization: Bearer`), Helmet, CORS, bounded in-memory sliding-window IP rate limiters (`createIpRateLimiter`), bounded singleflight + SWR `appCache`.
- **Integrations**: Razorpay (`orders.create`, `payments.fetch`, raw-body webhooks), Cloudinary (`upload_stream`, `destroy`), Brevo REST API / SMTP (`nodemailer`) / Resend, Google Gemini API (`generateWithFallback`).

### Trust Boundaries & Entry Points
1. **Vercel CDN / Browser Shell**: Serves `client/dist/index.html` and proxies `/api/*` first-party requests to Render.
2. **Public Unauthenticated APIs**: `/api/products`, `/api/categories`, `/api/settings/public`, `/api/settings/delivery-zones*`, `/api/inquiries` (POST), `/api/buyback` (POST), `/api/grievance/submit` (POST), `/api/newsletter/subscribe` (POST), `/api/demand/log-search` (POST), `/api/ai/chat` (POST), `/api/auth/*` (OTP, magic link, login, logout, session).
3. **Cryptographic Webhook**: `POST /api/payments/webhook` (unauthenticated externally, authenticated via `x-razorpay-signature` HMAC over raw bytes).
4. **Customer Authenticated APIs**: `POST/GET /api/orders`, `POST/GET /api/rentals`, `POST /api/payments/verify`, `GET /api/settings/remittance`, `PUT /api/auth/profile`.
5. **Administrator Privilege Boundary**: `/api/admin/*`, `POST/PUT/DELETE` on products, categories, delivery zones, settings, `/api/upload/*`, `/api/payments/audit-logs`, `/api/ai/generate-description`, `/api/demand`.

---

## 3. Multi-Perspective Adversarial Evaluation

### A. Unauthenticated Attacker
- **What Holds**: Admin analytics/customers, settings mutations, payment audit logs, private `bank_details`/signatures (`getPublicSettings`), order IDs (`getOrderById`), and AI description generation properly return `401`. NoSQL regex searches escape user input (`escapeRegex`), and pagination clamps `limit`.
- **Weaknesses Found**:
  1. Unauthenticated callers can submit up to the global `/api` threshold (`400 req / 15m` per IP) to `POST /api/inquiries` (triggering `sendInquiryAdminAlert` emails to `ADMIN_EMAIL`), `POST /api/buyback`, `POST /api/grievance/submit`, `POST /api/newsletter/subscribe`, and `POST /api/demand/log-search` because none mount a route-specific `createIpRateLimiter`.
  2. Unnormalized `minPrice` and `maxPrice` parameters in `GET /api/products` enter `buildCacheKey` prior to numeric validation, allowing cache-key churn with arbitrary decimal or bracket-object query values.
  3. If Render runs without `NODE_ENV=production`, `errorHandler` leaks 500 stack traces and `DEV_LOCAL_ORIGINS` (`http://localhost:*`) remain active in CORS.

### B. Authenticated Ordinary Customer
- **What Holds**: `adminOnly` cleanly blocks admin endpoints (`403`); `verifyPayment`, `getOrderById`, and `getMyRentals` enforce ownership checks; order pricing, GST, and discounts are computed server-side from catalog DB records; sale stock uses atomic conditional `$gte` reservation (`reserveSaleStockAtomic`).
- **Weaknesses Found**:
  1. **Rental Fleet Inventory Exhaustion**: Unlike `createOrder` (which enforces `MAX_PENDING_PO_PER_USER = 10`), `createRental` immediately decrements `Product.rental_stock` (`reserveRentalStockAtomic`) with `payment_status: 'pending'` and imposes **no per-user pending unpaid lease limit**. One verified customer account can repeatedly create pending rental agreements until `rental_stock` reaches `0`.
  2. **Delivery Charge Omission**: In `createOrder`, zone calculation executes only when `shipping_address && typeof shipping_address === 'object'`. Sending omitted or non-object `shipping_address` without `delivery_zone_id` leaves `delivery_charges = 0` and persists empty shipping details.
  3. **Gateway Error Fail-Open Risk**: When `NODE_ENV !== 'production'`, gateway fetch/order creation failures in `payment.controller.js` (`verifyPayment`) and `order.controller.js` (`createOrder`) log a warning and proceed instead of returning `502`.

### C. Malicious Registered User / Browser Context (CSRF & Redirects)
- **Weaknesses Found**:
  1. `server/middleware/auth.js` (`isOriginAllowedForCookieMutation`) permits cookie-authenticated state-changing requests (`POST`, `PUT`, `PATCH`, `DELETE`) whenever both `Origin` and `Referer` headers are absent, without requiring an anti-CSRF custom request header (`X-Requested-With`).
  2. `getCookieAttributes` uses substring matching (`!proxyHost.includes(originHost)`) to evaluate cross-site cookie flags.
  3. `vercel.json` and `client/vercel.json` configure no HTTP security headers (`Content-Security-Policy`, `X-Frame-Options`, `X-Content-Type-Options`, `Referrer-Policy`, `Permissions-Policy`, `Strict-Transport-Security`), leaving the static SPA shell unprotected against clickjacking/framing.
  4. `Login.jsx` and `Signup.jsx` pass unsanitized `?redirect=` URL query parameters straight to React Router's `navigate(redirect)`. `RFQModal.jsx` and `AdminOrders.jsx` call `window.open(..., '_blank')` without `'noopener,noreferrer'`.

### D. Administrator Misuse / Input Integrity
- **What Holds**: Admin routes verify `role === 'admin'`, `tokenVersion`, and `passwordChangedAt`. Media uploads validate allowed MIME types plus binary magic-byte headers (`detectMediaSignature`), rejecting `.svg` / `.html` / `.xml` active content.
- **Weaknesses Found**:
  1. `Product.specs` (`Schema.Types.Mixed`) accepts arbitrary object structures, nested objects, oversized strings, and MongoDB key characters (`$` / `.`) in both `createProduct` and `updateProduct`.
  2. `updateSettings` validates URL fields but copies nested `grievance_officer`, `bank_details`, and `category_gst_rates` inputs without key filtering, string length caps, or array size bounds.

### E. AI Concierge Security (`ai.controller.js` & `gemini.js`)
- **Resilience Observed**: User message and conversation history are isolated inside `<untrusted_customer_message>` and `<untrusted_history>` tags with explicit prompt-injection guardrails, output contains no raw HTML execution sink (`react` JSX escaping), and `aiChatLimiter` restricts anonymous bursts (`30 req / 15m`).
- **Residual Leakage**: `server/config/gemini.js:37` logs the first 8 characters of configured API keys (`key.slice(0, 8)`) when model fallbacks occur.

### F. Infrastructure, Communications & Code Hygiene
- **Weaknesses Found**:
  1. `server/config/mailer.js:12,64` falls back to a hardcoded personal email (`zaidm1323@gmail.com`) and uses non-CSPRNG `Math.random()` at line 211 for `X-Entity-Ref-ID`.
  2. An unused prototype `index.html` ("Apex IT Solutions") remains at repository root loading unpinned CDN scripts (`cdn.tailwindcss.com`, `unpkg.com`).

---

## 4. Detailed Findings Catalog

### [RT-01] High — Environment-Gated Fail-Open Security & Payment Controls (`NODE_ENV === 'production'`)
- **Files & Lines**:
  - `server/controllers/payment.controller.js:282-296`
  - `server/controllers/order.controller.js:271-287`
  - `server/middleware/errorHandler.js:50-58`
  - `server/server.js:32-34`
  - `server/utils/origins.js:35-39`
- **Mechanism**: Controls rely strictly on `process.env.NODE_ENV === 'production'`. Earlier live telemetry from Render showed `environment: "development"`, meaning a missing or non-`'production'` `NODE_ENV` on Render causes gateway errors to fall through instead of returning `502`, exposes stack traces in `500` responses, keeps `http://localhost:*` in CORS allowlists, and bypasses eager boot validation of `JWT_SECRET`.
- **Impact**: Integrity bypass during transient gateway failures (when misconfigured), internal file/line disclosure in errors, expanded CORS/CSRF origin trust surface.
- **Planned Remediation**: Implement centralized runtime environment helpers treating non-`test` hosted environments (including `process.env.RENDER` or unset `NODE_ENV`) as production-hardened; always fail closed on payment gateway verification outside isolated tests (`NODE_ENV === 'test'`); never send stack traces unless explicitly running non-hosted local development.

### [RT-02] Medium — Missing Vercel Static Edge Security Headers & Frontend CSP
- **Files & Lines**: `vercel.json:1-16`, `client/vercel.json:1-12`
- **Mechanism**: Express Helmet headers do not apply to static HTML/JS/asset responses served directly from Vercel CDN. Neither Vercel configuration defines HTTP response headers.
- **Impact**: Missing clickjacking protection (`X-Frame-Options`, `CSP frame-ancestors 'none'`), missing `Strict-Transport-Security`, `X-Content-Type-Options: nosniff`, `Permissions-Policy`, and browser CSP enforcement on the frontend document.
- **Planned Remediation**: Add `headers` rules for `/(.*)` in both `vercel.json` and `client/vercel.json` allowing only `'self'`, Razorpay checkout/API hosts, Google Fonts, Google Maps embed frames, and Cloudinary/Unsplash image/media sources, plus full framing/sniffing/transport hardening.

### [RT-03] Medium — Headerless Cookie-Auth CSRF Exception & Substring Host Check
- **Files & Lines**: `server/middleware/auth.js:31-40,78-103`, `client/src/services/api.js:11-17`
- **Mechanism**: `isOriginAllowedForCookieMutation` returns `true` when `Origin` and `Referer` are both absent, and `getCookieAttributes` determines cross-site flag via `!proxyHost.includes(originHost)` substring check.
- **Impact**: Reduced defense-in-depth against state-changing CSRF in edge environments where referrer/origin headers are suppressed.
- **Planned Remediation**: Send `X-Requested-With: XMLHttpRequest` automatically via `client/src/services/api.js` (already whitelisted in CORS `allowedHeaders`), require either valid allowlisted `Origin`/`Referer` OR `X-Requested-With` custom header on cookie-authenticated mutations (and always block untrusted `Origin`/`Referer`), and enforce exact normalized hostname matching in `getCookieAttributes`.

### [RT-04] Medium — Public Form & Telemetry Endpoints Lack Route-Level Rate Limiting
- **Files & Lines**: `server/routes/inquiry.routes.js:12`, `server/routes/buyback.routes.js:11`, `server/routes/grievance.routes.js:8`, `server/routes/newsletter.routes.js:7`, `server/routes/demand.routes.js:13`, `server/routes/settings.routes.js:33`
- **Mechanism**: Public `POST` creation/subscription routes and pincode checks rely only on the global 400 req/15m `/api` limiter. `POST /api/inquiries` triggers outbound admin email alerts (`sendInquiryAdminAlert`).
- **Impact**: Automated flooding of MongoDB collections and admin notification mailboxes / Brevo email quota.
- **Planned Remediation**: Add bounded per-IP `createIpRateLimiter` middleware with sensible enterprise UX thresholds to each route.

### [RT-05] Medium — Missing Pending Unpaid Rental Quota & `shipping_address` Delivery Fee Bypass
- **Files & Lines**: `server/controllers/rental.controller.js:75-134`, `server/controllers/order.controller.js:131-178`
- **Mechanism**: `createRental` deducts `rental_stock` for unpaid agreements (`payment_status: 'pending'`) with no per-user limit on pending leases. `createOrder` skips zone calculation (`delivery_charges = 0`) if `shipping_address` is absent or not an object and no `delivery_zone_id` is passed.
- **Impact**: Denial of rental fleet availability by one verified account; ₹0 shipping charge calculation when omitting `shipping_address`.
- **Planned Remediation**: Enforce `MAX_PENDING_RENTALS_PER_USER` for non-admin accounts in `createRental` (`429`); require valid `shipping_address` city/state/pincode (or explicit active `delivery_zone_id`, otherwise match active default zone) in `createOrder`.

### [RT-06] Medium — Unsanitized Nested Objects (`Product.specs`, `SiteSettings`) & Raw Catalog Cache Keys
- **Files & Lines**: `server/controllers/product.controller.js:70-81,336,368-396`, `server/controllers/settings.controller.js:254-308`
- **Mechanism**: `getProducts` hashes raw `minPrice`/`maxPrice` values into `buildCacheKey` prior to numeric coercion; `createProduct`/`updateProduct` store unvalidated `specs` (`Mixed`); `updateSettings` copies `grievance_officer`, `bank_details`, and `category_gst_rates` sub-objects verbatim.
- **Impact**: Cache key inflation / LRU churn from crafted query params, persistence of arbitrary keys (`$`/`__proto__`) or oversized strings in Mixed/nested schemas.
- **Planned Remediation**: Normalize `minPrice`/`maxPrice` strictly before cache-key derivation and add recursive-safe key/length sanitizers for `Product.specs` and `SiteSettings` nested objects.

### [RT-07] Low — Unvalidated Client `?redirect=` Parameter & `window.open` Missing `noopener,noreferrer`
- **Files & Lines**: `client/src/pages/Login.jsx:58-60`, `client/src/pages/Signup.jsx:218-220`, `client/src/components/RFQModal.jsx:144`, `client/src/pages/admin/AdminOrders.jsx:174`
- **Mechanism**: Auth pages pass query param `redirect` directly to `navigate(redirect)`; WhatsApp handlers open `_blank` windows without window-feature isolation.
- **Impact**: Client-side open/protocol-relative redirect risk via forged links (`?redirect=//...`); defense-in-depth window opener hygiene gap.
- **Planned Remediation**: Validate internal redirect paths with a shared `getSafeRedirectPath` helper (allowing only single leading `/` relative paths without `//` or backslashes) and pass `'noopener,noreferrer'` to `window.open`.

### [RT-08] Low — Mailer Hardcoded Email / `Math.random()` & Gemini Key Prefix Logging
- **Files & Lines**: `server/config/mailer.js:12,64,211`, `server/config/gemini.js:37`
- **Mechanism**: Personal address `'zaidm1323@gmail.com'` acts as `DEFAULT_BREVO_SENDER`; SMTP `X-Entity-Ref-ID` uses `Math.random()`; Gemini error warnings print `key.slice(0, 8)`.
- **Impact**: Unintended personal email exposure in sender resolution, weak entropy in message reference IDs, partial API key metadata leaked to logs.
- **Planned Remediation**: Use neutral `noreply@demoinfotech.in` fallback, replace `Math.random()` with `crypto.randomUUID()`, and log key index rather than key prefix.

### [INFO-01] Informational — Orphaned Root `index.html` & Pending Secret Rotation Confirmation
- **Locations**: Root `index.html` (`1-1395`), historical credential cleanup noted in `AUDIT_REPORT/06_FINAL_SECURITY_REPORT.md`
- **Notes**: Root `index.html` is unreferenced by `package.json` or `vercel.json` (`client/` is built). External credential rotation (`ADMIN_PASSWORD`, `RAZORPAY_*`, `BREVO_API_KEY`, `GEMINI_API_KEY`, `MONGO_URI`) and Git history scrub remain owner-managed operational controls outside repository code.
