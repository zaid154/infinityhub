import crypto from 'crypto';

/**
 * Bounded LRU + TTL + Stale-While-Revalidate + Singleflight cache engine.
 * Eliminates thundering-herd cache stampedes while isolating stale errors
 * and preventing unbounded heap growth.
 */
export class BoundedTTLCache {
  constructor({
    maxEntries = 500,
    defaultTtlMs = 60_000,
    defaultSwrMs = 120_000,
    jitterRatio = 0.1,
    defaultTimeoutMs = 10_000
  } = {}) {
    this.maxEntries = Math.max(10, Number(maxEntries) || 500);
    this.defaultTtlMs = Math.max(0, Number(defaultTtlMs) || 60_000);
    this.defaultSwrMs = Math.max(0, Number(defaultSwrMs) || 0);
    this.jitterRatio = Math.min(0.5, Math.max(0, Number(jitterRatio) || 0));
    this.defaultTimeoutMs = Math.max(100, Number(defaultTimeoutMs) || 10_000);

    this.store = new Map();
    this.pending = new Map();
    this.metrics = {
      hits: 0,
      misses: 0,
      staleHits: 0,
      coalesced: 0,
      revalidations: 0,
      errors: 0,
      evictions: 0,
      invalidations: 0
    };
  }

  _computeJitteredTtl(ttlMs, jitterRatio = this.jitterRatio) {
    if (ttlMs <= 0 || jitterRatio <= 0) return ttlMs;
    const spread = ttlMs * jitterRatio;
    const delta = (Math.random() * 2 - 1) * spread;
    return Math.max(1, Math.round(ttlMs + delta));
  }

  _touch(key, entry) {
    // Refresh insertion order to keep entry as most recently used
    this.store.delete(key);
    this.store.set(key, entry);
  }

  _setEntry(key, value, { ttlMs, swrMs, negativeTtlMs, isNegative = false, jitterRatio }) {
    const effectiveTtl = isNegative
      ? Math.max(0, negativeTtlMs ?? 5_000)
      : this._computeJitteredTtl(ttlMs ?? this.defaultTtlMs, jitterRatio);
    const effectiveSwr = isNegative ? 0 : Math.max(0, swrMs ?? this.defaultSwrMs);

    if (effectiveTtl <= 0 && effectiveSwr <= 0) {
      return;
    }

    const now = Date.now();
    const freshUntil = now + effectiveTtl;
    const staleUntil = freshUntil + effectiveSwr;

    if (this.store.has(key)) {
      this.store.delete(key);
    } else if (this.store.size >= this.maxEntries) {
      const oldestKey = this.store.keys().next().value;
      if (oldestKey !== undefined) {
        this.store.delete(oldestKey);
        this.metrics.evictions += 1;
      }
    }

    this.store.set(key, {
      value,
      freshUntil,
      staleUntil,
      isNegative,
      createdAt: now
    });
  }

  _runWithTimeout(loader, timeoutMs) {
    if (!timeoutMs || timeoutMs <= 0) {
      return Promise.resolve().then(() => loader());
    }

    return new Promise((resolve, reject) => {
      let settled = false;
      const timer = setTimeout(() => {
        if (!settled) {
          settled = true;
          const err = new Error(`Cache upstream loader timed out after ${timeoutMs}ms`);
          err.code = 'CACHE_LOADER_TIMEOUT';
          reject(err);
        }
      }, timeoutMs);

      if (typeof timer.unref === 'function') {
        timer.unref();
      }

      Promise.resolve()
        .then(() => loader())
        .then(
          (val) => {
            if (!settled) {
              settled = true;
              clearTimeout(timer);
              resolve(val);
            }
          },
          (err) => {
            if (!settled) {
              settled = true;
              clearTimeout(timer);
              reject(err);
            }
          }
        );
    });
  }

  _launchSingleflight(key, loader, options = {}) {
    if (this.pending.has(key)) {
      this.metrics.coalesced += 1;
      return this.pending.get(key);
    }

    const timeoutMs = options.timeoutMs ?? this.defaultTimeoutMs;
    const shouldCache = options.shouldCache || ((val) => val !== undefined);
    const cacheNegative = Boolean(options.cacheNegative);

    const inflightPromise = this._runWithTimeout(loader, timeoutMs)
      .then((value) => {
        const isNullish = value === null || value === undefined;
        if (isNullish && cacheNegative) {
          this._setEntry(key, value ?? null, { ...options, isNegative: true });
        } else if (!isNullish && shouldCache(value)) {
          this._setEntry(key, value, { ...options, isNegative: false });
        }
        return value;
      })
      .catch((err) => {
        this.metrics.errors += 1;
        throw err;
      })
      .finally(() => {
        // Always release singleflight slot so transient errors never wedge future requests
        if (this.pending.get(key) === inflightPromise) {
          this.pending.delete(key);
        }
      });

    this.pending.set(key, inflightPromise);
    return inflightPromise;
  }

  /**
   * Read-through cache with singleflight deduplication and stale-while-revalidate.
   */
  async getOrLoad(key, loader, options = {}) {
    const now = Date.now();
    const existing = this.store.get(key);

    if (existing) {
      if (now <= existing.freshUntil) {
        this.metrics.hits += 1;
        this._touch(key, existing);
        return existing.value;
      }

      if (now <= existing.staleUntil) {
        this.metrics.staleHits += 1;
        this._touch(key, existing);
        // Trigger a single background revalidation without blocking caller
        if (!this.pending.has(key)) {
          this.metrics.revalidations += 1;
          this._launchSingleflight(key, loader, options).catch(() => {
            // Stale-while-revalidate background failures are counted in metrics and do not crash requests
          });
        }
        return existing.value;
      }

      // Past stale window: evict expired slot before blocking fetch
      this.store.delete(key);
    }

    if (!this.pending.has(key)) {
      this.metrics.misses += 1;
    }
    return this._launchSingleflight(key, loader, options);
  }

  get(key) {
    const existing = this.store.get(key);
    if (!existing) return undefined;
    if (Date.now() > existing.staleUntil) {
      this.store.delete(key);
      return undefined;
    }
    this._touch(key, existing);
    return existing.value;
  }

  invalidateKey(key) {
    const existed = this.store.delete(key);
    this.pending.delete(key);
    if (existed) {
      this.metrics.invalidations += 1;
    }
    return existed;
  }

  invalidatePrefix(prefix) {
    let removed = 0;
    for (const key of this.store.keys()) {
      if (key.startsWith(prefix)) {
        this.store.delete(key);
        removed += 1;
      }
    }
    for (const key of this.pending.keys()) {
      if (key.startsWith(prefix)) {
        this.pending.delete(key);
      }
    }
    this.metrics.invalidations += removed;
    return removed;
  }

  clear() {
    this.store.clear();
    this.pending.clear();
  }

  getStats() {
    return {
      size: this.store.size,
      maxEntries: this.maxEntries,
      inFlight: this.pending.size,
      ...this.metrics
    };
  }
}

/**
 * Deterministic versioned cache key builder.
 * Separates namespace and canonicalizes object params so key order never creates misses.
 */
export const buildCacheKey = (namespace, scope = {}) => {
  if (!scope || typeof scope !== 'object' || Object.keys(scope).length === 0) {
    return `v1:${namespace}:default`;
  }

  const normalized = {};
  for (const k of Object.keys(scope).sort()) {
    const v = scope[k];
    if (v !== undefined && v !== '') {
      normalized[k] = typeof v === 'string' ? v.trim() : v;
    }
  }

  const serialized = JSON.stringify(normalized);
  if (serialized.length <= 120) {
    return `v1:${namespace}:${serialized}`;
  }
  const digest = crypto.createHash('sha256').update(serialized).digest('hex').slice(0, 24);
  return `v1:${namespace}:h:${digest}`;
};

// Shared bounded server cache instance for hot public read paths & AI context
export const appCache = new BoundedTTLCache({
  maxEntries: 600,
  defaultTtlMs: 60_000,
  defaultSwrMs: 120_000,
  jitterRatio: 0.1,
  defaultTimeoutMs: 10_000
});

export const invalidateCatalogCaches = () => {
  appCache.invalidatePrefix('v1:products:');
  appCache.invalidatePrefix('v1:product:');
  appCache.invalidatePrefix('v1:featured:');
  appCache.invalidatePrefix('v1:categories:');
  appCache.invalidatePrefix('v1:ai_context:');
};

export const invalidateSettingsCaches = () => {
  appCache.invalidatePrefix('v1:settings:');
  appCache.invalidatePrefix('v1:ai_context:');
};

export const invalidateDeliveryCaches = () => {
  appCache.invalidatePrefix('v1:delivery_zones:');
  appCache.invalidatePrefix('v1:ai_context:');
};

export const invalidateCategoryCaches = () => {
  appCache.invalidatePrefix('v1:categories:');
  appCache.invalidatePrefix('v1:products:');
  appCache.invalidatePrefix('v1:featured:');
  appCache.invalidatePrefix('v1:ai_context:');
};
