# 04 — Prioritized Security & Performance Remediation Plan

## Execution Order & Reversibility

- **Base Checkpoint Branch**: `security-audit-baseline` at commit `99955fd69d8b672e2d10044cd2313e864306a715`
- **Active Audit Branch**: `fix/security-performance-audit`
- Every logical phase below is independently verifiable and recorded in `AUDIT_REPORT/05_CHANGELOG.md`.

---

## Priority 1 — Critical Security Hardening

1. **CORS Allowlist & Proxy Trust (`server/server.js`)**
   - Configure `trust proxy` cleanly when deployed behind Render/Vercel proxies.
   - Remove fallback `callback(null, true)` in CORS; reject unknown origins (honoring configured `CLIENT_URL`, local dev ports in non-production, and `CORS_ALLOWED_ORIGINS` if supplied).
   - Enable explicit Helmet CSP directives (covering Cloudinary, Razorpay, Google Fonts, Google Maps embed, backend origins), HSTS, and Referrer-Policy.
   - Capture raw request bytes via `express.json({ limit: '2mb', verify: ... })` so `/api/payments/webhook` validates raw payload bytes.
2. **JWT Secret, Algorithm & Session Revocation (`server/middleware/auth.js`, `server/utils/generateToken.js`, `server/models/User.js`)**
   - Remove `'technova_fallback_secret_key'`; require `process.env.JWT_SECRET` safely (ephemeral secret allowed only under isolated test runtime when `NODE_ENV === 'test'`).
   - Pin `algorithm: 'HS256'` in `jwt.sign` and `algorithms: ['HS256']` in `jwt.verify`.
   - Embed `tokenVersion` on `User` and JWT payload; validate `tokenVersion` and `passwordChangedAt` in `protect`.
   - Enforce `is_blocked` consistently and reject unverified customer sessions from protected customer actions.
3. **Settings Access Control & Remittance Separation (`server/routes/settings.routes.js`, `server/controllers/settings.controller.js`, `client/src/pages/admin/AdminSettings.jsx`, `client/src/components/InvoiceModal.jsx`)**
   - Lock `/api/admin/settings` and update endpoints to `protect, adminOnly`.
   - Guard `GET /api/settings` with `optionalAuth`: return full settings + formatted `auditLogs` only when `req.user?.role === 'admin'`; otherwise return sanitized public settings (omitting `bank_details`, `signature_url`, `company_seal_url`).
   - Add `GET /api/settings/remittance` (`protect`) returning only `bank_details` for authenticated customers displaying PO invoice remittance instructions.
   - Normalize `auditLogs` projection (`action`, `changed_by_name`, `changed_fields`, `version_number`, `createdAt`) so `AdminSettings.jsx` renders accurately.
4. **Payment Integrity, Webhook Raw-Body HMAC & Anti-Replay (`server/controllers/order.controller.js`, `server/controllers/payment.controller.js`, `server/models/Order.js`)**
   - Require `RAZORPAY_WEBHOOK_SECRET` (no fallback to `RAZORPAY_KEY_SECRET`); validate HMAC-SHA256 over `req.rawBody` via `crypto.timingSafeEqual`.
   - Assert Razorpay payment amount (`=== Math.round(order.total * 100)`), `currency === 'INR'`, and valid status in both `/verify` and webhook handlers; fail closed if `razorpay.payments.fetch` fails in production.
   - Prevent duplicate confirmation & stock double-deduction via atomic conditional `Order.findOneAndUpdate({ _id, payment_status: { $ne: 'paid' } }, ...)` and unique sparse index on `Order.razorpay_payment_id`.
   - Remove `order_dev_...` Razorpay fallback in `NODE_ENV === 'production'`.
5. **Credential Removal (`README.md`, `server/seed/seedAdmin.js`, `server/tests/*.test.js`, `server/.env.example`)**
   - Replace hardcoded admin emails/passwords and keys with `process.env.*` lookups / placeholders; document exposed historical commits cleanly for owner key rotation.

---

## Priority 2 — High-Severity Security Fixes

6. **Auth Flow, OTP, Rate Limiters & Origin Hardening (`server/controllers/auth.controller.js`, `server/routes/auth.routes.js`, `server/middleware/securityMiddleware.js`, `server/middleware/rateLimiter.js`)**
   - Construct magic links solely from validated `CLIENT_URL` allowlist (never arbitrary `Origin`/`Referer`).
   - Hash pending registration password with `bcrypt` prior to saving `OtpToken.tempData`.
   - Fix `resendVerification` so it never injects `'TemporaryPassword123!'`.
   - Use `crypto.randomInt(100000, 1000000)` for OTP generation; remove fallback pepper.
   - Add attempt counters/lockouts on OTP verification & bounded LRU rate limiters on `/login`, `/verify-register-otp`, `/verify-reset-otp`, `/magic-verify`, and `/reset-password/:token`.
   - Bump `User.tokenVersion` on password change/reset.
7. **Atomic Stock Reservation & Rental State Lifecycle (`order.controller.js`, `rental.controller.js`, `Order.js`, `Rental.js`)**
   - Aggregate duplicate `product_id` lines before stock checks; replace check-then-`$inc` with atomic `Product.findOneAndUpdate({ _id, sale_stock: { $gte: qty }, is_active: true }, { $inc: { sale_stock: -qty } })` with compensation rollback on partial multi-item failure.
   - Apply atomic `$gte` stock reservation to rentals; fix `activeStates` to include `'overdue'` so `overdue -> returned` restores `rental_stock`.
   - Enforce per-user pending PO caps/rate limits to curb stock-reservation abuse.
   - Upgrade invoice/rental numbers beyond 4-digit random numbers (`crypto.randomBytes` hex suffix).
8. **Input Validation, ReDoS, Mass Assignment & Pagination (`server/middleware/validate.js` [NEW], all controllers)**
   - Escape all regex user queries (`escapeRegex`), reject oversized search/pagination parameters, enforce strict ObjectId checks before DB queries / `PaymentAuditLog` inserts, replace `{ ...req.body }` with explicit allowlists, validate URLs (`http:`/`https:`, trusted Maps embed origins), and fix `checkPincodeDelivery` field alignment (`cities`, `states`, `pincode_prefixes`, `delivery_charge`, `estimated_days`).
9. **Upload Validation (`server/middleware/upload.js`, `server/controllers/upload.controller.js`)**
   - Reject `image/svg+xml` and non-allowlisted MIME types; verify file buffer magic bytes (`JPEG`, `PNG`, `WebP`, `MP4`, `WebM`) before uploading to Cloudinary; validate Cloudinary `public_id` pattern on delete.
10. **Email HTML Escaping & AI Concierge Guardrails (`server/utils/sendEmail.js`, `server/controllers/ai.controller.js`)**
    - Escape all interpolated user strings in HTML emails (`escapeHtml`).
    - Enforce role/length limits on AI chat history, separate trusted catalog grounding from untrusted user turns, escape keyword regexes, and rate-limit `/api/ai/chat`.

---

## Priority 3 — Caching, Database Indexes & Performance Optimization

11. **Singleflight + SWR + Bounded LRU Cache (`server/utils/cache.js` [NEW])**
    - Implement bounded LRU map + TTL + jitter + singleflight promise deduplication (`withSWR` / `getOrLoad`) + prefix invalidation + failure recovery.
    - Integrate with public settings, delivery zones, categories (replacing N+1 counts with `$group`), product catalog (`featured`, list, detail by slug), and AI grounding context; invalidate on every relevant write.
12. **MongoDB Indexes & Aggregation Fixes (`server/models/*.js`, `admin.controller.js`, `order.controller.js`)**
    - Add compound indexes across `Product`, `Order`, `Rental`, `User`, `Inquiry`, `BuybackRequest`, `GrievanceRequest`.
    - Fix `GET /api/admin/customers` N+1 (`2*N` queries -> paginated `$group` aggregation over the requested page only).
    - Replace sequential `Product.findById` loop in `createOrder` with a single `Product.find({ _id: { $in: ids } })` batch query.

---

## Priority 4 — Frontend Hardening, Deduplication & Package Upgrades

13. **Frontend Fixes (`client/src/`)**:
    - Validate rendered external/media URLs in `imageHelper.js`, `ProductDetail.jsx`, `Footer.jsx`, `GrievanceRedressalPage.jsx`.
    - Fix `AdminSettings.jsx` (`/admin/settings` + audit table mapping) and `AdminProductForm.jsx` (direct product fetch by ID rather than page-1 `limit=12`).
    - Add lightweight client-side in-flight request deduplication (`api.js` / catalog helper) so `Home.jsx` sections share `/categories` and `/products` responses instead of firing 5+ parallel fetches.
    - Clean up `oxlint` warnings in `AdminLayout.jsx` and `Signup.jsx`.
14. **Dependency Upgrades (`server/package.json`)**:
    - Upgrade `nodemailer` (`<= 10.1.3` -> `>= 10.6.2`) and `multer` (`1.4.5-lts.2` -> `2.x`) + fix `minimatch` via `npm audit fix` (without `--force`) and verify `npm audit` cleanly.
