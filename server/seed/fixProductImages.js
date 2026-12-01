import mongoose from 'mongoose';
import dotenv from 'dotenv';
import dns from 'dns';
import Product from '../models/Product.js';

dns.setServers(['8.8.8.8', '1.1.1.1']);
dotenv.config();
dotenv.config({ path: '.env' });
dotenv.config({ path: 'server/.env' });

const CLOUDINARY_CATALOG = {
  monitor: {
    url: 'https://res.cloudinary.com/uvxhwkuo/image/upload/v1796119453/technova-hardware/catalog/seed-dell-display.webp',
    public_id: 'technova-hardware/catalog/seed-dell-display'
  },
  gpu: {
    url: 'https://res.cloudinary.com/uvxhwkuo/image/upload/v1796119456/technova-hardware/catalog/seed-rtx-3060-gpu.webp',
    public_id: 'technova-hardware/catalog/seed-rtx-3060-gpu'
  },
  thinkpad: {
    url: 'https://res.cloudinary.com/uvxhwkuo/image/upload/v1796119457/technova-hardware/catalog/seed-thinkpad-t14.webp',
    public_id: 'technova-hardware/catalog/seed-thinkpad-t14'
  },
  ram: {
    url: 'https://res.cloudinary.com/uvxhwkuo/image/upload/v1796119454/technova-hardware/catalog/seed-enterprise-ram.webp',
    public_id: 'technova-hardware/catalog/seed-enterprise-ram'
  },
  desktop: {
    url: 'https://res.cloudinary.com/uvxhwkuo/image/upload/v1796119455/technova-hardware/catalog/seed-optiplex-pc.webp',
    public_id: 'technova-hardware/catalog/seed-optiplex-pc'
  },
  elitebook: {
    url: 'https://res.cloudinary.com/uvxhwkuo/image/upload/v1796119451/technova-hardware/catalog/seed-commercial-elite.webp',
    public_id: 'technova-hardware/catalog/seed-commercial-elite'
  }
};

async function fixProductImages() {
  try {
    await mongoose.connect(process.env.MONGO_URI);
    console.log('Connected to MongoDB...');

    const products = await Product.find({});
    console.log(`Found ${products.length} products:`);

    for (const p of products) {
      let chosen = null;
      const titleLower = p.title.toLowerCase();

      if (titleLower.includes('p2419h') || titleLower.includes('monitor') || titleLower.includes('display')) {
        chosen = CLOUDINARY_CATALOG.monitor;
      } else if (titleLower.includes('3060') || titleLower.includes('gpu') || titleLower.includes('graphics')) {
        chosen = CLOUDINARY_CATALOG.gpu;
      } else if (titleLower.includes('thinkpad') || titleLower.includes('t490') || titleLower.includes('t14')) {
        chosen = CLOUDINARY_CATALOG.thinkpad;
      } else if (titleLower.includes('ram') || titleLower.includes('memory')) {
        chosen = CLOUDINARY_CATALOG.ram;
      } else if (titleLower.includes('optiplex') || titleLower.includes('desktop')) {
        chosen = CLOUDINARY_CATALOG.desktop;
      } else if (titleLower.includes('elitebook')) {
        chosen = CLOUDINARY_CATALOG.elitebook;
      }

      if (chosen && p.images?.[0]?.url !== chosen.url) {
        p.images = [{ url: chosen.url, public_id: chosen.public_id, resource_type: 'image' }];
        await p.save();
        console.log(`  -> Updated ${p.slug} to Cloudinary WebP: ${chosen.url}`);
      }
    }

    console.log('Product image normalization completed successfully.');
    process.exit(0);
  } catch (err) {
    console.error('Error fixing product images:', err);
    process.exit(1);
  }
}

fixProductImages();
