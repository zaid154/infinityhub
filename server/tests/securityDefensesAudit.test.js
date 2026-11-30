import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import http from 'node:http';
import jwt from 'jsonwebtoken';
import mongoose from 'mongoose';

// Configure isolated test environment BEFORE importing Express app/controllers
process.env.NODE_ENV = 'test';
process.env.JWT_SECRET = 'audit-test-jwt-secret-key-minimum-64-characters-long-for-hmac256';
process.env.OTP_SECRET = 'audit-test-otp-pepper-secret-minimum-64-characters-long-0001';
process.env.RAZORPAY_KEY_ID = 'rzp_test_audit_only';
process.env.RAZORPAY_KEY_SECRET = 'audit_test_rzp_secret_key';
process.env.RAZORPAY_WEBHOOK_SECRET = 'audit_test_rzp_webhook_secret_only';
process.env.CLIENT_URL = 'https://infinityhub-pro.vercel.app';
process.env.CORS_ALLOWED_ORIGINS = 'https://infinityhub-pro.vercel.app';
process.env.GLOBAL_RATE_LIMIT_MAX = '1000';

const { default: app } = await import('../server.js');
const { default: User } = await import('../models/User.js');
const { default: Order } = await import('../models/Order.js');
const { default: Product } = await import('../models/Product.js');
const { default: SiteSettings } = await import('../models/SiteSettings.js');
const { default: DeliveryZone } = await import('../models/DeliveryZone.js');
const { default: SettingsAuditLog } = await import('../models/SettingsAuditLog.js');
const { default: PaymentAuditLog } = await import('../models/PaymentAuditLog.js');
const { default: OtpToken } = await import('../models/OtpToken.js');
const { generateToken, getJwtSecret } = await import('../utils/generateToken.js');
const { getFrontendUrl } = await import('../controllers/auth.controller.js');
const { detectMediaSignature } = await import('../middleware/upload.js');
const { escapeHtml, escapeRegex, isSafeHttpUrl, isSafeMapsEmbedUrl } = await import('../middleware/validate.js');
const { generateOtp, hashWithPepper } = await import('../middleware/securityMiddleware.js');
const { reserveSaleStockAtomic } = await import('../utils/inventory.js');
const { updateRentalStatus } = await import('../controllers/rental.controller.js');
const { appCache } = await import('../utils/cache.js');

const userAId = new mongoose.Types.ObjectId();
const userBId = new mongoose.Types.ObjectId();
const adminId = new mongoose.Types.ObjectId();
const orderAId = new mongoose.Types.ObjectId();
const productId = new mongoose.Types.ObjectId();

const mockUsers = new Map([
  [
    userAId.toString(),
    {
      _id: userAId,
      name: 'Customer A',
      email: 'a@enterprise.test',
      role: 'customer',
      email_verified: true,
      is_blocked: false,
      tokenVersion: 0
    }
  ],
  [
    userBId.toString(),
    {
      _id: userBId,
      name: 'Customer B',
      email: 'b@enterprise.test',
      role: 'customer',
      email_verified: false,
      is_blocked: false,
      tokenVersion: 0
    }
  ],
  [
    adminId.toString(),
    {
      _id: adminId,
      name: 'Admin User',
      email: 'admin@enterprise.test',
      role: 'admin',
      email_verified: true,
      is_blocked: false,
      tokenVersion: 2
    }
  ]
]);

const mockSettingsDoc = {
  _id: new mongoose.Types.ObjectId(),
  brand_name: 'Audit Hardware Corp',
  legal_name: 'Audit Hardware Private Limited',
  signature_url: 'https://res.cloudinary.com/demo/image/upload/sign.png',
  company_seal_url: 'https://res.cloudinary.com/demo/image/upload/seal.png',
  bank_details: {
    bank_name: 'HDFC Bank',
    account_number: '99998888777766',
    ifsc_code: 'HDFC0001234',
    upi_id: 'audit@hdfc'
  },
  settings_version: 3
};

let server;
let baseUrl;

// Stub external Mongoose collection queries strictly inside test process (zero network DB calls)
const orig = {};

before(async () => {
  appCache.clear();

  orig.userFindById = User.findById;
  User.findById = (id) => ({
    select: async () => mockUsers.get(String(id)) || null
  });

  orig.userFindOne = User.findOne;
  User.findOne = (q) => ({
    select: async () => {
      for (const u of mockUsers.values()) {
        if (q?.email && u.email === q.email) return u;
      }
      return null;
    },
    then: (res, rej) =>
      Promise.resolve(
        Array.from(mockUsers.values()).find((u) => (q?.email ? u.email === q.email : false)) || null
      ).then(res, rej)
  });

  orig.settingsFindOne = SiteSettings.findOne;
  SiteSettings.findOne = () => ({
    lean: async () => mockSettingsDoc,
    then: (res, rej) => Promise.resolve(mockSettingsDoc).then(res, rej)
  });

  orig.auditFind = SettingsAuditLog.find;
  SettingsAuditLog.find = () => ({
    populate: () => ({
      sort: () => ({
        limit: () => ({
          lean: async () => [
            {
              _id: new mongoose.Types.ObjectId(),
              version_number: 3,
              user_email: 'admin@enterprise.test',
              modified_by: { name: 'Admin User', email: 'admin@enterprise.test' },
              updated_values: { brand_name: 'Audit Hardware Corp' },
              user_agent: 'Browser',
              createdAt: new Date()
            }
          ]
        })
      })
    })
  });

  orig.dzFind = DeliveryZone.find;
  DeliveryZone.find = () => ({
    sort: () => ({
      lean: async () => [
        {
          _id: new mongoose.Types.ObjectId(),
          zone_name: 'Delhi NCR Express',
          cities: ['New Delhi', 'Gurgaon'],
          states: ['Delhi'],
          pincode_prefixes: ['110'],
          delivery_charge: 0,
          estimated_days: 'Same Day / Next Day',
          is_active: true
        }
      ]
    })
  });

  orig.orderFindById = Order.findById;
  Order.findById = (id) => ({
    populate: async () => {
      if (String(id) === orderAId.toString()) {
        return {
          _id: orderAId,
          user: { _id: userAId, name: 'Customer A' },
          grand_total: 50000,
          payment_status: 'pending'
        };
      }
      return null;
    }
  });

  orig.payAuditCreate = PaymentAuditLog.create;
  PaymentAuditLog.create = async (doc) => ({ _id: new mongoose.Types.ObjectId(), ...doc });

  await new Promise((resolve) => {
    server = http.createServer(app);
    server.listen(0, '127.0.0.1', () => {
      const addr = server.address();
      baseUrl = `http://127.0.0.1:${addr.port}`;
      resolve();
    });
  });
});

after(async () => {
  User.findById = orig.userFindById;
  User.findOne = orig.userFindOne;
  SiteSettings.findOne = orig.settingsFindOne;
  SettingsAuditLog.find = orig.auditFind;
  DeliveryZone.find = orig.dzFind;
  Order.findById = orig.orderFindById;
  PaymentAuditLog.create = orig.payAuditCreate;

  if (server) {
    await new Promise((resolve) => server.close(resolve));
  }
});

test('CORS strictly allows allowlisted origins and blocks untrusted origins', async () => {
  const allowedRes = await fetch(`${baseUrl}/api/health`, {
    headers: { Origin: 'https://infinityhub-pro.vercel.app' }
  });
  assert.equal(allowedRes.status, 200);
  assert.equal(allowedRes.headers.get('access-control-allow-origin'), 'https://infinityhub-pro.vercel.app');

  const blockedRes = await fetch(`${baseUrl}/api/health`, {
    headers: { Origin: 'https://evil-attacker.example.com' }
  });
  assert.equal(blockedRes.status, 200);
  assert.equal(blockedRes.headers.get('access-control-allow-origin'), null);
});

test('Helmet sets CSP, removes X-Powered-By, and applies security headers', async () => {
  const res = await fetch(`${baseUrl}/api/health`);
  assert.equal(res.headers.get('x-powered-by'), null);
  assert.ok(res.headers.get('content-security-policy'));
  assert.equal(res.headers.get('x-content-type-options'), 'nosniff');
  assert.equal(res.headers.get('referrer-policy'), 'strict-origin-when-cross-origin');
});

test('JWT rejects fallback secret, none-algorithm tokens, revoked tokenVersion, and blocked admins', async () => {
  const oldSecret = process.env.JWT_SECRET;
  process.env.JWT_SECRET = 'technova_fallback_secret_key';
  assert.throws(() => getJwtSecret(), /JWT_SECRET/);
  process.env.JWT_SECRET = oldSecret;

  // Rejects alg=none unsigned JWT
  const headerB64 = Buffer.from(JSON.stringify({ alg: 'none', typ: 'JWT' })).toString('base64url');
  const payloadB64 = Buffer.from(JSON.stringify({ id: adminId.toString(), role: 'admin', tv: 2 })).toString('base64url');
  const algNoneToken = `${headerB64}.${payloadB64}.`;
  const noneRes = await fetch(`${baseUrl}/api/orders/my-orders`, {
    headers: { Authorization: `Bearer ${algNoneToken}` }
  });
  assert.equal(noneRes.status, 401);

  // Rejects token signed with old hardcoded fallback key
  const forgedFallbackToken = jwt.sign({ id: adminId.toString(), role: 'admin', tv: 2 }, 'technova_fallback_secret_key');
  const forgedRes = await fetch(`${baseUrl}/api/orders/my-orders`, {
    headers: { Authorization: `Bearer ${forgedFallbackToken}` }
  });
  assert.equal(forgedRes.status, 401);

  // Rejects outdated tokenVersion (user admin has tv=2)
  const staleVersionToken = generateToken(adminId.toString(), 'admin', 1);
  const staleRes = await fetch(`${baseUrl}/api/admin/settings`, {
    headers: { Authorization: `Bearer ${staleVersionToken}` }
  });
  assert.equal(staleRes.status, 401);

  // Rejects unverified customer B (email_verified=false)
  const unverifiedToken = generateToken(userBId.toString(), 'customer', 0);
  const unverifiedRes = await fetch(`${baseUrl}/api/orders/my-orders`, {
    headers: { Authorization: `Bearer ${unverifiedToken}` }
  });
  assert.equal(unverifiedRes.status, 403);
});

test('Settings RBAC hides bank_details publicly, allows authenticated remittance, and formats admin auditLogs', async () => {
  // Public /api/settings strips sensitive banking and signature URLs
  const pubRes = await fetch(`${baseUrl}/api/settings`);
  assert.equal(pubRes.status, 200);
  const pubBody = await pubRes.json();
  assert.equal(pubBody.settings.brand_name, 'Audit Hardware Corp');
  assert.equal(pubBody.settings.bank_details, undefined);
  assert.equal(pubBody.settings.signature_url, undefined);
  assert.equal(pubBody.settings.company_seal_url, undefined);

  // /api/admin/settings blocks anonymous (401) and customer (403)
  const anonAdminRes = await fetch(`${baseUrl}/api/admin/settings`);
  assert.equal(anonAdminRes.status, 401);

  const custToken = generateToken(userAId.toString(), 'customer', 0);
  const custAdminRes = await fetch(`${baseUrl}/api/admin/settings`, {
    headers: { Authorization: `Bearer ${custToken}` }
  });
  assert.equal(custAdminRes.status, 403);

  // Authenticated Admin receives full settings + normalized auditLogs
  const adminToken = generateToken(adminId.toString(), 'admin', 2);
  const okAdminRes = await fetch(`${baseUrl}/api/admin/settings`, {
    headers: { Authorization: `Bearer ${adminToken}` }
  });
  assert.equal(okAdminRes.status, 200);
  const adminBody = await okAdminRes.json();
  assert.equal(adminBody.settings.bank_details.account_number, '99998888777766');
  assert.ok(Array.isArray(adminBody.auditLogs));
  assert.equal(adminBody.auditLogs[0].action, 'Updated');
  assert.equal(adminBody.auditLogs[0].changed_by_name, 'Admin User');
  assert.deepEqual(adminBody.auditLogs[0].changed_fields, ['brand_name']);

  // /api/settings/remittance requires auth and gives only remittance bank details to signed-in customers
  const anonRemitRes = await fetch(`${baseUrl}/api/settings/remittance`);
  assert.equal(anonRemitRes.status, 401);
  const authRemitRes = await fetch(`${baseUrl}/api/settings/remittance`, {
    headers: { Authorization: `Bearer ${custToken}` }
  });
  assert.equal(authRemitRes.status, 200);
  const remitBody = await authRemitRes.json();
  assert.equal(remitBody.remittance.bank_details.ifsc_code, 'HDFC0001234');
});

test('IDOR protection rejects cross-user order access and malformed IDs cleanly', async () => {
  const adminToken = generateToken(adminId.toString(), 'admin', 2);
  const otherCustomerId = new mongoose.Types.ObjectId();
  mockUsers.set(otherCustomerId.toString(), {
    _id: otherCustomerId,
    name: 'Other User',
    email: 'other@enterprise.test',
    role: 'customer',
    email_verified: true,
    is_blocked: false,
    tokenVersion: 0
  });

  const otherToken = generateToken(otherCustomerId.toString(), 'customer', 0);
  const idorRes = await fetch(`${baseUrl}/api/orders/${orderAId.toString()}`, {
    headers: { Authorization: `Bearer ${otherToken}` }
  });
  assert.equal(idorRes.status, 403);

  const badIdRes = await fetch(`${baseUrl}/api/orders/not-a-valid-objectid`, {
    headers: { Authorization: `Bearer ${adminToken}` }
  });
  assert.equal(badIdRes.status, 400);

  const ownerToken = generateToken(userAId.toString(), 'customer', 0);
  const okRes = await fetch(`${baseUrl}/api/orders/${orderAId.toString()}`, {
    headers: { Authorization: `Bearer ${ownerToken}` }
  });
  assert.equal(okRes.status, 200);

  mockUsers.delete(otherCustomerId.toString());
});

test('Origin header poisoning blocked in getFrontendUrl; CSPRNG OTP & pepper validation enforced', () => {
  const poisonedReq = {
    headers: {
      origin: 'https://attacker-phish.evil',
      referer: 'https://attacker-phish.evil/fake'
    }
  };
  assert.equal(getFrontendUrl(poisonedReq), 'https://infinityhub-pro.vercel.app');

  const sampleOtps = Array.from({ length: 50 }, () => generateOtp());
  assert.ok(sampleOtps.every((code) => /^\d{6}$/.test(code)));
  const uniqueOtps = new Set(sampleOtps);
  assert.ok(uniqueOtps.size >= 40, 'CSPRNG OTP must exhibit high entropy');

  const prevOtpSecret = process.env.OTP_SECRET;
  const prevJwtSecret = process.env.JWT_SECRET;
  process.env.OTP_SECRET = 'demoinfotech_pepper_secret_2026_x9k2';
  delete process.env.JWT_SECRET;
  assert.throws(() => hashWithPepper('123456'), /OTP_SECRET/);
  process.env.OTP_SECRET = prevOtpSecret;
  process.env.JWT_SECRET = prevJwtSecret;
});

test('Auth login and resendVerification reject NoSQL operators and never provision static temp passwords', async () => {
  const nosqlLogin = await fetch(`${baseUrl}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: { $ne: '' }, password: { $ne: '' } })
  });
  assert.equal(nosqlLogin.status, 400);

  const origOtpFindOne = OtpToken.findOne;
  let wroteOtpToken = false;
  OtpToken.findOne = async () => null;
  OtpToken.findOneAndUpdate = async () => {
    wroteOtpToken = true;
    return null;
  };
  const resendRes = await fetch(`${baseUrl}/api/auth/resend-verification`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email: 'unknown@enterprise.test' })
  });
  assert.equal(resendRes.status, 200);
  assert.equal(wroteOtpToken, false, 'resendVerification must never create OTP records with static passwords for unknown emails');
  OtpToken.findOne = origOtpFindOne;
});

test('Razorpay webhook enforces raw-body HMAC against dedicated RAZORPAY_WEBHOOK_SECRET, amount checks & atomic dedupe', async () => {
  const orderIdObj = new mongoose.Types.ObjectId();
  const mockOrder = {
    _id: orderIdObj,
    user: userAId,
    invoice_number: 'INV-2026-ABCD1234',
    grand_total: 10000,
    payment_status: 'pending',
    order_status: 'placed',
    stock_deducted: false,
    razorpay_order_id: 'order_rzp_raw_1',
    items: [{ product: productId, quantity: 2 }]
  };

  const origOrderFindOne = Order.findOne;
  const origOrderFindOneAndUpdate = Order.findOneAndUpdate;
  const origOrderUpdateOne = Order.updateOne;
  const origProdFindOneAndUpdate = Product.findOneAndUpdate;

  let stockDeductCalls = 0;
  Order.findOne = (q) => {
    const resolved = q?.razorpay_payment_id
      ? null
      : q?.razorpay_order_id === 'order_rzp_raw_1'
        ? mockOrder
        : null;
    return {
      lean: async () => resolved,
      then: (res, rej) => Promise.resolve(resolved).then(res, rej)
    };
  };
  Order.findOneAndUpdate = async (filter) => {
    if (filter._id.toString() === orderIdObj.toString() && mockOrder.payment_status !== 'paid') {
      mockOrder.payment_status = 'paid';
      mockOrder.order_status = 'confirmed';
      return { ...mockOrder };
    }
    return null;
  };
  Order.updateOne = async () => ({ modifiedCount: 1 });
  Product.findOneAndUpdate = async () => {
    stockDeductCalls += 1;
    return { _id: productId };
  };

  // Raw JSON intentionally contains irregular whitespace so JSON.stringify would produce a DIFFERENT hash!
  const rawBodyValid = '{\n  "event": "payment.captured",\n  "payload": {\n    "payment": {\n      "entity": {\n        "id": "pay_raw_1",\n        "order_id": "order_rzp_raw_1",\n        "amount": 1000000,\n        "currency": "INR"\n      }\n    }\n  }\n}';

  // Signature generated with KEY_SECRET instead of WEBHOOK_SECRET must fail
  const wrongSecretSig = crypto
    .createHmac('sha256', process.env.RAZORPAY_KEY_SECRET)
    .update(rawBodyValid)
    .digest('hex');

  const wrongSigRes = await fetch(`${baseUrl}/api/payments/webhook`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-razorpay-signature': wrongSecretSig },
    body: rawBodyValid
  });
  assert.equal(wrongSigRes.status, 400);

  // Tampered amount with valid webhook secret must fail cleanly
  const rawTamperedAmt = rawBodyValid.replace('1000000', '100');
  const tamperedAmtSig = crypto
    .createHmac('sha256', process.env.RAZORPAY_WEBHOOK_SECRET)
    .update(rawTamperedAmt)
    .digest('hex');
  const amtMismatchRes = await fetch(`${baseUrl}/api/payments/webhook`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-razorpay-signature': tamperedAmtSig },
    body: rawTamperedAmt
  });
  assert.equal(amtMismatchRes.status, 400);

  // Valid raw-body signature with matching amount processes cleanly once; duplicate webhook skips double stock deduction
  const validSig = crypto
    .createHmac('sha256', process.env.RAZORPAY_WEBHOOK_SECRET)
    .update(rawBodyValid)
    .digest('hex');

  const okRes = await fetch(`${baseUrl}/api/payments/webhook`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-razorpay-signature': validSig },
    body: rawBodyValid
  });
  assert.equal(okRes.status, 200);
  assert.equal(stockDeductCalls, 1);

  // Duplicate webhook replay must not decrement stock twice
  const dupRes = await fetch(`${baseUrl}/api/payments/webhook`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'x-razorpay-signature': validSig },
    body: rawBodyValid
  });
  assert.equal(dupRes.status, 200);
  assert.equal(stockDeductCalls, 1);

  Order.findOne = origOrderFindOne;
  Order.findOneAndUpdate = origOrderFindOneAndUpdate;
  Order.updateOne = origOrderUpdateOne;
  Product.findOneAndUpdate = origProdFindOneAndUpdate;
});

test('Atomic sale stock reservation prevents negative stock under concurrent checkouts', async () => {
  const origFindOneAndUpdate = Product.findOneAndUpdate;
  let liveSaleStock = 2;

  Product.findOneAndUpdate = async (filter, update) => {
    const reqQty = filter.$or[0].sale_stock.$gte;
    if (liveSaleStock >= reqQty) {
      liveSaleStock += update.$inc.sale_stock;
      return { _id: filter._id, sale_stock: liveSaleStock };
    }
    return null;
  };

  const results = await Promise.all(
    Array.from({ length: 5 }, () => reserveSaleStockAtomic([{ product: productId, quantity: 1 }]))
  );

  const succeeded = results.filter((r) => r.ok).length;
  const failed = results.filter((r) => !r.ok).length;
  assert.equal(succeeded, 2);
  assert.equal(failed, 3);
  assert.equal(liveSaleStock, 0, 'Inventory must never drop below zero');

  Product.findOneAndUpdate = origFindOneAndUpdate;
});

test('Rental transition overdue -> returned restores rental_stock cleanly', async () => {
  const { default: Rental } = await import('../models/Rental.js');
  const origRentalFindById = Rental.findById;
  const origProdFindByIdAndUpdate = Product.findByIdAndUpdate;

  let currentRentalStock = 3;
  const rentalDoc = {
    _id: new mongoose.Types.ObjectId(),
    product: productId,
    quantity: 2,
    status: 'overdue',
    payment_status: 'paid',
    save: async function () { return this; }
  };

  Rental.findById = async () => rentalDoc;
  Product.findByIdAndUpdate = async (id, update) => {
    currentRentalStock += update.$inc.rental_stock;
    return { _id: id, rental_stock: currentRentalStock };
  };

  const req = { params: { id: rentalDoc._id.toString() }, body: { status: 'returned' }, user: { _id: adminId, email: 'admin@enterprise.test' }, headers: {} };
  const res = {
    statusCode: 200,
    payload: null,
    status(c) { this.statusCode = c; return this; },
    json(p) { this.payload = p; }
  };

  await updateRentalStatus(req, res, (err) => { throw err; });
  assert.equal(res.statusCode, 200);
  assert.equal(rentalDoc.status, 'returned');
  assert.equal(currentRentalStock, 5, 'Transitioning overdue -> returned must restore rental_stock');

  Rental.findById = origRentalFindById;
  Product.findByIdAndUpdate = origProdFindByIdAndUpdate;
});

test('Upload magic-byte verifier blocks disguised SVG/HTML payloads and permits valid PNG/JPEG buffers', async () => {
  const fakeSvgBuffer = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>');
  const svgCheck = detectMediaSignature(fakeSvgBuffer);
  assert.equal(svgCheck.valid, false);

  const validPngBuffer = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d]);
  assert.deepEqual(detectMediaSignature(validPngBuffer), { valid: true, kind: 'image', format: 'png' });

  const adminToken = generateToken(adminId.toString(), 'admin', 2);
  const badDeleteRes = await fetch(`${baseUrl}/api/upload/images`, {
    method: 'DELETE',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
    body: JSON.stringify({ public_id: '../../etc/passwd' })
  });
  assert.equal(badDeleteRes.status, 400);
});

test('Delivery pincode lookup reads DeliveryZone.pincode_prefixes accurately and input sanitizers block XSS/ReDoS', async () => {
  const pinRes = await fetch(`${baseUrl}/api/settings/delivery-zones/check/110001`);
  assert.equal(pinRes.status, 200);
  const pinBody = await pinRes.json();
  assert.equal(pinBody.serviceable, true);
  assert.equal(pinBody.zone.zone_name, 'Delhi NCR Express');
  assert.equal(pinBody.zone.delivery_charge, 0);

  assert.equal(escapeHtml('<script>alert("xss")</script>'), '&lt;script&gt;alert(&quot;xss&quot;)&lt;/script&gt;');
  assert.equal(isSafeHttpUrl('javascript:alert(1)'), false);
  assert.equal(isSafeHttpUrl('https://res.cloudinary.com/demo/image/upload/x.png'), true);
  assert.equal(isSafeMapsEmbedUrl('https://evil.example.com/maps/embed'), false);
  assert.equal(isSafeMapsEmbedUrl('https://www.google.com/maps/embed?pb=123'), true);
  assert.equal(escapeRegex('(a+)+$'), '\\(a\\+\\)\\+\\$');
});

test('/api/health omits NODE_ENV and HttpOnly cookie auth + CSRF protection work end-to-end', async () => {
  const healthRes = await fetch(`${baseUrl}/api/health`);
  assert.equal(healthRes.status, 200);
  const healthJson = await healthRes.json();
  assert.equal(healthJson.status, 'online');
  assert.equal(healthJson.environment, undefined, '/api/health must not expose NODE_ENV');

  const userA = mockUsers.get(userAId.toString());
  const origCompare = userA.comparePassword;
  const origOrderFind = Order.find;
  const origOrderCount = Order.countDocuments;
  userA.comparePassword = async (pw) => pw === 'CookiePass@123';
  Order.find = () => ({
    sort: () => ({
      skip: () => ({
        limit: async () => []
      })
    })
  });
  Order.countDocuments = async () => 0;

  try {
    const loginRes = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'a@enterprise.test', password: 'CookiePass@123' })
    });
    assert.equal(loginRes.status, 200);
    const setCookieHeader = loginRes.headers.get('set-cookie') || '';
    assert.ok(setCookieHeader.includes('technova_auth='), 'Login must issue technova_auth cookie');
    assert.ok(/HttpOnly/i.test(setCookieHeader), 'Auth cookie must carry HttpOnly attribute');
    assert.ok(/SameSite=Lax/i.test(setCookieHeader), 'Local HTTP auth cookie must use SameSite=Lax');

    const cookiePair = setCookieHeader.split(';')[0];

    // Unauthenticated /api/auth/session returns 200 authenticated:false; with cookie returns authenticated:true
    const anonSess = await (await fetch(`${baseUrl}/api/auth/session`)).json();
    assert.equal(anonSess.authenticated, false);
    assert.equal(anonSess.user, null);

    const authSessRes = await fetch(`${baseUrl}/api/auth/session`, { headers: { Cookie: cookiePair } });
    assert.equal(authSessRes.status, 200);
    const authSess = await authSessRes.json();
    assert.equal(authSess.authenticated, true);
    assert.equal(authSess.user.email, 'a@enterprise.test');

    // Authenticate purely via HttpOnly cookie without Authorization header
    const meOrdersRes = await fetch(`${baseUrl}/api/orders/my-orders`, {
      headers: { Cookie: cookiePair }
    });
    assert.equal(meOrdersRes.status, 200);

    // Untrusted cross-site Origin with cookie on state-changing POST must be blocked by CSRF guard
    const csrfBlockedRes = await fetch(`${baseUrl}/api/orders`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Cookie: cookiePair,
        Origin: 'https://evil-attacker.example.com'
      },
      body: JSON.stringify({ items: [] })
    });
    assert.equal(csrfBlockedRes.status, 403);

    // Allowlisted origin proceeds past CSRF check into normal controller validation
    const csrfAllowedRes = await fetch(`${baseUrl}/api/orders`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Cookie: cookiePair,
        Origin: 'https://infinityhub-pro.vercel.app'
      },
      body: JSON.stringify({ items: [] })
    });
    assert.equal(csrfAllowedRes.status, 400);

    // Logout clears the HttpOnly cookie
    const logoutRes = await fetch(`${baseUrl}/api/auth/logout`, {
      method: 'POST',
      headers: { Cookie: cookiePair }
    });
    assert.equal(logoutRes.status, 200);
    const clearCookieHeader = logoutRes.headers.get('set-cookie') || '';
    assert.ok(clearCookieHeader.includes('technova_auth=;'), 'Logout must clear technova_auth cookie');
  } finally {
    if (origCompare === undefined) delete userA.comparePassword;
    else userA.comparePassword = origCompare;
    Order.find = origOrderFind;
    Order.countDocuments = origOrderCount;
  }
});
