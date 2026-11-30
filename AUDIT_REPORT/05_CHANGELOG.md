# 05 — Security, Performance & Caching Audit Changelog

**Base Checkpoint Branch**: `security-audit-baseline` (`99955fd69d8b672e2d10044cd2313e864306a715`)  
**Audit Remediation Branch**: `fix/security-performance-audit`

---

## New Files Created

| File | Purpose |
|---|---|
| `AUDIT_REPORT/01_APPLICATION_ARCHITECTURE.md` | Full architecture, 16-model inventory, route map, third-party services & attack surface |
| `AUDIT_REPORT/02_SECURITY_FINDINGS.md` | Evidence-based defensive security audit report (Critical / High / Medium / Low) |
| `AUDIT_REPORT/03_PERFORMANCE_FINDINGS.md` | Database query, N+1, caching & frontend fetch audit report |
| `AUDIT_REPORT/04_REMEDIATION_PLAN.md` | Prioritized defensive fix blueprint and verification plan |
| `AUDIT_REPORT/05_CHANGELOG.md` | Complete per-file modification ledger |
| `AUDIT_REPORT/06_FINAL_SECURITY_REPORT.md` | Verification results, benchmark comparison, dependency audit & rollback steps |
| `server/utils/cache.js` | `BoundedTTLCache` (bounded LRU, jittered TTL, SWR, singleflight deduplication, failure cleanup, namespace invalidation) |
| `server/utils/origins.js` | Shared strict CORS origin allowlist & trusted frontend URL resolver (`getAllowedOrigins`, `getTrustedFrontendUrl`) |
| `server/utils/inventory.js` | Atomic `$gte` sale/rental stock reservation & compensation rollback helpers + cached `DeliveryZone` loader |
| `server/middleware/validate.js` | Shared ReDoS escaping (`escapeRegex`), strict ObjectId validation (`isValidObjectId`), bounded pagination (`parsePagination`), field allowlisting (`pickAllowedFields`), URL/Maps embed validators, and HTML escaping (`escapeHtml`) |
| `server/tests/cacheSingleflightAndPerf.test.js` | Node built-in test suite verifying 50-concurrent singleflight coalescing, transient failure recovery, SWR, timeouts, LRU eviction & mutation invalidation |
| `server/tests/securityDefensesAudit.test.js` | Isolated Express HTTP & controller test suite verifying CORS, Helmet CSP, JWT/tokenVersion revocation, RBAC/IDOR, raw-body webhooks, atomic stock concurrency, upload magic-bytes & input sanitization |

---

## Modified Files Summary (`63` tracked files modified on `fix/security-performance-audit`)

### Server Core, Middleware & Utilities
- `server/server.js`: Configured `trust proxy` (`1`), fail-fast `JWT_SECRET` check in production, strict CORS allowlist (removed permissive origin fallback), tuned Helmet CSP/Referrer-Policy headers, global `/api` IP rate limiter, rawBody byte capture for `/api/payments/webhook`, test-safe conditional boot (`NODE_ENV !== 'test'`), and removed `environment` (`NODE_ENV`) exposure from `GET /api/health`.
- `server/middleware/auth.js` & `server/utils/generateToken.js`: Removed `'technova_fallback_secret_key'`, enforced `HS256` algorithm pinning, embedded `tokenVersion` (`tv`), verified `tokenVersion` & `passwordChangedAt` in `protect`/`optionalAuth`, enforced `is_blocked` consistently (even on admin roles), blocked unverified customer access, and migrated session transport to `HttpOnly` `technova_auth` cookies (`setAuthCookie`, `clearAuthCookie`, cookie extraction alongside `Bearer` compatibility, and Origin/Referer CSRF validation on cookie-authenticated mutations).
- `server/middleware/securityMiddleware.js` & `server/middleware/rateLimiter.js`: Removed hardcoded fallback OTP pepper, switched `generateOtp()` to `crypto.randomInt(100000, 1000000)`, added constant-time `safeDigestEquals`, bounded IP tracker Maps (`maxTrackedIps`), relied on Express-resolved `req.ip`, and emitted `Retry-After`.
- `server/middleware/errorHandler.js`: Added clean `400`/`413` responses for malformed JSON, oversized payloads, and `MulterError`, hiding internal 500 messages in production.
- `server/middleware/upload.js`: Removed permissive `image/` & `video/` prefix wildcards (blocking `image/svg+xml`), added `detectMediaSignature` magic-byte & active markup payload validator, capped uploaded file count (`10`).
- `server/utils/sendEmail.js`: Applied `escapeHtml`, safe HTTP URL validation, and CR/LF subject stripping across all HTML email templates.
- `server/package.json` & `server/package-lock.json`: Upgraded `multer` to `^2.5.0`, `nodemailer` to `^10.6.2`, ran non-forcing `npm audit fix`, and registered `"test": "node --test tests/cacheSingleflightAndPerf.test.js tests/securityDefensesAudit.test.js"`.

### Server Models
- `server/models/User.js`: Added `tokenVersion`, `passwordChangedAt`, compound indexes `{ role: 1, createdAt: -1 }`, `{ is_blocked: 1, role: 1 }`, automatic `tokenVersion` increment on password update, and `$locals.passwordPreHashed` support to prevent double hashing.
- `server/models/Order.js`: Added `{ user: 1, createdAt: -1 }`, `{ order_status: 1, createdAt: -1 }`, `{ payment_status: 1, createdAt: -1 }`, unique partial index on `razorpay_payment_id`, and `crypto.randomBytes` high-entropy invoice numbers.
- `server/models/Rental.js`: Added `{ user: 1, createdAt: -1 }`, `{ status: 1, createdAt: -1 }`, `{ product: 1, status: 1 }`, and high-entropy agreement numbers.
- `server/models/Product.js`: Added compound filter/sort indexes `{ is_active, category, available_for, createdAt }`, `{ is_active, is_featured, createdAt }`, `{ is_active, is_hot_deal, createdAt }`, and `{ brand, is_active }`.
- `server/models/DeliveryZone.js`, `OtpToken.js`, `Inquiry.js`, `BuybackRequest.js`, `GrievanceRequest.js`, `PaymentAuditLog.js`, `SettingsAuditLog.js`: Added query/filter indexes cleanly matching actual schema fields.

### Server Routes & Controllers
- `server/routes/auth.routes.js` & `server/controllers/auth.controller.js`: Bound brute-force rate limiters to `/login`, `/verify-*`, `/magic-verify`, `/reset-password/:token`; locked `getFrontendUrl` to allowlisted origins; hashed pending signup password in `OtpToken.tempData`; eliminated `'TemporaryPassword123!'` in `resendVerification`; issued `HttpOnly` auth cookies on `login`, `verifyRegisterOtp`, and `magicVerify`; added `POST /api/auth/logout`; and added type guards against NoSQL operators + bounded failed OTP/magic attempts with timing-safe digest verification.
- `server/controllers/order.controller.js`, `payment.controller.js`, `rental.controller.js`, `order.routes.js`, `rental.routes.js`: Batched cart product queries (`$in`), aggregated duplicate cart items, replaced check-then-`$inc` with atomic `$gte` stock reservation/compensation, capped pending POs per user, disabled `order_dev_...` fallback in production, verified webhook HMAC over `req.rawBody` strictly against `RAZORPAY_WEBHOOK_SECRET`, verified gateway/webhook `amount` + `currency`, prevented stock double-deduction with shared `finalizeOnlinePaymentAtomic`, handled invalid `order_id` safely in `PaymentAuditLog`, and restored `rental_stock` on `overdue -> returned`.
- `server/routes/settings.routes.js` & `server/controllers/settings.controller.js`: Guarded `GET /api/admin/settings` strictly for admins, sanitized `GET /api/settings` for non-admin callers, added `protect`-gated `GET /api/settings/remittance`, normalized `auditLogs` shape (`action`, `changed_by_name`, `changed_fields`), validated image/Maps URLs, replaced naive cache with `appCache`, and aligned `checkPincodeDelivery` with `DeliveryZone.pincode_prefixes`.
- `server/routes/product.routes.js` & `server/controllers/product.controller.js`: Scoped singleflight/SWR caching (`products`, `product`, `featured`), escaped regex searches, eliminated `{ ...req.body }` spreads, added invalidation hooks, and allowed admins via `optionalAuth` to inspect inactive products cleanly by ID/slug.
- `server/controllers/category.controller.js` & `server/controllers/admin.controller.js`: Eliminated `N+1` category counts (`$group` aggregation + singleflight cache) and `2*N` customer counts (bounded pagination + filtered `$group` aggregations), and revoked customer `tokenVersion` when blocking accounts.
- `server/routes/ai.routes.js`, `ai.controller.js`, `upload.controller.js`, `buyback.controller.js`, `demand.controller.js`, `grievance.controller.js`, `inquiry.controller.js`, `newsletter.controller.js`: Added AI route rate limits, bounded/delimited AI prompts & cached grounding context, enforced magic-byte upload & safe `public_id` checks, bounded pagination, sanitized strings, and escaped regex searches.

### Credentials Cleanup & Frontend Hardening
- `README.md`, `server/seed/seedAdmin.js`, `server/.env.example`, `server/tests/{billingAndPaymentSecurityAudit,inventoryLifecycleRestoration,securityAndRoleAudit}.test.js`: Removed hardcoded admin passwords, personal email defaults, and test Razorpay key literals from tracked code/docs.
- `client/src/utils/imageHelper.js`, `BrandLogo.jsx`, `Footer.jsx`, `Contact.jsx`, `InvoiceModal.jsx`: Added `sanitizeSafeUrl` & `sanitizeMapsEmbedUrl` rendering checks; updated `InvoiceModal.jsx` to fetch PO remittance instructions via authenticated `/settings/remittance`.
- `client/src/services/api.js`, `client/src/context/AuthContext.jsx`, `SettingsContext.jsx`, `EnterpriseCategoryShowcase.jsx`, `BestSellersSection.jsx`, `CompleteCollectionSection.jsx`, `RentalCalculator.jsx`: Migrated session auth to `withCredentials: true` + `HttpOnly` cookies (removed `localStorage` JWT storage/reads, routed Vercel API requests same-origin through `/api`, replaced hardcoded `TemporaryPassword123!` in `AuthContext.resendVerification` with `/auth/resend-verification`, and added `POST /auth/logout` cookie clearing), plus `cachedGet` in-flight deduplication and automatic cache invalidation on mutations.
- `client/src/pages/admin/AdminSettings.jsx` & `AdminProductForm.jsx`: Fixed admin settings endpoints (`/admin/settings`), deduplicated mount load, and changed product edit fetch from page-1 `/products` to `/products/${id}`.
- `client/src/layouts/AdminLayout.jsx` & `client/src/pages/Signup.jsx`: Resolved remaining `oxlint` warnings cleanly.
