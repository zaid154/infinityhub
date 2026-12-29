import Razorpay from 'razorpay';
import dotenv from 'dotenv';

dotenv.config();

const keyId = String(process.env.RAZORPAY_KEY_ID || '').trim();
const keySecret = String(process.env.RAZORPAY_KEY_SECRET || '').trim();

let razorpayInstance = {};

if (keyId && keySecret) {
  razorpayInstance = new Razorpay({
    key_id: keyId,
    key_secret: keySecret
  });
} else if (process.env.NODE_ENV !== 'test') {
  console.warn('[Razorpay] RAZORPAY_KEY_ID or RAZORPAY_KEY_SECRET not set; online checkout disabled until configured.');
}

export default razorpayInstance;
