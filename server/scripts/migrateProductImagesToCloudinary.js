import fs from 'node:fs';
import path from 'node:path';
import dns from 'node:dns';
import { fileURLToPath } from 'node:url';
import mongoose from 'mongoose';
import dotenv from 'dotenv';
import Product from '../models/Product.js';
import { v2 as cloudinary } from 'cloudinary';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const serverDir = path.resolve(__dirname, '..');
const productsPublicDir = path.resolve(serverDir, '../client/public/products');

dotenv.config({ path: path.join(serverDir, '.env') });
dotenv.config();
dns.setServers(['8.8.8.8', '1.1.1.1']);

cloudinary.config({
  cloud_name: process.env.CLOUDINARY_CLOUD_NAME,
  api_key: process.env.CLOUDINARY_API_KEY,
  api_secret: process.env.CLOUDINARY_API_SECRET,
  secure: true
});

const ASSET_MAP = [
  { file: 'commercial-elite.png', publicName: 'seed-commercial-elite' },
  { file: 'real-dell-display-transparent.png', publicName: 'seed-dell-display' },
  { file: 'real-enterprise-ram-transparent.png', publicName: 'seed-enterprise-ram' },
  { file: 'real-optiplex-pc-transparent.png', publicName: 'seed-optiplex-pc' },
  { file: 'real-rtx-3060-gpu-transparent.png', publicName: 'seed-rtx-3060-gpu' },
  { file: 'real-thinkpad-t14-transparent.png', publicName: 'seed-thinkpad-t14' }
];

const inferAssetFromProduct = (p) => {
  const titleLower = String(p.title || '').toLowerCase();
  if (titleLower.includes('p2419h') || titleLower.includes('monitor') || titleLower.includes('display')) {
    return '/products/real-dell-display-transparent.png';
  }
  if (titleLower.includes('3060') || titleLower.includes('gpu') || titleLower.includes('graphics')) {
    return '/products/real-rtx-3060-gpu-transparent.png';
  }
  if (titleLower.includes('thinkpad') || titleLower.includes('t490') || titleLower.includes('t14')) {
    return '/products/real-thinkpad-t14-transparent.png';
  }
  if (titleLower.includes('ram') || titleLower.includes('memory')) {
    return '/products/real-enterprise-ram-transparent.png';
  }
  if (titleLower.includes('optiplex') || titleLower.includes('desktop')) {
    return '/products/real-optiplex-pc-transparent.png';
  }
  if (titleLower.includes('elitebook')) {
    return '/products/commercial-elite.png';
  }
  return null;
};

async function migrate() {
  if (!process.env.MONGO_URI || !process.env.CLOUDINARY_CLOUD_NAME) {
    throw new Error('MONGO_URI and Cloudinary credentials must be configured.');
  }

  const baseFolder = `${process.env.CLOUDINARY_FOLDER || 'technova-hardware'}/catalog`;
  const uploadedByLocalPath = new Map();

  for (const item of ASSET_MAP) {
    const absPath = path.join(productsPublicDir, item.file);
    if (!fs.existsSync(absPath)) {
      console.log(`Skipping missing local file: ${item.file}`);
      continue;
    }

    const res = await cloudinary.uploader.upload(absPath, {
      folder: baseFolder,
      public_id: item.publicName,
      overwrite: true,
      resource_type: 'image',
      format: 'webp',
      transformation: [{ width: 1400, height: 1400, crop: 'limit', quality: 'auto:good', flags: 'strip_profile' }]
    });

    const localKey = `/products/${item.file}`;
    uploadedByLocalPath.set(localKey, {
      url: res.secure_url,
      public_id: res.public_id,
      resource_type: 'image',
      bytes: res.bytes
    });
    console.log(`Uploaded ${localKey} -> ${res.secure_url} (${res.bytes} B WebP)`);
  }

  await mongoose.connect(process.env.MONGO_URI);
  const products = await Product.find({});
  let updatedCount = 0;

  for (const product of products) {
    let changed = false;
    const nextImages = (product.images || []).map((img) => {
      const url = typeof img === 'string' ? img : img?.url;
      if (typeof url === 'string' && uploadedByLocalPath.has(url.trim())) {
        const mapped = uploadedByLocalPath.get(url.trim());
        changed = true;
        return {
          url: mapped.url,
          public_id: mapped.public_id,
          resource_type: 'image'
        };
      }
      return img;
    });

    if (nextImages.length === 0) {
      const inferred = inferAssetFromProduct(product);
      if (inferred && uploadedByLocalPath.has(inferred)) {
        const mapped = uploadedByLocalPath.get(inferred);
        nextImages.push({
          url: mapped.url,
          public_id: mapped.public_id,
          resource_type: 'image'
        });
        changed = true;
      }
    }

    if (changed) {
      product.images = nextImages;
      await product.save();
      updatedCount++;
      console.log(`Updated DB product: ${product.slug}`);
    }
  }

  console.log(`Migration complete. Updated ${updatedCount} product(s).`);
  console.log('SUMMARY_MAP=' + JSON.stringify(Object.fromEntries(uploadedByLocalPath)));
  await mongoose.disconnect();
}

migrate().catch((err) => {
  console.error('Migration failed:', err);
  process.exit(1);
});
