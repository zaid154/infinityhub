import Product from '../models/Product.js';
import DeliveryZone from '../models/DeliveryZone.js';
import { appCache, buildCacheKey, invalidateCatalogCaches } from './cache.js';

/**
 * Loads active delivery zones via bounded singleflight + SWR cache.
 */
export const getCachedActiveDeliveryZones = async () => {
  const key = buildCacheKey('delivery_zones', { active: true });
  return appCache.getOrLoad(
    key,
    async () => DeliveryZone.find({ is_active: true }).sort({ delivery_charge: 1 }).lean(),
    { ttlMs: 120_000, swrMs: 300_000 }
  );
};

/**
 * Aggregates duplicate product_id entries before atomic inventory checks/updates.
 */
export const aggregateOrderItems = (items) => {
  const qtyByProduct = new Map();
  for (const item of items) {
    const id = String(item.product?._id || item.product || item.product_id);
    const qty = Number(item.quantity);
    if (!id || !Number.isInteger(qty) || qty <= 0) continue;
    qtyByProduct.set(id, (qtyByProduct.get(id) || 0) + qty);
  }
  return Array.from(qtyByProduct.entries()).map(([productId, qty]) => ({ productId, qty }));
};

/**
 * Restores previously deducted sale stock cleanly (compensation/cancellation).
 */
export const restoreSaleStockAtomic = async (itemsOrReservations) => {
  const aggregated = aggregateOrderItems(
    (itemsOrReservations || []).map((entry) => ({
      product: entry.product || entry.productId || entry.product_id,
      quantity: entry.qty ?? entry.quantity
    }))
  );

  for (const { productId, qty } of aggregated) {
    await Product.updateOne(
      { _id: productId },
      { $inc: { sale_stock: qty, stock_quantity: qty } }
    );
  }

  if (aggregated.length > 0) {
    invalidateCatalogCaches();
  }
};

/**
 * Atomically decrements sale_stock across all line items with full compensation rollback on contention.
 */
export const reserveSaleStockAtomic = async (items) => {
  const aggregated = aggregateOrderItems(items);
  const reserved = [];

  for (const { productId, qty } of aggregated) {
    const updated = await Product.findOneAndUpdate(
      {
        _id: productId,
        is_active: { $ne: false },
        available_for: { $ne: 'rent' },
        $or: [
          { sale_stock: { $gte: qty } },
          { sale_stock: { $exists: false }, stock_quantity: { $gte: qty } }
        ]
      },
      {
        $inc: { sale_stock: -qty, stock_quantity: -qty }
      },
      { new: true }
    );

    if (!updated) {
      if (reserved.length > 0) {
        await restoreSaleStockAtomic(reserved);
      }
      return { ok: false, failedProductId: productId, requestedQty: qty, reserved: [] };
    }

    reserved.push({ productId, qty });
  }

  if (reserved.length > 0) {
    invalidateCatalogCaches();
  }

  return { ok: true, reserved };
};

/**
 * Atomically decrements rental_stock when sufficient fleet units exist.
 */
export const reserveRentalStockAtomic = async (productId, qty) => {
  const updated = await Product.findOneAndUpdate(
    {
      _id: productId,
      is_active: { $ne: false },
      available_for: { $ne: 'sale' },
      rental_stock: { $gte: qty }
    },
    { $inc: { rental_stock: -qty } },
    { new: true }
  );

  if (updated) {
    invalidateCatalogCaches();
  }
  return updated;
};

/**
 * Restores rental_stock cleanly when fleet units return or leases cancel.
 */
export const restoreRentalStockAtomic = async (productId, qty) => {
  const updated = await Product.findByIdAndUpdate(
    productId,
    { $inc: { rental_stock: qty } },
    { new: true }
  );
  if (updated) {
    invalidateCatalogCaches();
  }
  return updated;
};
