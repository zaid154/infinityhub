# 01 — Application Architecture & Attack Surface

**Audit Baseline Commit**: `99955fd69d8b672e2d10044cd2313e864306a715` (`security-audit-baseline` branch)  
**Working Audit Branch**: `fix/security-performance-audit`

---

## 1. Detected Technology Stack

| Layer | Technology / Package | Version | Config / Entry |
|---|---|---|---|
| **Frontend Runtime / UI** | React, React Router DOM | `19.3.1`, `7.18.5` | `client/package.json`, `client/src/App.jsx` |
| **Build Tool / CSS / Motion** | Vite, `@tailwindcss/vite`, `framer-motion` | `8.3.8`, `4.3.5`, `14.14.0` | `client/vite.config.js` |
| **Frontend HTTP / SEO / UI** | `axios`, `react-helmet-async`, `react-hot-toast`, `lucide-react` | `1.21.1`, `3.1.0`, `2.6.1`, `1.75.0` | `client/src/services/api.js` |
| **Frontend Linting / Checks** | `oxlint`, custom brand check script | `1.94.0` | `client/.oxlintrc.json`, `client/scripts/check-brand.js` |
| **Backend Runtime / Web** | Node.js, Express (`type: "module"`) | Node `v26.13.1`, Express `4.22.3` | `server/server.js` |
| **Database & ODM** | MongoDB, Mongoose | Mongoose `8.24.10` | `server/config/db.js`, `server/models/*.js` |
| **Authentication / Crypto** | `jsonwebtoken`, `bcryptjs`, Node `crypto` | `9.0.3`, `3.0.3` | `server/middleware/auth.js`, `server/utils/generateToken.js` |
| **Security Middleware** | `helmet`, `cors`, custom IP rate limiter & disposable-email check | `8.3.0`, `2.8.6` | `server/server.js`, `server/middleware/securityMiddleware.js` |
| **Payments** | Razorpay SDK (`razorpay`) + Corporate PO Mode (`po`) | `2.9.8` | `server/config/razorpay.js`, `server/controllers/order.controller.js`, `server/controllers/payment.controller.js` |
| **File Upload / Media CDN** | `multer` + `cloudinary` | `1.4.5-lts.2` (1.x deprecated), `2.11.0` | `server/middleware/upload.js`, `server/controllers/upload.controller.js` |
| **Email / Notifications** | `nodemailer` + Brevo / Resend HTTP APIs | `nodemailer` `6.10.1` | `server/config/mailer.js`, `server/utils/sendEmail.js` |
| **Generative AI** | Google Gemini (`@google/generative-ai`) | `0.24.1` | `server/config/gemini.js`, `server/controllers/ai.controller.js` |
| **Caching Infrastructure** | In-memory naive JS cache in settings controller only (no Redis installed) | — | `server/controllers/settings.controller.js` |
| **Deployment / Proxy** | Vercel (`client/dist` + `/api/:path*` rewrite) -> Render backend (`infinityhub-u9yq.onrender.com`) | — | `vercel.json`, `client/vercel.json` |

---

## 2. Repository Architecture

Monorepo organized around `client/` (SPA) and `server/` (REST API), plus a legacy static HTML prototype at repository root:

- Root `package.json`: coordinates `dev:server`, `dev:client`, `seed`, and `build`.
- Root `index.html`: legacy static marketing page referencing Apex IT Solutions alongside CDN Tailwind/Lucide scripts.
- `client/`:
  - `src/context/`: `AuthContext.jsx`, `SettingsContext.jsx`, `CartContext.jsx`
  - `src/layouts/`: `MainLayout.jsx`, `AdminLayout.jsx`
  - `src/components/`: `ProtectedRoute.jsx`, `AdminRoute.jsx`, `Navbar.jsx`, `Footer.jsx`, `BestSellersSection.jsx`, `CompleteCollectionSection.jsx`, `EnterpriseCategoryShowcase.jsx`, `RentalCalculator.jsx`, `ChatbotWidget.jsx`, `InvoiceModal.jsx`, `RFQModal.jsx`
  - `src/pages/`: storefront (`Home`, `Products`, `ProductDetail`, `Cart`, `Contact`), auth (`Login`, `Signup`, `VerifyEmail`, `ForgotPassword`, `ResetPassword`), customer portal (`CustomerDashboard`, `MyOrders`, `MyRentals`, `MyProfile`), legal (`GrievanceRedressalPage`, compliance pages), and `admin/` console (`AdminDashboard`, `AdminProducts`, `AdminProductForm`, `AdminOrders`, `AdminRentals`, `AdminCustomers`, `AdminDeliveryZones`, `AdminDemand`, `AdminSettings`, etc.)
- `server/`:
  - `config/`: `db.js`, `cloudinary.js`, `gemini.js`, `mailer.js`, `razorpay.js`
  - `middleware/`: `auth.js`, `errorHandler.js`, `rateLimiter.js`, `securityMiddleware.js`, `upload.js`
  - `models/`: 16 Mongoose schemas
  - `routes/`: 15 Express routers
  - `controllers/`: 15 controller modules
  - `utils/`: `generateToken.js`, `sendEmail.js`
  - `seed/` & `scripts/`: `seedAdmin.js`, `ensureCustomer.js`, `syncSettings.js`, `syncDeliveryZones.js`, `seedVisualQaOrder.js`, `sanitizeCustomerDirectory.js`
  - `tests/`: 5 standalone Node integration scripts (`billingAndPaymentSecurityAudit.test.js`, `deepIndependentAudit.test.js`, `inventoryLifecycleRestoration.test.js`, `securityAndRoleAudit.test.js`, `statutorySettingsAndGrievance.test.js`)

---

## 3. Important Modules & Responsibilities

- **Auth & Token Lifecycle** (`server/controllers/auth.controller.js`, `server/middleware/auth.js`, `server/utils/generateToken.js`): Handles OTP registration (`send-register-otp`, `verify-register-otp`), 1-click magic-link verification (`magic-verify`), password resets (`send-reset-otp`, `verify-reset-otp`, `forgot-password`, `reset-password/:token`), login, `/me`, and `/profile`.
- **Catalog & Settings** (`product.controller.js`, `category.controller.js`, `settings.controller.js`): Product CRUD, slug/id lookup, category product counts, site branding/statutory settings, audit log versioning, and delivery zone lookups.
- **Commerce, Payments & Rentals** (`order.controller.js`, `payment.controller.js`, `rental.controller.js`): Server-computed cart pricing/GST/shipping, Razorpay order creation, client callback verification, Razorpay webhooks, Corporate PO invoices (`payment_method: 'po'`), stock reservation/restoration, and rental billing/status transitions.
- **Media Upload Pipeline** (`middleware/upload.js`, `upload.controller.js`): Admin-authenticated multipart buffer ingestion via Multer (`60MB` limit) streamed to Cloudinary.
- **AI Concierge & Demand Analytics** (`ai.controller.js`, `demand.controller.js`): Customer catalog concierge (`POST /api/ai/chat`) grounded on live settings, products, and delivery zones; logs unstocked/search demand (`POST /api/demand/log-search`); generates product copy for admins.

---

## 4. Database Structure (16 Mongoose Models)

| Model | Primary Relationships (`ref`) | Unique Fields & Existing Indexes |
|---|---|---|
| `User` | — | `email` (`unique: true`); `role` (`admin`/`customer`), `interest` (`rent`/`buy`/`both`/`buyback`), `company_size` |
| `OtpToken` | — | OTP verification & reset store (`purpose`: `register`/`reset`, `hashedOtp`/`hashedToken`, `tempData`) |
| `Product` | — | `slug` (`unique: true`); text index `{ title, brand, model, description }` (no compound filter/sort indexes) |
| `Category` | — | `name` (`unique: true`), `slug` (`unique: true`); `gst_rate` (`0/5/12/18/28`) |
| `Order` | `user -> User`, `items[].product -> Product`, `delivery_zone_id -> DeliveryZone` | `order_number` (`unique: true`); lacks unique sparse index on `razorpay_payment_id` and `{ user, createdAt }` compound indexes |
| `Rental` | `user -> User`, `product -> Product` | `rental_number` (`unique: true`); lacks `{ user, createdAt }`, `{ status, createdAt }`, `{ product }` indexes |
| `PaymentAuditLog` | `order_id -> Order`, `rental_id -> Rental`, `user_id -> User` | Status/gateway tracking (`razorpay`, `po_invoice`, `offline`, `internal`) |
| `SiteSettings` | Singleton document | Branding, contact, GST/statutory, Grievance Officer, `bank_details`, `signature_url`, `company_seal_url` |
| `SettingsAuditLog` | `modified_by -> User` | `user_email`, `previous_values`, `updated_values`, `version_number` |
| `DeliveryZone` | — | `cities`, `states`, `pincode_prefixes`, `delivery_charge`, `estimated_days`, `is_active` (no explicit indexes) |
| `BuybackRequest` | — | Device valuation submissions (`status`: `new`..`closed`) |
| `CustomerDemand` | `user -> User` | Indexes on `{ detected_brand, detected_model }`, `{ frequency: -1 }`, `{ last_queried_at: -1 }` |
| `EmailLog` | — | Provider & delivery diagnostics (`gmail_smtp`, `brevo_api`, `resend_api`) |
| `GrievanceRequest` | — | `ticket_number` (`unique: true`), DPDP/consumer categories & statuses |
| `Inquiry` | Optional `product_ref` | B2B RFQs (`bulk_purchase`, `rental`, `components`, `amc`, `buyback`, `other`) |
| `NewsletterSubscriber` | — | `email` (`unique: true`), `status` (`active`/`unsubscribed`) |

---

## 5. Authentication & Authorization Flow

- **Token Issuance**: `generateToken(id)` signs JWT using `HS256` (`process.env.JWT_SECRET || 'technova_fallback_secret_key'`).
- **Client Transport**: Stored under `localStorage` (`technova_token`) and sent via `Authorization: Bearer <token>`.
- **Server Verification** (`middleware/auth.js`):
  - `protect`: decodes token via `jwt.verify(token, secret)` without pinned `algorithms` or `tokenVersion` check; loads `User` (`select('-password')`); checks `if (user.is_blocked && user.role !== 'admin')`.
  - `adminOnly`: checks `req.user && req.user.role === 'admin'`.
  - `optionalAuth`: attaches `req.user` if Bearer token succeeds verification, ignores errors otherwise.

---

## 6. Complete API Endpoint Inventory

| Prefix | Method & Path | Auth Middleware | Controller Handler |
|---|---|---|---|
| `/api/health` | `GET /api/health` | Public | Inline health JSON |
| `/api/auth` | `POST /send-register-otp`, `POST /register` | `otpRateLimiter`, `checkDisposableEmail` | `sendRegisterOtp` / `register` |
| `/api/auth` | `POST /verify-register-otp`, `POST /magic-verify` | **Public (No rate limiter)** | `verifyRegisterOtp`, `magicVerify` |
| `/api/auth` | `POST /send-reset-otp`, `POST /forgot-password` | `otpRateLimiter` | `sendResetOtp` / `forgotPassword` |
| `/api/auth` | `POST /verify-reset-otp`, `POST /reset-password/:token` | **Public (No rate limiter)** | `verifyResetOtp`, `resetPassword` |
| `/api/auth` | `POST /login` | **Public (No rate limiter)** | `login` |
| `/api/auth` | `GET /verify-email/:token` | Public | `verifyEmail` |
| `/api/auth` | `POST /resend-verification` | `otpRateLimiter` | `resendVerification` |
| `/api/auth` | `GET /me`, `PUT /profile` | `protect` | `getMe`, `updateProfile` |
| `/api/products` | `GET /`, `GET /featured/list`, `GET /:slug` | Public | `getProducts`, `getFeaturedProducts`, `getProductBySlug` |
| `/api/products` | `POST /`, `PUT /:id`, `DELETE /:id` | `protect`, `adminOnly` | `createProduct`, `updateProduct`, `deleteProduct` |
| `/api/categories` | `GET /` | Public | `getCategories` |
| `/api/categories` | `POST /`, `PUT /:id`, `DELETE /:id` | `protect`, `adminOnly` | `createCategory`, `updateCategory`, `deleteCategory` |
| `/api/orders` | `POST /`, `GET /my-orders`, `GET /:id` | `protect` | `createOrder`, `getMyOrders`, `getOrderById` |
| `/api/orders` | `GET /`, `PUT /:id/status` | `protect`, `adminOnly` | `getAllOrdersAdmin`, `updateOrderStatus` |
| `/api/payments` | `POST /verify` | `protect` | `verifyPayment` |
| `/api/payments` | `POST /webhook` | Razorpay HMAC (currently parsed JSON) | `handleRazorpayWebhook` |
| `/api/payments` | `GET /audit-logs` | `protect`, `adminOnly` | `getPaymentAuditLogs` |
| `/api/rentals` | `POST /`, `GET /my-rentals` | `protect` | `createRental`, `getMyRentals` |
| `/api/rentals` | `GET /`, `PUT /:id/status` | `protect`, `adminOnly` | `getAllRentalsAdmin`, `updateRentalStatus` |
| `/api/upload` | `POST /images`, `POST /media`, `DELETE /images`, `DELETE /media` | `protect`, `adminOnly` (+ `upload.array`) | `uploadImages`, `deleteImage` |
| `/api/settings` & `/api/admin/settings` | `GET /public`, `GET /delivery-zones`, `GET /delivery-zones/check/:pincode` | Public | `getPublicSettings`, `getDeliveryZones`, `checkPincodeDelivery` |
| `/api/settings` & `/api/admin/settings` | `GET /` | **Public (Missing auth!)** | `getSettings` |
| `/api/settings` & `/api/admin/settings` | `PUT /`, `POST /revert`, `POST /delivery-zones`, `PUT /delivery-zones/:id`, `DELETE /delivery-zones/:id` | `protect`, `adminOnly` | Settings & DeliveryZone CRUD |
| `/api/admin` | `GET /analytics`, `GET /customers`, `PUT /customers/:id/block` | `protect`, `adminOnly` | `getDashboardAnalytics`, `getCustomers`, `toggleBlockCustomer` |
| `/api/ai` | `POST /chat` | `optionalAuth` | `chatWithAI` |
| `/api/ai` | `POST /generate-description` | `protect`, `adminOnly` | `generateProductDescription` |
| `/api/buyback` | `POST /` | Public | `createBuybackRequest` |
| `/api/buyback` | `GET /`, `PUT /:id` | `protect`, `adminOnly` | `getBuybackRequests`, `updateBuybackRequest` |
| `/api/demand` | `POST /log-search` | `optionalAuth` | `logSearchQuery` |
| `/api/demand` | `GET /`, `PUT /:id`, `DELETE /:id` | `protect`, `adminOnly` | Demand admin CRUD |
| `/api/grievance` | `POST /submit` | Public | `submitGrievance` |
| `/api/grievance` | `GET /` | `protect`, `adminOnly` | `getAdminGrievances` |
| `/api/inquiries` | `POST /` | Public | `createInquiry` |
| `/api/inquiries` | `GET /`, `PUT /:id`, `DELETE /:id` | `protect`, `adminOnly` | Inquiry CRUD |
| `/api/newsletter` | `POST /subscribe` | Public | `subscribeNewsletter` |
| `/api/newsletter` | `GET /subscribers` | `protect`, `adminOnly` | `getSubscribers` |

---

## 7. Third-Party Integrations & Sensitive Data Inventory

- **Third-Party Integrations**: MongoDB Atlas (`MONGO_URI`), Razorpay (`RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, `RAZORPAY_WEBHOOK_SECRET`), Cloudinary (`CLOUDINARY_*`), Google Gemini (`GEMINI_API_KEY`), SMTP / Brevo / Resend (`EMAIL_*`, `BREVO_API_KEY`, `RESEND_API_KEY`), Google Maps embed iframes.
- **Sensitive Data Inventory**:
  - Passwords (`bcryptjs` hash on `User`, currently plaintext inside `OtpToken.tempData` during registration).
  - OTP hashes, password-reset tokens, and JWT signing secrets.
  - Corporate `bank_details` (`account_number`, `ifsc_code`, `upi_id`), `signature_url`, `company_seal_url`.
  - PII: user names, emails, phones, billing/shipping GSTINs and addresses, grievance descriptions, buyback serials/contact info, payment transaction IDs.

---

## 8. Application Attack Surface Summary

1. **Public Internet-Exposed API** behind Render & Vercel rewrite (`server.js` permissive CORS, missing `trust proxy`, global rate limits absent, unauthenticated `GET /api/settings`).
2. **Authentication & OTP Endpoints** lacking brute-force throttles (`/login`, `/verify-register-otp`, `/verify-reset-otp`, `/magic-verify`, `/reset-password/:token`), using `Origin`/`Referer`-derived links and `Math.random()` OTPs.
3. **Payment & Inventory Mutation Paths** (`/api/orders`, `/api/payments/verify`, `/api/payments/webhook`, `/api/rentals`) exposed to signature/raw-body mismatches, concurrent stock race conditions, and duplicate webhook confirmation.
4. **Dynamic Query & Input Paths** (unescaped RegExp filters, `{ ...req.body }` spreads, unbounded `limit` parameters, Multer MIME acceptance including SVG, unescaped email HTML templates, unvalidated iframe/link URLs).
5. **Public Tracked Documentation & Scripts** containing live seed credentials and historical credential commits.
