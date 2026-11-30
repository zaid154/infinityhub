# 02 — Comprehensive Security Audit Findings

> [!IMPORTANT]
> All findings below are strictly defensive, evidence-based root-cause analyses derived from direct repository inspection. No live secret values are printed, and no third-party or production systems were tested destructively.

---

## Findings Summary Table

| ID | Severity | Domain | Location | Summary |
|---|---|---|---|---|
| **SEC-01** | **Critical** | Infrastructure / CORS | `server/server.js:37-54` | Arbitrary origin reflection allowed (`callback(null, true)`) with `credentials: true` |
| **SEC-02** | **Critical** | Authentication / JWT | `server/middleware/auth.js:22-35`, `server/utils/generateToken.js:4-10` | Hardcoded fallback JWT secret `'technova_fallback_secret_key'`, unconstrained `jwt.verify` algorithm, missing token revocation checks (`tokenVersion`/`passwordChangedAt`) |
| **SEC-03** | **Critical** | Authorization / Data Exposure | `server/routes/settings.routes.js:21`, `server/server.js:80-81` | Unauthenticated `GET /api/settings` exposes `bank_details` (`account_number`, `ifsc_code`, `upi_id`), `signature_url`, and `company_seal_url` |
| **SEC-04** | **Critical** | Payments / Webhook | `server/server.js:57-58`, `server/controllers/payment.controller.js:154-297`, `server/controllers/order.controller.js:205-207`, `server/models/Order.js:87-90` | Webhook HMAC hashes re-serialized `JSON.stringify(req.body)` instead of raw bytes; falls back webhook secret to `RAZORPAY_KEY_SECRET`; ignores webhook amount/currency; `verifyPayment` silently swallows Razorpay `payments.fetch` errors; non-production `order_dev_...` fallback in `createOrder`; `razorpay_payment_id` not uniquely indexed |
| **SEC-05** | **Critical** | Secrets / Git Hygiene | `README.md:43-44,194`, `server/seed/seedAdmin.js`, 3 `server/tests/*.test.js`, Git history (`5515d1f`, `fa92444`, `397bdde`, `d2b5bd4`, `da5592c`, `bd0227f`, `463065e`) | Hardcoded admin credentials & test keys in tracked files and historical commits requiring immediate rotation |
| **SEC-06** | **High** | Authentication / Password Hygiene | `server/controllers/auth.controller.js:18-46,141-150,289-376,489-496,648-652`, `server/routes/auth.routes.js:33-44`, `server/middleware/securityMiddleware.js:89-97` | Dynamic `Origin`/`Referer` link construction; plaintext password stored in `OtpToken.tempData`; `resendVerification` injects static `'TemporaryPassword123!'`; weak `Math.random()` OTP & hardcoded fallback pepper; missing OTP attempt limits and missing rate limiters on login/verify/reset routes |
| **SEC-07** | **High** | Concurrency / Transactions | `server/controllers/order.controller.js:23-66,161-165`, `server/controllers/payment.controller.js:180-290`, `server/controllers/rental.controller.js:53-102,193-194` | Non-atomic check-then-`$inc` stock deduction allows negative inventory under concurrent requests; duplicate cart items bypass stock aggregation; webhook + `/verify` race can double-deduct stock; `overdue -> returned` rental transition fails to restore `rental_stock` |
| **SEC-08** | **High** | Database / Injection & Validation | `server/controllers/product.controller.js:31,250`, `server/controllers/order.controller.js:293`, `server/controllers/settings.controller.js:220-288`, `server/controllers/payment.controller.js:52` | Unescaped regex construction (ReDoS), raw `{ ...req.body }` mass assignment, invalid ObjectId insert into `PaymentAuditLog`, and unbounded pagination `limit` across controllers |
| **SEC-09** | **High** | File Upload & Stored XSS | `server/middleware/upload.js:19`, `server/controllers/upload.controller.js:67-72` | Accepts `image/svg+xml` via `image/` prefix and trusts client MIME header without magic-byte verification; deletes arbitrary unvalidated Cloudinary `public_id` values |
| **SEC-10** | **High** | XSS / HTML & URL Injection | `server/utils/sendEmail.js:63,156,261-266`, `client/src/utils/imageHelper.js`, `client/src/pages/ProductDetail.jsx`, `client/src/components/Footer.jsx` | Unescaped user input interpolated into email HTML templates; `website_url`, `logo_url`, `google_maps_embed_url`, and product media URLs rendered without safe scheme validation |
| **SEC-11** | **High** | Dependencies (`npm audit`) | `server/package-lock.json` (`nodemailer`, `multer`, `minimatch`) | `npm audit` reports 3 server vulnerabilities (1 High: `nodemailer <= 10.1.3`, 2 Moderate: `minimatch`/`nodemon`), plus deprecated `multer@1.4.5-lts.2` (1.x CVEs patched in 2.x) |
| **SEC-12** | **Medium** | Infrastructure & Rate Limiting | `server/server.js`, `server/middleware/securityMiddleware.js`, `server/middleware/rateLimiter.js` | Missing `trust proxy` setting, bare `helmet()` without tuned CSP/HSTS, spoofable forwarded IP headers, unbounded `Map` in IP rate limiter |
| **SEC-13** | **Medium** | AI Concierge Security | `server/controllers/ai.controller.js` | Missing rate limits on `/api/ai/chat`, unbounded prompt/history lengths, lack of strict trust boundaries separating system instructions from user messages |
| **SEC-14** | **Medium** | Functional / Security Bug | `server/controllers/settings.controller.js:107,330-365`, `client/src/pages/admin/AdminSettings.jsx:183,264` | `checkPincodeDelivery` queries nonexistent fields (`pincodes`, `city`, `shipping_charge`); `getSettings` returns `auditHistory` instead of `auditLogs` expected by `AdminSettings.jsx` |
| **SEC-15** | **Low** | Legacy Artifact / Static Hygiene | Root `index.html`, `client/.oxlintrc.json` | Unused root `index.html` references external CDN Tailwind/Lucide scripts; 2 `oxlint` warnings in `AdminLayout.jsx` and `Signup.jsx` |

---

## Detailed Domain Analysis

### A. Authentication Security
- **SEC-02 (`auth.js:22-35`, `generateToken.js:4-10`)**: If `JWT_SECRET` is omitted, both token signing and verification fall back to the static string `'technova_fallback_secret_key'`. `jwt.verify` omits `algorithms: ['HS256']`. Tokens remain valid after password changes or resets because `User` carries no `tokenVersion` / `passwordChangedAt` invalidation check. Moreover, `if (user.is_blocked && user.role !== 'admin')` and missing `email_verified` enforcement on protected customer endpoints weaken account lockouts.
- **SEC-06 (`auth.controller.js`, `auth.routes.js`, `securityMiddleware.js`)**:
  - `getFrontendUrl(req)` reflects `req.headers['origin']` or `req.headers['referer']` into verification email `magicLink` URLs, exposing token-in-link poisoning if an attacker triggers registration/reset with a forged header.
  - `sendRegisterOtp` temporarily stores the user's plaintext `password` inside `OtpToken.tempData` instead of a `bcrypt` hash.
  - `resendVerification` builds a synthetic request containing `password: 'TemporaryPassword123!'` and delegates to `sendRegisterOtp`.
  - `generateOtp()` (`securityMiddleware.js:97`) uses `Math.random()`, which is not cryptographically secure, and `hashWithPepper()` falls back to `'demoinfotech_pepper_secret_2026_x9k2'`.
  - `/login`, `/verify-register-otp`, `/verify-reset-otp`, `/magic-verify`, and `/reset-password/:token` lack route-level rate limiting, and OTP records lack bounded failed-attempt counters.

### B. Authorization, RBAC & IDOR
- **SEC-03 (`settings.routes.js:21`, `server.js:80-81`)**: Both `/api/settings` and `/api/admin/settings` mount `settingsRoutes`, where `GET /` has no `protect` or `adminOnly` middleware. Any unauthenticated client receives `bank_details` (`account_number`, `ifsc_code`, `upi_id`), `signature_url`, and `company_seal_url`.
- Verified existing protections (to preserve and strengthen): `/api/orders/:id` enforces admin or `order.user === req.user._id`; `/api/admin/*` and `/api/upload/*` require `protect` + `adminOnly`.

### C. API Security & Validation
- **SEC-01 (`server.js:37-54`)**: The custom CORS callback falls back to `callback(null, true)` on non-allowlisted origins while setting `credentials: true`.
- **SEC-08**: Missing `limit` upper caps across `product`, `order`, `rental`, `payment`, `buyback`, `inquiry`, `demand`, and completely unpaginated responses in `admin`, `grievance`, and `newsletter` list endpoints enable excessive data exposure and memory exhaustion.

### D. Database Security
- **SEC-08 (`product.controller.js:31,250`, `order.controller.js:293`, `settings.controller.js:220-288`)**:
  - `new RegExp('^' + brand + '$', 'i')` and `new RegExp(search.trim(), 'i')` construct regular expressions from unescaped user input (ReDoS).
  - `{ ...req.body }` spreads permit mass assignment on product and settings updates.
  - `payment.controller.js:52` inserts unvalidated `order_id` values directly into `PaymentAuditLog`.

### E. Payment, Coupon & Concurrency Security
- **SEC-04 & SEC-07**:
  - `server.js` invokes `express.json({ limit: '10mb' })` globally, discarding raw request bytes needed for exact Razorpay HMAC verification. `payment.controller.js:231` verifies `JSON.stringify(req.body)` and falls back to `RAZORPAY_KEY_SECRET` when `RAZORPAY_WEBHOOK_SECRET` is unset.
  - `handleRazorpayWebhook` does not assert `paymentEntity.amount === Math.round(order.total * 100)` or `currency === 'INR'`.
  - `verifyPayment` wraps `razorpay.payments.fetch` in a `catch (fetchErr)` block that logs and continues instead of failing closed.
  - `verifyPayment` and `handleRazorpayWebhook` mutate `payment_status` and decrement stock non-atomically without `razorpay_payment_id` unique indexing or atomic conditional `findOneAndUpdate`, allowing concurrent verification + webhook calls to deduct `sale_stock` twice.
  - `createOrder` (`order.controller.js:205-207`) falls back to fake `order_dev_...` IDs in any environment if Razorpay throws, and lacks duplicate-item aggregation + atomic `$gte` stock decrement.
  - `createRental` uses non-atomic `rental_stock` updates, and `updateRentalStatus` omits `'overdue'` from `activeStates`, leaking locked stock on `overdue -> returned`.
  - 4-digit invoice (`INV-YYYY-XXXX`) and rental (`RNT-YYYY-XXXX`) random numbers risk uniqueness collisions.

### F. Frontend, Upload, AI, Email & Secrets
- **SEC-09 (`upload.js:19`, `upload.controller.js:67-72`)**: `file.mimetype.startsWith('image/')` permits `image/svg+xml` (active XML/JS payload risk) and lacks magic-byte inspection. `deleteImage` lacks `public_id` format/folder validation.
- **SEC-10 (`sendEmail.js`, `imageHelper.js`, `Footer.jsx`, `ProductDetail.jsx`)**: Email HTML templates interpolate unescaped user values (`name`, `company_name`, etc.); frontend URLs lack protocol allowlists (`http:`/`https:`/safe embed host).
- **SEC-05 & Git History Remediation**:
  - Live admin credentials and Razorpay key ID are present in tracked files (`README.md:43-44,194`, `server/seed/seedAdmin.js`, and 3 `server/tests/*.test.js` files).
  - Git history commits `5515d1f`, `fa92444`, `397bdde`, `d2b5bd4`, `da5592c`, `bd0227f`, and `463065e` touched historical credentials.
  - **Action Required by Owner**: Immediately rotate the production/admin password, `JWT_SECRET`, Razorpay keys/webhook secret, SMTP/Brevo/Resend keys, Cloudinary API secret, and Gemini API key.
