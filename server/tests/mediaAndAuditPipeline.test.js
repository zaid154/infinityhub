import test, { before, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { PassThrough } from 'node:stream';
import mongoose from 'mongoose';

process.env.NODE_ENV = 'test';
process.env.JWT_SECRET = 'media-audit-test-jwt-secret-key-minimum-64-characters-long-001';
process.env.OTP_SECRET = 'media-audit-test-otp-pepper-secret-minimum-64-characters-002';
process.env.CLOUDINARY_CLOUD_NAME = 'demo-cloud-test';
process.env.CLOUDINARY_API_KEY = '123456789012345';
process.env.CLOUDINARY_API_SECRET = 'super_secret_cloudinary_test_key_never_expose';
process.env.CLOUDINARY_FOLDER = 'test-hardware-folder';
process.env.CLIENT_URL = 'https://infinityhub-pro.vercel.app';
process.env.CORS_ALLOWED_ORIGINS = 'https://infinityhub-pro.vercel.app';
process.env.GLOBAL_RATE_LIMIT_MAX = '1000';

const { default: app } = await import('../server.js');
const { default: cloudinary } = await import('../config/cloudinary.js');
const { default: User } = await import('../models/User.js');
const { default: Product } = await import('../models/Product.js');
const { default: Category } = await import('../models/Category.js');
const { default: AuthAuditLog } = await import('../models/AuthAuditLog.js');
const { default: AdminAuditLog } = await import('../models/AdminAuditLog.js');
const { default: EmailLog } = await import('../models/EmailLog.js');
const { generateToken } = await import('../utils/generateToken.js');
const {
  cleanupOrphanedProductMedia,
  extractCloudinaryPublicId,
  isCloudinaryUrl,
  normalizePublicId
} = await import('../utils/cloudinaryMedia.js');
const {
  getPrimaryCoverMedia,
  getSafeImageUrl,
  getVideoPosterUrl,
  optimizeCloudinaryUrl
} = await import('../../client/src/utils/imageHelper.js');

const adminId = new mongoose.Types.ObjectId();
const customerId = new mongoose.Types.ObjectId();

const mockUsers = new Map([
  [
    adminId.toString(),
    {
      _id: adminId,
      name: 'Audit Admin',
      email: 'admin@audit.test',
      role: 'admin',
      email_verified: true,
      is_blocked: false,
      tokenVersion: 1
    }
  ],
  [
    customerId.toString(),
    {
      _id: customerId,
      name: 'Regular Customer',
      email: 'buyer@audit.test',
      role: 'customer',
      email_verified: true,
      is_blocked: false,
      tokenVersion: 1
    }
  ]
]);

const origUserFindById = User.findById;
const origUserFindOne = User.findOne;
let server;
let baseUrl = '';

before(async () => {
  cloudinary.config({
    cloud_name: process.env.CLOUDINARY_CLOUD_NAME,
    api_key: process.env.CLOUDINARY_API_KEY,
    api_secret: process.env.CLOUDINARY_API_SECRET,
    secure: true
  });

  User.findById = (id) => {
    const key = String(id);
    const select = () => Promise.resolve(mockUsers.get(key) || null);
    return {
      select,
      then: (res, rej) => select().then(res, rej)
    };
  };

  server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const addr = server.address();
  baseUrl = `http://127.0.0.1:${addr.port}`;
});

after(async () => {
  User.findById = origUserFindById;
  User.findOne = origUserFindOne;
  await new Promise((resolve) => server.close(resolve));
});

test('Cloudinary URL & public_id extractors reject traversal and non-Cloudinary sample URLs', () => {
  assert.equal(
    isCloudinaryUrl('https://res.cloudinary.com/uvxhwkuo/image/upload/v1796119451/technova-hardware/catalog/seed-ram.webp'),
    true
  );
  assert.equal(isCloudinaryUrl('https://images.unsplash.com/photo-123.jpg'), false);
  assert.equal(isCloudinaryUrl('/products/sample.png'), false);

  assert.equal(
    extractCloudinaryPublicId('https://res.cloudinary.com/uvxhwkuo/image/upload/v1796119451/technova-hardware/catalog/seed-ram.webp'),
    'technova-hardware/catalog/seed-ram'
  );
  assert.equal(
    extractCloudinaryPublicId('https://res.cloudinary.com/uvxhwkuo/video/upload/w_960,c_limit/v170000/technova-hardware/demo.mp4'),
    'technova-hardware/demo'
  );
  assert.equal(normalizePublicId('../../etc/passwd'), '');
});

test('Client imageHelper optimizes raw Cloudinary URLs, derives WebP video posters, and respects #1 Cover video selection', () => {
  const rawImg = 'https://res.cloudinary.com/uvxhwkuo/image/upload/v1796119451/technova-hardware/catalog/seed-ram.webp';
  const cardImg = optimizeCloudinaryUrl(rawImg, { width: 600, resourceType: 'image' });
  assert.equal(
    cardImg,
    'https://res.cloudinary.com/uvxhwkuo/image/upload/f_auto,q_auto,w_600,c_limit/v1796119451/technova-hardware/catalog/seed-ram.webp'
  );

  // Should not double-transform already optimized URLs
  assert.equal(optimizeCloudinaryUrl(cardImg, { width: 600, resourceType: 'image' }), cardImg);

  const rawVid = 'https://res.cloudinary.com/uvxhwkuo/video/upload/v1796119999/technova-hardware/demo-clip.mp4';
  assert.equal(
    getVideoPosterUrl(rawVid, 800),
    'https://res.cloudinary.com/uvxhwkuo/video/upload/so_0,f_webp,q_auto,w_800,c_limit/v1796119999/technova-hardware/demo-clip.webp'
  );

  // When Position #1 is a video, getPrimaryCoverMedia returns the cover video (with WebP poster),
  // and getSafeImageUrl returns the Cover #1 WebP poster frame instead of overriding with #2
  const mixedProduct = {
    images: [
      { url: rawVid, public_id: 'technova-hardware/demo-clip', resource_type: 'video' },
      { url: rawImg, public_id: 'technova-hardware/catalog/seed-ram', resource_type: 'image' }
    ]
  };
  const coverMedia = getPrimaryCoverMedia(mixedProduct, { width: 600 });
  assert.equal(coverMedia.type, 'video');
  assert.equal(coverMedia.poster, getVideoPosterUrl(rawVid, 600));
  assert.equal(getSafeImageUrl(mixedProduct, { width: 600 }), getVideoPosterUrl(rawVid, 600));

  // When Position #1 is a photo, getPrimaryCoverMedia returns optimized photo
  const photoFirstProduct = {
    images: [
      { url: rawImg, public_id: 'technova-hardware/catalog/seed-ram', resource_type: 'image' },
      { url: rawVid, public_id: 'technova-hardware/demo-clip', resource_type: 'video' }
    ]
  };
  assert.equal(getPrimaryCoverMedia(photoFirstProduct, { width: 600 }).type, 'image');
  assert.equal(getPrimaryCoverMedia(photoFirstProduct, { width: 600 }).url, cardImg);
});

test('Upload endpoint converts images to WebP incoming transform & /signature enforces Admin RBAC', async () => {
  const adminToken = generateToken(adminId.toString(), 'admin', 1);
  const customerToken = generateToken(customerId.toString(), 'customer', 1);

  // Customer forbidden on /api/upload/signature
  const custSigRes = await fetch(`${baseUrl}/api/upload/signature`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${customerToken}` },
    body: JSON.stringify({ resource_type: 'video', fileSize: 1024 * 1024 })
  });
  assert.equal(custSigRes.status, 403);

  // Admin gets valid signature without secret exposure
  const adminSigRes = await fetch(`${baseUrl}/api/upload/signature`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
    body: JSON.stringify({ resource_type: 'video', fileSize: 10 * 1024 * 1024 })
  });
  assert.equal(adminSigRes.status, 200);
  const sigBody = await adminSigRes.json();
  assert.equal(sigBody.cloudName, 'demo-cloud-test');
  assert.equal(sigBody.apiKey, '123456789012345');
  assert.ok(sigBody.signature && sigBody.signature.length > 10);
  assert.equal(JSON.stringify(sigBody).includes(process.env.CLOUDINARY_API_SECRET), false);
  assert.equal(sigBody.uploadParams.format, 'mp4');

  // Mock upload_stream to verify WebP incoming transform on uploaded PNG image
  const origUploadStream = cloudinary.uploader.upload_stream;
  let capturedOptions = null;
  cloudinary.uploader.upload_stream = (options, cb) => {
    capturedOptions = options;
    const stream = new PassThrough();
    stream.on('finish', () => {
      cb(null, {
        secure_url: 'https://res.cloudinary.com/demo-cloud-test/image/upload/v179611/test-hardware-folder/item.webp',
        public_id: 'test-hardware-folder/item',
        resource_type: 'image',
        format: 'webp',
        bytes: 4200,
        width: 800,
        height: 600
      });
    });
    return stream;
  };

  try {
    const validPngBytes = Buffer.from([
      0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
      0x00, 0x00, 0x00, 0x0d, 0x49, 0x48, 0x44, 0x52
    ]);
    const form = new FormData();
    form.append('images', new Blob([validPngBytes], { type: 'image/png' }), 'photo.png');

    const upRes = await fetch(`${baseUrl}/api/upload/images`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${adminToken}` },
      body: form
    });
    assert.equal(upRes.status, 200);
    const upBody = await upRes.json();
    assert.equal(capturedOptions.format, 'webp');
    assert.equal(capturedOptions.resource_type, 'image');
    assert.equal(upBody.images[0].format, 'webp');
    assert.equal(upBody.images[0].public_id, 'test-hardware-folder/item');
  } finally {
    cloudinary.uploader.upload_stream = origUploadStream;
  }
});

test('Product CRUD persists {url, public_id, resource_type} objects and cascades delete/update safely', async () => {
  const adminToken = generateToken(adminId.toString(), 'admin', 1);
  const prodId = new mongoose.Types.ObjectId();

  const origCatFindOne = Category.findOne;
  const origProdFindOne = Product.findOne;
  const origProdCreate = Product.create;
  const origProdFindById = Product.findById;
  const origProdFindByIdAndUpdate = Product.findByIdAndUpdate;
  const origProdExists = Product.exists;
  const origDestroy = cloudinary.uploader.destroy;
  const origAdminLogCreate = AdminAuditLog.create;

  const destroyedCalls = [];
  const adminLogs = [];
  let createdDoc = null;

  cloudinary.uploader.destroy = async (publicId, opts) => {
    destroyedCalls.push({ publicId, opts });
    return { result: 'ok' };
  };
  AdminAuditLog.create = async (doc) => {
    adminLogs.push(doc);
    return doc;
  };
  Category.findOne = async () => ({ default_gst_rate: 18 });
  Product.findOne = async () => null;
  Product.create = async (doc) => {
    createdDoc = { _id: prodId, ...doc };
    return createdDoc;
  };

  try {
    // 1. Create product with Cloudinary photo + video objects AND one bad javascript: URL
    const createRes = await fetch(`${baseUrl}/api/products`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({
        title: 'ThinkPad X1 Carbon Gen 11',
        brand: 'Lenovo',
        category: 'laptop',
        sale_price: 55000,
        images: [
          {
            url: 'https://res.cloudinary.com/demo-cloud-test/image/upload/v170001/test-hardware-folder/x1.webp',
            public_id: 'test-hardware-folder/x1',
            resource_type: 'image'
          },
          {
            url: 'https://res.cloudinary.com/demo-cloud-test/video/upload/v170002/test-hardware-folder/x1-demo.mp4',
            public_id: 'test-hardware-folder/x1-demo',
            resource_type: 'video'
          },
          {
            url: 'javascript:alert(1)',
            public_id: 'bad',
            resource_type: 'image'
          }
        ]
      })
    });
    assert.equal(createRes.status, 201);
    assert.equal(createdDoc.images.length, 2, 'Valid {url, public_id, resource_type} image and video must persist');
    assert.equal(createdDoc.images[0].public_id, 'test-hardware-folder/x1');
    assert.equal(createdDoc.images[1].resource_type, 'video');
    assert.equal(adminLogs[0].action, 'PRODUCT_CREATED');

    // 2. Update removes the video while keeping the photo; only video should be destroyed
    Product.findById = async () => ({
      ...createdDoc,
      deleteOne: async () => ({ deletedCount: 1 })
    });
    Product.findByIdAndUpdate = async (_id, updatePayload) => ({
      ...createdDoc,
      ...updatePayload.$set
    });
    Product.exists = async () => null;

    const updateRes = await fetch(`${baseUrl}/api/products/${prodId}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({
        images: [createdDoc.images[0]]
      })
    });
    assert.equal(updateRes.status, 200);
    assert.equal(destroyedCalls.length, 1);
    assert.equal(destroyedCalls[0].publicId, 'test-hardware-folder/x1-demo');
    assert.equal(destroyedCalls[0].opts.resource_type, 'video');

    // 3. Shared media check: if another product still references seed-shared, skip Cloudinary destroy; destroy unique video
    destroyedCalls.length = 0;
    Product.exists = async (q) => (q['images.public_id'] === 'shared-id' ? { _id: new mongoose.Types.ObjectId() } : null);
    await cleanupOrphanedProductMedia(
      [
        {
          url: 'https://res.cloudinary.com/demo-cloud-test/image/upload/v1/shared-id.webp',
          public_id: 'shared-id',
          resource_type: 'image'
        },
        {
          url: 'https://res.cloudinary.com/demo-cloud-test/video/upload/v1/unique-clip.mp4',
          public_id: 'unique-clip',
          resource_type: 'video'
        },
        {
          url: 'https://images.unsplash.com/photo-123.jpg',
          public_id: 'sample_lat_1',
          resource_type: 'image'
        }
      ],
      { excludeProductId: prodId }
    );
    assert.equal(destroyedCalls.length, 1);
    assert.equal(destroyedCalls[0].publicId, 'unique-clip');
    assert.equal(destroyedCalls[0].opts.resource_type, 'video');

    // 4. DELETE /api/products/:id cascades deletion of all product media and logs PRODUCT_DELETED
    destroyedCalls.length = 0;
    Product.exists = async () => null;
    const delRes = await fetch(`${baseUrl}/api/products/${prodId}`, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${adminToken}` }
    });
    assert.equal(delRes.status, 200);
    assert.equal(destroyedCalls.length, 2);
    assert.ok(destroyedCalls.some((c) => c.publicId === 'test-hardware-folder/x1' && c.opts.resource_type === 'image'));
    assert.ok(destroyedCalls.some((c) => c.publicId === 'test-hardware-folder/x1-demo' && c.opts.resource_type === 'video'));
    assert.equal(adminLogs.at(-1).action, 'PRODUCT_DELETED');
  } finally {
    Category.findOne = origCatFindOne;
    Product.findOne = origProdFindOne;
    Product.create = origProdCreate;
    Product.findById = origProdFindById;
    Product.findByIdAndUpdate = origProdFindByIdAndUpdate;
    Product.exists = origProdExists;
    cloudinary.uploader.destroy = origDestroy;
    AdminAuditLog.create = origAdminLogCreate;
  }
});

test('Auth login failures emit AuthAuditLog without passwords and /api/admin/logs enforces Admin RBAC', async () => {
  const adminToken = generateToken(adminId.toString(), 'admin', 1);
  const customerToken = generateToken(customerId.toString(), 'customer', 1);

  const origAuthCreate = AuthAuditLog.create;
  const origAuthFind = AuthAuditLog.find;
  const origAuthCount = AuthAuditLog.countDocuments;
  const origEmailFind = EmailLog.find;
  const origEmailCount = EmailLog.countDocuments;
  const origAdminFind = AdminAuditLog.find;
  const origAdminCount = AdminAuditLog.countDocuments;

  const capturedAuth = [];
  AuthAuditLog.create = async (doc) => {
    capturedAuth.push(doc);
    return doc;
  };
  User.findOne = () => ({
    select: async () => ({
      _id: customerId,
      email: 'buyer@audit.test',
      role: 'customer',
      email_verified: true,
      is_blocked: false,
      comparePassword: async () => false
    })
  });

  try {
    const badLoginRes = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'buyer@audit.test', password: 'WrongSecretPassword!99' })
    });
    assert.equal(badLoginRes.status, 401);
    assert.equal(capturedAuth.length, 1);
    assert.equal(capturedAuth[0].event_type, 'LOGIN_FAILED');
    assert.equal(capturedAuth[0].email, 'buyer@audit.test');
    assert.equal(JSON.stringify(capturedAuth[0]).includes('WrongSecretPassword!99'), false);

    // Customer forbidden on /api/admin/logs/auth
    const custLogRes = await fetch(`${baseUrl}/api/admin/logs/auth`, {
      headers: { Authorization: `Bearer ${customerToken}` }
    });
    assert.equal(custLogRes.status, 403);

    // Admin allowed on /api/admin/logs/auth, /email, /admin
    const makeChain = (rows) => ({
      populate: () => makeChain(rows),
      sort: () => ({
        skip: () => ({
          limit: () => ({
            lean: async () => rows
          })
        })
      })
    });
    AuthAuditLog.find = () => makeChain([{ _id: '1', event_type: 'LOGIN_FAILED', email: 'buyer@audit.test' }]);
    AuthAuditLog.countDocuments = async () => 1;
    EmailLog.find = () => makeChain([{ _id: '2', recipient: 'buyer@audit.test', templateType: 'reset_otp', status: 'delivered' }]);
    EmailLog.countDocuments = async () => 1;
    AdminAuditLog.find = () => makeChain([{ _id: '3', action: 'PRODUCT_CREATED', admin_email: 'admin@audit.test' }]);
    AdminAuditLog.countDocuments = async () => 1;

    const authLogsRes = await fetch(`${baseUrl}/api/admin/logs/auth`, {
      headers: { Authorization: `Bearer ${adminToken}` }
    });
    assert.equal(authLogsRes.status, 200);
    const authLogsJson = await authLogsRes.json();
    assert.equal(authLogsJson.logs.length, 1);

    const emailLogsRes = await fetch(`${baseUrl}/api/admin/logs/email`, {
      headers: { Authorization: `Bearer ${adminToken}` }
    });
    assert.equal(emailLogsRes.status, 200);

    const adminLogsRes = await fetch(`${baseUrl}/api/admin/logs/admin`, {
      headers: { Authorization: `Bearer ${adminToken}` }
    });
    assert.equal(adminLogsRes.status, 200);
  } finally {
    AuthAuditLog.create = origAuthCreate;
    AuthAuditLog.find = origAuthFind;
    AuthAuditLog.countDocuments = origAuthCount;
    EmailLog.find = origEmailFind;
    EmailLog.countDocuments = origEmailCount;
    AdminAuditLog.find = origAdminFind;
    AdminAuditLog.countDocuments = origAdminCount;
  }
});
