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
const { default: MediaUploadLog } = await import('../models/MediaUploadLog.js');
const { getVideoPolicy, selectVideoCompressionPlan } = await import('../config/videoPolicy.js');
const { compressVideoBufferWithFfmpeg, isFfmpegAvailable, probeVideoBuffer } = await import('../utils/ffmpegOptimizer.js');
const { generateToken } = await import('../utils/generateToken.js');
const {
  cleanupOrphanedProductMedia,
  destroyCloudinaryAsset,
  extractCloudinaryPublicId,
  isCloudinaryUrl,
  normalizePublicId,
  scanOrphanedCloudinaryAssets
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

test('Video policy classifies 4K, 1080p, 720p, 480p, portrait, landscape & square without upscaling', () => {
  const defaultPolicy = getVideoPolicy();

  // 4K landscape -> downscaled to 1080p max
  const p4kLand = selectVideoCompressionPlan({ width: 3840, height: 2160, duration: 25, hasAudio: true }, defaultPolicy);
  assert.equal(p4kLand.sourceTier, '4k_uhd');
  assert.equal(p4kLand.orientation, 'landscape');
  assert.equal(p4kLand.limitWidth, 1920);
  assert.equal(p4kLand.limitHeight, 1080);
  assert.equal(p4kLand.shouldResize, true);
  assert.ok(p4kLand.cloudinaryTransformStr.includes('vc_h264'));
  assert.ok(p4kLand.cloudinaryTransformStr.includes('ac_aac'));

  // 4K portrait -> downscaled to 1080x1920 (portrait preserved!)
  const p4kPort = selectVideoCompressionPlan({ width: 2160, height: 3840, duration: 15, hasAudio: false }, defaultPolicy);
  assert.equal(p4kPort.orientation, 'portrait');
  assert.equal(p4kPort.limitWidth, 1080);
  assert.equal(p4kPort.limitHeight, 1920);
  assert.equal(p4kPort.cloudinaryTransformStr.includes('ac_aac'), false);

  // 1080p preserves crisp 1080p by default, or targets 720p when optimize1080pTo720p=true
  const p1080Keep = selectVideoCompressionPlan({ width: 1920, height: 1080 }, { ...defaultPolicy, optimize1080pTo720p: false });
  assert.equal(p1080Keep.sourceTier, '1080p');
  assert.equal(p1080Keep.shouldResize, false);

  const p1080Shrink = selectVideoCompressionPlan({ width: 1920, height: 1080 }, { ...defaultPolicy, optimize1080pTo720p: true });
  assert.equal(p1080Shrink.limitWidth, 1280);
  assert.equal(p1080Shrink.limitHeight, 720);
  assert.equal(p1080Shrink.shouldResize, true);

  // 720p & 480p never upscale
  const p720 = selectVideoCompressionPlan({ width: 1280, height: 720 }, defaultPolicy);
  assert.equal(p720.sourceTier, '720p');
  assert.equal(p720.shouldResize, false);

  const p480 = selectVideoCompressionPlan({ width: 854, height: 480 }, defaultPolicy);
  assert.equal(p480.sourceTier, '480p_or_lower');
  assert.equal(p480.limitWidth, 854);
  assert.equal(p480.limitHeight, 480);
  assert.equal(p480.shouldResize, false);

  // Square 1080x1080 preserves 1:1
  const pSquare = selectVideoCompressionPlan({ width: 1080, height: 1080 }, defaultPolicy);
  assert.equal(pSquare.orientation, 'square');
  assert.equal(pSquare.limitWidth, 1080);
  assert.equal(pSquare.limitHeight, 1080);
});

test('Signature, /verify-video duration rejection, batch rollback, retry cleanup, concurrency & admin telemetry work end-to-end', async () => {
  const adminToken = generateToken(adminId.toString(), 'admin', 1);
  const customerToken = generateToken(customerId.toString(), 'customer', 1);

  // 1. Oversize (>100MB) and over-duration (>120s) rejected at signature stage
  const oversizeSig = await fetch(`${baseUrl}/api/upload/signature`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
    body: JSON.stringify({ resource_type: 'video', fileSize: 110 * 1024 * 1024, width: 1920, height: 1080, duration: 30 })
  });
  assert.equal(oversizeSig.status, 400);

  const longDurSig = await fetch(`${baseUrl}/api/upload/signature`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
    body: JSON.stringify({ resource_type: 'video', fileSize: 10 * 1024 * 1024, width: 1920, height: 1080, duration: 150 })
  });
  assert.equal(longDurSig.status, 400);

  // Large clip (>35MB <=100MB) switches to async eager optimization
  const largeSig = await fetch(`${baseUrl}/api/upload/signature`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
    body: JSON.stringify({ resource_type: 'video', fileSize: 55 * 1024 * 1024, width: 3840, height: 2160, duration: 45 })
  });
  assert.equal(largeSig.status, 200);
  const largeSigJson = await largeSig.json();
  assert.equal(largeSigJson.strategy, 'cloudinary_eager');
  assert.equal(largeSigJson.uploadParams.eager_async, 'true');
  assert.equal(largeSigJson.compressionPlan.limitWidth, 1920);

  // 2. Spoofed frontend metadata caught by /verify-video -> destroys excess-duration video on Cloudinary
  const origApiResource = cloudinary.api.resource;
  const origDestroy = cloudinary.uploader.destroy;
  const origMediaLogCreate = MediaUploadLog.create;
  const origMediaLogFind = MediaUploadLog.find;
  const origMediaLogCount = MediaUploadLog.countDocuments;
  const origMediaLogAgg = MediaUploadLog.aggregate;
  const origUsage = cloudinary.api.usage;
  const origResources = cloudinary.api.resources;
  const origProdFind = Product.find;
  const origProdFindById = Product.findById;
  const origProdFindByIdAndUpdate = Product.findByIdAndUpdate;

  const destroyedList = [];
  const mediaLogs = [];
  let destroyAttempts = 0;

  cloudinary.uploader.destroy = async (pid, opts) => {
    destroyAttempts++;
    if (pid === 'transient-retry-id' && destroyAttempts === 1) {
      throw new Error('Temporary 503 Cloudinary glitch');
    }
    destroyedList.push({ pid, opts });
    return { result: 'ok' };
  };
  MediaUploadLog.create = async (doc) => {
    mediaLogs.push(doc);
    return doc;
  };

  try {
    // 2a. Retry backoff on transient destroy failure
    destroyAttempts = 0;
    const retryRes = await destroyCloudinaryAsset('transient-retry-id', 'video', { maxAttempts: 3 });
    assert.equal(retryRes.result, 'ok');
    assert.equal(retryRes.attempts, 2);

    // 2b. Authoritative /verify-video rejects 180s video despite client spoofing
    cloudinary.api.resource = async () => ({
      public_id: 'test-hardware-folder/too-long-vid',
      secure_url: 'https://res.cloudinary.com/demo-cloud-test/video/upload/v1/test-hardware-folder/too-long-vid.mp4',
      format: 'mp4',
      bytes: 15_000_000,
      width: 1920,
      height: 1080,
      duration: 185,
      video: { codec: 'h264' },
      audio: { codec: 'aac' }
    });
    const badVerify = await fetch(`${baseUrl}/api/upload/verify-video`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({ public_id: 'test-hardware-folder/too-long-vid', original_bytes: 20_000_000 })
    });
    assert.equal(badVerify.status, 400);
    assert.ok(destroyedList.some((d) => d.pid === 'test-hardware-folder/too-long-vid' && d.opts.resource_type === 'video'));
    assert.equal(mediaLogs.at(-1).status, 'rejected');

    // 2c. Authoritative /verify-video accepts valid 35s video and records exact compression savings
    cloudinary.api.resource = async () => ({
      public_id: 'test-hardware-folder/good-vid',
      secure_url: 'https://res.cloudinary.com/demo-cloud-test/video/upload/v1/test-hardware-folder/good-vid.mp4',
      format: 'mp4',
      bytes: 6_000_000,
      width: 1280,
      height: 720,
      duration: 35,
      video: { codec: 'h264' },
      audio: { codec: 'aac' }
    });
    const goodVerify = await fetch(`${baseUrl}/api/upload/verify-video`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({
        public_id: 'test-hardware-folder/good-vid',
        original_bytes: 24_000_000,
        source_width: 1920,
        source_height: 1080
      })
    });
    assert.equal(goodVerify.status, 200);
    const goodVerifyJson = await goodVerify.json();
    assert.equal(goodVerifyJson.media.compression_ratio_pct, 75);
    assert.equal(mediaLogs.at(-1).saved_bytes, 18_000_000);
    assert.equal(mediaLogs.at(-1).saved_pct, 75);

    // 3. MongoDB failure during replacement NEVER deletes old active Cloudinary media
    destroyedList.length = 0;
    const sampleProdId = new mongoose.Types.ObjectId();
    Product.findById = async () => ({
      _id: sampleProdId,
      title: 'GPU',
      images: [
        {
          url: 'https://res.cloudinary.com/demo-cloud-test/video/upload/v1/old-active.mp4',
          public_id: 'old-active',
          resource_type: 'video'
        }
      ]
    });
    Product.findByIdAndUpdate = async () => {
      throw new Error('Simulated MongoDB write failure');
    };
    const failedSaveRes = await fetch(`${baseUrl}/api/products/${sampleProdId}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${adminToken}` },
      body: JSON.stringify({
        images: [
          {
            url: 'https://res.cloudinary.com/demo-cloud-test/video/upload/v1/new-uncommitted.mp4',
            public_id: 'new-uncommitted',
            resource_type: 'video'
          }
        ]
      })
    });
    assert.equal(failedSaveRes.status, 500);
    assert.equal(destroyedList.length, 0, 'Existing product video must stay untouched if MongoDB save fails');

    // 4. Invalid spoofed SVG/text video file rejected cleanly; concurrent batch uploads rollback on Cloudinary failure
    const origUploadStream = cloudinary.uploader.upload_stream;
    let streamCount = 0;
    cloudinary.uploader.upload_stream = (_opts, cb) => {
      const idx = ++streamCount;
      const stream = new PassThrough();
      stream.on('finish', () => {
        if (idx === 2) {
          cb(new Error('Simulated Cloudinary upload failure on item 2'));
          return;
        }
        cb(null, {
          secure_url: `https://res.cloudinary.com/demo-cloud-test/image/upload/v1/test-hardware-folder/batch-${idx}.webp`,
          public_id: `test-hardware-folder/batch-${idx}`,
          resource_type: 'image',
          format: 'webp',
          bytes: 1200,
          width: 400,
          height: 400
        });
      });
      return stream;
    };

    try {
      const validPng = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d, 0x49, 0x48, 0x44, 0x52]);
      const failForm = new FormData();
      failForm.append('images', new Blob([validPng], { type: 'image/png' }), 'a.png');
      failForm.append('images', new Blob([validPng], { type: 'image/png' }), 'b.png');

      const rollbackRes = await fetch(`${baseUrl}/api/upload/images`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${adminToken}` },
        body: failForm
      });
      assert.equal(rollbackRes.status, 500);
      assert.ok(
        destroyedList.some((d) => d.pid === 'test-hardware-folder/batch-1'),
        'Partial successful upload in failed batch must be rolled back on Cloudinary'
      );

      // Invalid fake MP4 payload (SVG bytes with video/mp4 MIME) rejected upfront with 400
      const fakeVidForm = new FormData();
      fakeVidForm.append('images', new Blob([Buffer.from('<svg><script>alert(1)</script></svg>')], { type: 'video/mp4' }), 'evil.mp4');
      const invalidVidRes = await fetch(`${baseUrl}/api/upload/images`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${adminToken}` },
        body: fakeVidForm
      });
      assert.equal(invalidVidRes.status, 400);

      // Concurrent 2 valid image requests succeed cleanly without corrupting state
      streamCount = 0;
      cloudinary.uploader.upload_stream = (opts, cb) => {
        const s = new PassThrough();
        s.on('finish', () =>
          cb(null, {
            secure_url: 'https://res.cloudinary.com/demo-cloud-test/image/upload/v1/test-hardware-folder/conc.webp',
            public_id: `test-hardware-folder/conc-${Date.now()}`,
            resource_type: 'image',
            format: 'webp',
            bytes: 900,
            width: 300,
            height: 300
          })
        );
        return s;
      };
      const mkValidForm = () => {
        const f = new FormData();
        f.append('images', new Blob([validPng], { type: 'image/png' }), 'ok.png');
        return f;
      };
      const [c1, c2] = await Promise.all([
        fetch(`${baseUrl}/api/upload/images`, { method: 'POST', headers: { Authorization: `Bearer ${adminToken}` }, body: mkValidForm() }),
        fetch(`${baseUrl}/api/upload/images`, { method: 'POST', headers: { Authorization: `Bearer ${adminToken}` }, body: mkValidForm() })
      ]);
      assert.equal(c1.status, 200);
      assert.equal(c2.status, 200);
    } finally {
      cloudinary.uploader.upload_stream = origUploadStream;
    }

    // 5. Storage Telemetry & Dry-Run Orphan Scanner endpoints (Admin-only)
    const custTelemetryRes = await fetch(`${baseUrl}/api/admin/media/telemetry`, {
      headers: { Authorization: `Bearer ${customerToken}` }
    });
    assert.equal(custTelemetryRes.status, 403);

    cloudinary.api.usage = async () => ({
      plan: 'Free',
      credits: { usage: 1.2, limit: 25, used_percent: 4.8 },
      storage: { usage: 12_000_000 },
      bandwidth: { usage: 2_000_000 },
      transformations: { usage: 400 },
      resources: 15,
      derived_resources: 3
    });
    cloudinary.api.resources = async ({ resource_type }) =>
      resource_type === 'video'
        ? { resources: [{ public_id: 'test-hardware-folder/orphan-clip', bytes: 3_000_000, format: 'mp4' }] }
        : { resources: [{ public_id: 'test-hardware-folder/active-img', bytes: 100_000, format: 'webp' }] };
    MediaUploadLog.aggregate = async () => [
      { _id: { kind: 'video', status: 'success' }, count: 1, originalBytes: 24_000_000, optimizedBytes: 6_000_000, savedBytes: 18_000_000 }
    ];
    MediaUploadLog.find = () => ({ sort: () => ({ skip: () => ({ limit: () => ({ lean: async () => [] }) }) }) });
    MediaUploadLog.countDocuments = async () => 1;
    Product.find = () => ({ lean: async () => [{ images: [{ public_id: 'test-hardware-folder/active-img' }] }] });

    const telRes = await fetch(`${baseUrl}/api/admin/media/telemetry`, {
      headers: { Authorization: `Bearer ${adminToken}` }
    });
    assert.equal(telRes.status, 200);
    const telJson = await telRes.json();
    assert.equal(telJson.cloudinary.storedVideoCount, 1);
    assert.equal(telJson.compression.videoSavedBytes, 18_000_000);
    assert.equal(telJson.compression.videoSavedPct, 75);
    assert.equal(JSON.stringify(telJson).includes(process.env.CLOUDINARY_API_SECRET), false);

    // Dry-run orphan scan detects orphan-clip WITHOUT deleting anything
    destroyedList.length = 0;
    const orphanScan = await scanOrphanedCloudinaryAssets({ dryRun: true, folder: 'test-hardware-folder' });
    assert.equal(orphanScan.dryRun, true);
    assert.equal(orphanScan.orphanCount, 1);
    assert.equal(orphanScan.orphans[0].public_id, 'test-hardware-folder/orphan-clip');
    assert.equal(destroyedList.length, 0);
  } finally {
    cloudinary.api.resource = origApiResource;
    cloudinary.uploader.destroy = origDestroy;
    MediaUploadLog.create = origMediaLogCreate;
    MediaUploadLog.find = origMediaLogFind;
    MediaUploadLog.countDocuments = origMediaLogCount;
    MediaUploadLog.aggregate = origMediaLogAgg;
    cloudinary.api.usage = origUsage;
    cloudinary.api.resources = origResources;
    Product.find = origProdFind;
    Product.findById = origProdFindById;
    Product.findByIdAndUpdate = origProdFindByIdAndUpdate;
  }
});

test('Real FFmpeg compression benchmark (4K/1080p/720p/portrait synthetic fixtures when binary present)', async (t) => {
  const available = await isFfmpegAvailable('true');
  if (!available) {
    t.skip('FFmpeg binary not installed in this environment');
    return;
  }

  const { execFile } = await import('node:child_process');
  const { promisify } = await import('node:util');
  const fs = await import('node:fs/promises');
  const os = await import('node:os');
  const path = await import('node:path');
  const crypto = await import('node:crypto');
  const execFileAsync = promisify(execFile);

  const tmpDir = path.join(os.tmpdir(), `ih-bench-${crypto.randomUUID()}`);
  await fs.mkdir(tmpDir, { recursive: true });

  const cases = [
    { name: '4k_uhd_to_1080p', size: '3840x2160', duration: 1, optimize1080pTo720p: false, expectedMaxW: 1920, expectedMaxH: 1080 },
    { name: '1080p_landscape_to_720p', size: '1920x1080', duration: 2, optimize1080pTo720p: true, expectedMaxW: 1280, expectedMaxH: 720 },
    { name: '720p_portrait', size: '720x1280', duration: 2, optimize1080pTo720p: false, expectedMaxW: 720, expectedMaxH: 1280 },
    { name: '480p_no_upscale', size: '854x480', duration: 2, optimize1080pTo720p: false, expectedMaxW: 854, expectedMaxH: 480 }
  ];

  try {
    const policy = getVideoPolicy();
    for (const c of cases) {
      const samplePath = path.join(tmpDir, `${c.name}.mp4`);
      // High-bitrate ultrafast input clip simulating bloated phone/raw capture
      await execFileAsync(
        'ffmpeg',
        [
          '-y',
          '-f', 'lavfi', '-i', `testsrc2=size=${c.size}:rate=30:duration=${c.duration}`,
          '-f', 'lavfi', '-i', `sine=frequency=440:duration=${c.duration}`,
          '-c:v', 'libx264', '-preset', 'ultrafast', '-crf', '10',
          '-c:a', 'aac', '-b:a', '192k',
          samplePath
        ],
        { timeout: 25_000, windowsHide: true }
      );

      const rawBuffer = await fs.readFile(samplePath);
      const probed = await probeVideoBuffer(rawBuffer, 'mp4');
      assert.equal(probed.valid, true);
      assert.equal(probed.hasAudio, true);

      const plan = selectVideoCompressionPlan(
        { width: probed.width, height: probed.height, duration: probed.duration, hasAudio: probed.hasAudio, fileSize: rawBuffer.length },
        { ...policy, optimize1080pTo720p: c.optimize1080pTo720p }
      );
      const result = await compressVideoBufferWithFfmpeg(rawBuffer, plan, { ext: 'mp4', timeoutMs: 30_000 });

      assert.equal(result.usedCompressed, true, `${c.name} should compress significantly from raw crf 10 source`);
      assert.ok(result.optimizedBytes < result.originalBytes);
      assert.equal(result.outputMeta.codec, 'h264');
      assert.equal(result.outputMeta.hasAudio, true);
      assert.ok(result.outputMeta.width <= c.expectedMaxW);
      assert.ok(result.outputMeta.height <= c.expectedMaxH);

      const pctSaved = (((result.originalBytes - result.optimizedBytes) / result.originalBytes) * 100).toFixed(1);
      console.log(
        `[FFmpeg Benchmark] ${c.name}: ${result.originalBytes}B -> ${result.optimizedBytes}B (${pctSaved}% saved, ${result.outputMeta.width}x${result.outputMeta.height}, ${result.processingMs}ms)`
      );
    }
  } finally {
    await fs.rm(tmpDir, { recursive: true, force: true }).catch(() => {});
  }
});
