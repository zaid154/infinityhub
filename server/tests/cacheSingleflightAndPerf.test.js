import test from 'node:test';
import assert from 'node:assert/strict';
import {
  BoundedTTLCache,
  buildCacheKey,
  appCache,
  invalidateCatalogCaches,
  invalidateSettingsCaches,
  invalidateDeliveryCaches
} from '../utils/cache.js';

const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

test('50 concurrent identical reads coalesce to exactly 1 upstream compute/DB call (cache stampede defense)', async () => {
  const cache = new BoundedTTLCache({
    maxEntries: 100,
    defaultTtlMs: 5000,
    defaultSwrMs: 5000,
    jitterRatio: 0
  });

  let upstreamCalls = 0;
  const loader = async () => {
    upstreamCalls += 1;
    await delay(40);
    return { items: ['ThinkPad T14', 'Latitude 5420'], stamp: upstreamCalls };
  };

  const key = buildCacheKey('products', { page: 1, limit: 12, category: 'laptop' });

  const startCold = performance.now();
  const concurrentResults = await Promise.all(
    Array.from({ length: 50 }, () => cache.getOrLoad(key, loader))
  );
  const coldElapsedMs = performance.now() - startCold;

  assert.equal(upstreamCalls, 1, 'Expected 50 concurrent calls to trigger exactly 1 upstream fetch');
  for (const res of concurrentResults) {
    assert.deepEqual(res.items, ['ThinkPad T14', 'Latitude 5420']);
    assert.equal(res.stamp, 1);
  }

  const statsAfterCold = cache.getStats();
  assert.equal(statsAfterCold.misses, 1);
  assert.equal(statsAfterCold.coalesced, 49);
  assert.equal(statsAfterCold.inFlight, 0);

  // Measure subsequent warm hit latency under 50 reads
  const startWarm = performance.now();
  await Promise.all(Array.from({ length: 50 }, () => cache.getOrLoad(key, loader)));
  const warmElapsedMs = performance.now() - startWarm;

  assert.equal(upstreamCalls, 1, 'Warm hits must not invoke upstream loader');
  assert.ok(warmElapsedMs < coldElapsedMs, `Expected warm hits (${warmElapsedMs.toFixed(2)}ms) < cold (${coldElapsedMs.toFixed(2)}ms)`);
});

test('Transient loader failures clean up singleflight state and recover immediately on next call', async () => {
  const cache = new BoundedTTLCache({ maxEntries: 50, jitterRatio: 0 });
  let attempt = 0;

  const flakyLoader = async () => {
    attempt += 1;
    await delay(15);
    if (attempt === 1) {
      throw new Error('Simulated transient MongoDB timeout');
    }
    return { recovered: true, attempt };
  };

  const settled = await Promise.allSettled(
    Array.from({ length: 20 }, () => cache.getOrLoad('v1:test:flaky', flakyLoader))
  );

  assert.equal(attempt, 1);
  assert.ok(settled.every((s) => s.status === 'rejected'));
  assert.equal(cache.getStats().inFlight, 0, 'Pending slot must clear cleanly on failure');
  assert.equal(cache.getStats().errors, 1);

  const recovered = await cache.getOrLoad('v1:test:flaky', flakyLoader);
  assert.deepEqual(recovered, { recovered: true, attempt: 2 });
  assert.equal(cache.getStats().inFlight, 0);
});

test('Slow upstream loader respects timeout budget and releases in-flight lock', async () => {
  const cache = new BoundedTTLCache({ maxEntries: 20, defaultTimeoutMs: 60, jitterRatio: 0 });

  await assert.rejects(
    () => cache.getOrLoad('v1:test:slow', async () => {
      await delay(200);
      return 'too-late';
    }),
    /timed out/
  );
  assert.equal(cache.getStats().inFlight, 0);
});

test('Stale-While-Revalidate serves stale immediately and triggers a single background refresh', async () => {
  const cache = new BoundedTTLCache({
    maxEntries: 50,
    defaultTtlMs: 30,
    defaultSwrMs: 300,
    jitterRatio: 0
  });

  let version = 0;
  const loader = async () => {
    version += 1;
    await delay(20);
    return { version };
  };

  const first = await cache.getOrLoad('v1:swr:item', loader);
  assert.equal(first.version, 1);

  // Advance past freshUntil (30ms) while still inside staleUntil (330ms)
  await delay(50);

  const [staleA, staleB, staleC] = await Promise.all([
    cache.getOrLoad('v1:swr:item', loader),
    cache.getOrLoad('v1:swr:item', loader),
    cache.getOrLoad('v1:swr:item', loader)
  ]);

  assert.equal(staleA.version, 1);
  assert.equal(staleB.version, 1);
  assert.equal(staleC.version, 1);

  // Wait for background revalidation to settle
  await delay(40);
  assert.equal(version, 2, 'Background SWR must refresh upstream at most once');

  const refreshed = await cache.getOrLoad('v1:swr:item', loader);
  assert.equal(refreshed.version, 2);
});

test('Bounded LRU cap evicts least recently used keys and respects access promotion', async () => {
  const cache = new BoundedTTLCache({ maxEntries: 10, defaultTtlMs: 60_000, jitterRatio: 0 });

  for (let i = 0; i < 10; i += 1) {
    await cache.getOrLoad(`k:${i}`, async () => i);
  }
  // Touch k:0 so it becomes most recently used; k:1 becomes oldest
  const touched = await cache.getOrLoad('k:0', async () => 999);
  assert.equal(touched, 0);

  // Insert 2 more keys -> should evict k:1 and k:2, preserving k:0
  await cache.getOrLoad('k:10', async () => 10);
  await cache.getOrLoad('k:11', async () => 11);

  assert.equal(cache.getStats().size, 10);
  assert.equal(cache.get('k:0'), 0);
  assert.equal(cache.get('k:1'), undefined);
  assert.equal(cache.get('k:2'), undefined);
});

test('Canonical scoped key builder isolates namespaces and invalidation helpers clear targeted scopes only', async () => {
  appCache.clear();

  const kProdA = buildCacheKey('products', { limit: 12, category: 'laptop' });
  const kProdB = buildCacheKey('products', { category: 'laptop', limit: 12 });
  assert.equal(kProdA, kProdB, 'Canonical cache key must be order-independent');

  const kSettings = buildCacheKey('settings', { scope: 'public' });
  const kDelivery = buildCacheKey('delivery_zones', { active: true });

  await appCache.getOrLoad(kProdA, async () => ['p1']);
  await appCache.getOrLoad(kSettings, async () => ({ brand_name: 'X' }));
  await appCache.getOrLoad(kDelivery, async () => [{ zone_name: 'NCR' }]);

  invalidateCatalogCaches();
  assert.equal(appCache.get(kProdA), undefined);
  assert.deepEqual(appCache.get(kSettings), { brand_name: 'X' });
  assert.deepEqual(appCache.get(kDelivery), [{ zone_name: 'NCR' }]);

  invalidateSettingsCaches();
  assert.equal(appCache.get(kSettings), undefined);
  assert.deepEqual(appCache.get(kDelivery), [{ zone_name: 'NCR' }]);

  invalidateDeliveryCaches();
  assert.equal(appCache.get(kDelivery), undefined);
  appCache.clear();
});
