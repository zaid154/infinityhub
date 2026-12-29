import mongoose from 'mongoose';
import dns from 'dns';

// Local Windows networks sometimes fail SRV lookups; keep Linux/Render internal DNS intact.
if (process.platform === 'win32' || process.env.DNS_SERVERS) {
  try {
    const servers = process.env.DNS_SERVERS
      ? process.env.DNS_SERVERS.split(',').map((s) => s.trim()).filter(Boolean)
      : ['8.8.8.8', '1.1.1.1'];
    if (servers.length > 0) dns.setServers(servers);
  } catch {
    // Ignore in environments where setting DNS servers is restricted
  }
}

let retryTimer = null;

export const connectDB = async () => {
  const rawUri = process.env.MONGO_URI || process.env.MONGODB_URI || '';
  const mongoUri = String(rawUri).trim().replace(/^["']|["']$/g, '');

  if (!mongoUri) {
    console.error('[Database Error] MONGO_URI is missing in environment configuration.');
    return;
  }

  try {
    const conn = await mongoose.connect(mongoUri, {
      serverSelectionTimeoutMS: 10_000
    });
    if (retryTimer) {
      clearTimeout(retryTimer);
      retryTimer = null;
    }
    console.log(`[Database] MongoDB Connected: ${conn.connection.host} / ${conn.connection.name}`);
  } catch (error) {
    console.error(`[Database Error] Connection failed: ${error.message} — retrying in 5s`);
    if (!retryTimer) {
      retryTimer = setTimeout(() => {
        retryTimer = null;
        connectDB();
      }, 5000);
      retryTimer.unref?.();
    }
  }
};
