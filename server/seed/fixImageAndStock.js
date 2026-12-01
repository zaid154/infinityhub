import mongoose from 'mongoose';
import dotenv from 'dotenv';
import dns from 'dns';
import Product from '../models/Product.js';

dns.setServers(['8.8.8.8', '1.1.1.1']);
dotenv.config({ path: 'server/.env' });

async function fixData() {
  try {
    await mongoose.connect(process.env.MONGO_URI);
    console.log('Connected to MongoDB...');

    // 1. Fix HP EliteBook: Set Cloudinary WebP hardware asset
    const elite = await Product.findOne({ title: /EliteBook/i });
    if (elite) {
      elite.images = [
        {
          url: 'https://res.cloudinary.com/uvxhwkuo/image/upload/v1796119451/technova-hardware/catalog/seed-commercial-elite.webp',
          public_id: 'technova-hardware/catalog/seed-commercial-elite',
          resource_type: 'image'
        }
      ];
      await elite.save();
      console.log('Fixed HP EliteBook image: set to Cloudinary WebP asset');
    }

    // 2. Fix RTX 3060: Restore rental stock so it can be rented
    const rtx = await Product.findOne({ title: /RTX 3060/i });
    if (rtx) {
      rtx.rental_stock = 5;
      rtx.sale_stock = 10;
      rtx.stock_quantity = 15;
      rtx.available_for = 'both';
      await rtx.save();
      console.log('Fixed RTX 3060 stock: rental_stock = 5, sale_stock = 10');
    }

    console.log('Database updates completed successfully.');
    process.exit(0);
  } catch (err) {
    console.error('Error fixing data:', err);
    process.exit(1);
  }
}

fixData();
