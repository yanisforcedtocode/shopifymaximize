interface ProductViewRecord {
  productId: number;
  viewdurationMs: number;
  viewDate: string;
}

interface CartTrackInputItem {
  id?: number | string;
  productId?: number | string;
  product_id?: number | string;
  variantId?: number | string;
  variant_id?: number | string;
  quantity?: number;
  [key: string]: unknown;
}

interface CartTrackRecord {
  productId: number;
  variantId?: number;
  quantity: number;
  timestamp: string;
}

interface ShopifyAnalyticsProductMeta {
  id?: number | string;
}

interface ShopifyAnalyticsPageMeta {
  pageType?: string;
  resourceType?: string;
  resourceId?: number | string;
}

interface ShopifyAnalyticsMeta {
  currency?: string;
  product?: ShopifyAnalyticsProductMeta;
  page?: ShopifyAnalyticsPageMeta;
}

interface ShopifyAnalyticsObject {
  meta?: ShopifyAnalyticsMeta;
}

interface ProductTrackingAPI {
  init: () => void;
  flush: () => void;
  getTrackedProducts: () => ProductViewRecord[];
  clearTrackedProducts: () => void;
  extractProductId: () => number | null;
  trackCart: (
    items: CartTrackInputItem | CartTrackInputItem[] | number | null | undefined
  ) => CartTrackRecord[];
  getTrackedCart: () => CartTrackRecord[];
  clearTrackedCart: () => boolean;
}

interface Window {
  ShopifyAnalytics?: ShopifyAnalyticsObject;
  ProductTracking?: ProductTrackingAPI;
}

(function () {
  const STORAGE_KEY = 'shopify_product_tracking';
  const CART_STORAGE_KEY = 'shopify_cart_tracking';
  const MAX_PRODUCTS = 20;
  const MAX_CART_RECORDS = 20;
  const FLUSH_INTERVAL_MS = 5000;
  const META_RETRY_INTERVAL_MS = 200;
  const META_MAX_WAIT_MS = 5000;

  let initialized = false;
  let activeProductId: number | null = null;
  let activeSegmentStartMs: number | null = null;
  let flushTimerId: number | null = null;
  let metaRetryTimerId: number | null = null;

  /**
   * Returns a monotonic timestamp in milliseconds.
   */
  function nowMonotonic(): number {
    if (typeof performance !== 'undefined' && typeof performance.now === 'function') {
      return performance.now();
    }
    return Date.now();
  }

  /**
   * Checks whether localStorage is accessible in the current environment.
   */
  function isStorageAvailable(): boolean {
    try {
      if (typeof window === 'undefined' || !window.localStorage) {
        return false;
      }
      const probeKey = '__product_tracking_probe__';
      window.localStorage.setItem(probeKey, '1');
      window.localStorage.removeItem(probeKey);
      return true;
    } catch (_err) {
      return false;
    }
  }

  /**
   * Validates and normalizes a Shopify product ID.
   */
  function parseValidProductId(rawId: unknown): number | null {
    if (typeof rawId === 'number') {
      return Number.isSafeInteger(rawId) && rawId > 0 ? rawId : null;
    }
    if (typeof rawId === 'string' && /^\d+$/.test(rawId.trim())) {
      const parsed = Number(rawId.trim());
      return Number.isSafeInteger(parsed) && parsed > 0 ? parsed : null;
    }
    return null;
  }

  /**
   * Validates a single ProductViewRecord entry from localStorage.
   */
  function isValidRecord(item: unknown): item is ProductViewRecord {
    if (typeof item !== 'object' || item === null || Array.isArray(item)) {
      return false;
    }
    const candidate = item as Record<string, unknown>;

    const validId = parseValidProductId(candidate.productId) !== null;
    const validDuration =
      typeof candidate.viewdurationMs === 'number' &&
      Number.isFinite(candidate.viewdurationMs) &&
      candidate.viewdurationMs >= 0;
    const validDate =
      typeof candidate.viewDate === 'string' &&
      candidate.viewDate.length > 0 &&
      !Number.isNaN(Date.parse(candidate.viewDate));

    return validId && validDuration && validDate;
  }

  /**
   * Deletes corrupted storage data and recreates a clean empty record array.
   */
  function resetCorruptedStorage<T>(storageKey: string): T[] {
    try {
      window.localStorage.removeItem(storageKey);
      window.localStorage.setItem(storageKey, JSON.stringify([]));
    } catch (_err) {
      // Ignore storage quota or security errors.
    }
    return [];
  }

  /**
   * Removes the single record with the oldest date string in-place.
   */
  function removeOldestByDate<T>(records: T[], getDateString: (item: T) => string): void {
    if (records.length === 0) {
      return;
    }
    let oldestIndex = 0;
    let oldestTimestamp = Date.parse(getDateString(records[0]));

    for (let i = 1; i < records.length; i += 1) {
      const ts = Date.parse(getDateString(records[i]));
      if (ts < oldestTimestamp) {
        oldestTimestamp = ts;
        oldestIndex = i;
      }
    }

    records.splice(oldestIndex, 1);
  }

  /**
   * Persists an array of records to localStorage with QuotaExceededError trimming fallback.
   */
  function writeStorageArray<T>(
    storageKey: string,
    records: T[],
    getDateString: (item: T) => string
  ): void {
    if (!isStorageAvailable()) {
      return;
    }

    const toSave = records.slice();
    try {
      window.localStorage.setItem(storageKey, JSON.stringify(toSave));
    } catch (_err) {
      try {
        if (toSave.length > 1) {
          removeOldestByDate(toSave, getDateString);
          window.localStorage.setItem(storageKey, JSON.stringify(toSave));
        }
      } catch (_retryErr) {
        // Ignore unrecoverable storage errors.
      }
    }
  }

  /**
   * Reads tracked product records from localStorage, resetting if corrupted.
   */
  function readRecords(): ProductViewRecord[] {
    if (!isStorageAvailable()) {
      return [];
    }

    let raw: string | null = null;
    try {
      raw = window.localStorage.getItem(STORAGE_KEY);
    } catch (_err) {
      return [];
    }

    if (raw === null) {
      return [];
    }

    try {
      const parsed: unknown = JSON.parse(raw);
      if (!Array.isArray(parsed)) {
        console.warn('[ProductTracking] Corrupted storage record (not an array). Resetting.');
        return resetCorruptedStorage<ProductViewRecord>(STORAGE_KEY);
      }

      const deduped = new Map<number, ProductViewRecord>();
      for (let i = 0; i < parsed.length; i += 1) {
        const entry = parsed[i];
        if (!isValidRecord(entry)) {
          console.warn('[ProductTracking] Corrupted storage entry detected. Resetting.');
          return resetCorruptedStorage<ProductViewRecord>(STORAGE_KEY);
        }

        const productId = parseValidProductId(entry.productId);
        if (productId === null) {
          return resetCorruptedStorage<ProductViewRecord>(STORAGE_KEY);
        }

        const existing = deduped.get(productId);
        if (!existing) {
          deduped.set(productId, {
            productId,
            viewdurationMs: Math.round(entry.viewdurationMs),
            viewDate: new Date(Date.parse(entry.viewDate)).toISOString(),
          });
        } else {
          const existingTs = Date.parse(existing.viewDate);
          const currentTs = Date.parse(entry.viewDate);
          deduped.set(productId, {
            productId,
            viewdurationMs: existing.viewdurationMs + Math.round(entry.viewdurationMs),
            viewDate: currentTs >= existingTs ? entry.viewDate : existing.viewDate,
          });
        }
      }

      return normalizeAndSortRecords(Array.from(deduped.values()));
    } catch (_err) {
      console.warn('[ProductTracking] Failed to parse storage record. Resetting.');
      return resetCorruptedStorage<ProductViewRecord>(STORAGE_KEY);
    }
  }

  /**
   * Enforces the 20-product cap by evicting the oldest viewDate first,
   * then sorts records in descending order of viewdurationMs.
   */
  function normalizeAndSortRecords(records: ProductViewRecord[]): ProductViewRecord[] {
    const working = records.slice();

    while (working.length > MAX_PRODUCTS) {
      removeOldestByDate(working, function (item) {
        return item.viewDate;
      });
    }

    working.sort(function (a, b) {
      if (b.viewdurationMs !== a.viewdurationMs) {
        return b.viewdurationMs - a.viewdurationMs;
      }
      return Date.parse(b.viewDate) - Date.parse(a.viewDate);
    });

    return working;
  }

  /**
   * Persists the normalized record list to localStorage.
   */
  function writeRecords(records: ProductViewRecord[]): void {
    const normalized = normalizeAndSortRecords(records);
    writeStorageArray(STORAGE_KEY, normalized, function (item) {
      return item.viewDate;
    });
  }

  /**
   * Validates a single CartTrackRecord entry from localStorage.
   */
  function isValidCartRecord(item: unknown): item is CartTrackRecord {
    if (typeof item !== 'object' || item === null || Array.isArray(item)) {
      return false;
    }
    const candidate = item as Record<string, unknown>;

    const validProductId = parseValidProductId(candidate.productId) !== null;
    const validVariantId =
      candidate.variantId === undefined || parseValidProductId(candidate.variantId) !== null;
    const validQuantity =
      typeof candidate.quantity === 'number' &&
      Number.isSafeInteger(candidate.quantity) &&
      candidate.quantity > 0;
    const validTimestamp =
      typeof candidate.timestamp === 'string' &&
      candidate.timestamp.length > 0 &&
      !Number.isNaN(Date.parse(candidate.timestamp));

    return validProductId && validVariantId && validQuantity && validTimestamp;
  }

  /**
   * Returns true when the raw localStorage string for cart tracking is corrupted
   * (missing, not valid JSON, not an array, or contains any invalid entry).
   * A missing key (null) is NOT considered corruption — it just means no data yet.
   */
  /** Matches a positive integer with no leading zeros (e.g. Shopify product/variant IDs). */
  const PRODUCT_ID_RE = /^[1-9]\d*$/;

  function isCartStorageCorrupted(raw: string | null): boolean {
    if (raw === null) {
      return false; // Key absent → not corrupted, just empty.
    }
    try {
      const parsed: unknown = JSON.parse(raw);
      if (!Array.isArray(parsed)) {
        return true;
      }
      for (let i = 0; i < parsed.length; i += 1) {
        const entry = parsed[i] as Record<string, unknown>;
        // Regex guard: productId must be a positive integer (numeric or string form).
        const rawId = entry && entry.productId;
        const idStr = typeof rawId === 'number' ? String(rawId) : rawId;
        if (typeof idStr !== 'string' || !PRODUCT_ID_RE.test(idStr)) {
          return true;
        }
        if (!isValidCartRecord(entry)) {
          return true;
        }
      }
      return false;
    } catch (_err) {
      return true; // Unparseable JSON → corrupted.
    }
  }

  /**
   * Enforces the 20-record cap on cart tracking entries, removing the oldest first.
   */
  function trimCartRecords(records: CartTrackRecord[]): CartTrackRecord[] {
    const working = records.slice();
    while (working.length > MAX_CART_RECORDS) {
      removeOldestByDate(working, function (item) {
        return item.timestamp;
      });
    }
    return working;
  }

  /**
   * Reads tracked add-to-cart records from localStorage, resetting if corrupted.
   */
  function readCartRecords(): CartTrackRecord[] {
    if (!isStorageAvailable()) {
      return [];
    }

    let raw: string | null = null;
    try {
      raw = window.localStorage.getItem(CART_STORAGE_KEY);
    } catch (_err) {
      return [];
    }

    if (raw === null) {
      return [];
    }

    try {
      const parsed: unknown = JSON.parse(raw);
      if (!Array.isArray(parsed)) {
        console.warn('[ProductTracking] Corrupted cart storage record (not an array). Resetting.');
        return resetCorruptedStorage<CartTrackRecord>(CART_STORAGE_KEY);
      }

      const validated: CartTrackRecord[] = [];
      for (let i = 0; i < parsed.length; i += 1) {
        const entry = parsed[i];
        if (!isValidCartRecord(entry)) {
          console.warn('[ProductTracking] Corrupted cart storage entry detected. Resetting.');
          return resetCorruptedStorage<CartTrackRecord>(CART_STORAGE_KEY);
        }

        const productId = parseValidProductId(entry.productId);
        if (productId === null) {
          return resetCorruptedStorage<CartTrackRecord>(CART_STORAGE_KEY);
        }

        const variantId =
          entry.variantId !== undefined ? parseValidProductId(entry.variantId) : null;
        const normalizedEntry: CartTrackRecord = {
          productId,
          quantity: entry.quantity,
          timestamp: new Date(Date.parse(entry.timestamp)).toISOString(),
        };
        if (variantId !== null) {
          normalizedEntry.variantId = variantId;
        }
        validated.push(normalizedEntry);
      }

      return trimCartRecords(validated);
    } catch (_err) {
      console.warn('[ProductTracking] Failed to parse cart storage record. Resetting.');
      return resetCorruptedStorage<CartTrackRecord>(CART_STORAGE_KEY);
    }
  }

  /**
   * Records one or more add-to-cart items in localStorage under shopify_cart_tracking,
   * attaching a timestamp and removing the oldest record first when exceeding 20 records.
   */
  function trackCart(
    input: CartTrackInputItem | CartTrackInputItem[] | number | null | undefined
  ): CartTrackRecord[] {
    try {
      const records = readCartRecords();
      const rawList: Array<CartTrackInputItem | number> = Array.isArray(input)
        ? input
        : input !== null && input !== undefined
          ? [input]
          : [];

      let changed = false;
      for (let i = 0; i < rawList.length; i += 1) {
        const entry = rawList[i];
        let productId: number | null = null;
        let variantId: number | null = null;
        let quantity = 1;

        if (typeof entry === 'number') {
          productId = parseValidProductId(entry);
        } else if (typeof entry === 'object' && entry !== null) {
          productId = parseValidProductId(
            entry.product_id !== undefined
              ? entry.product_id
              : entry.productId !== undefined
                ? entry.productId
                : entry.id
          );
          variantId = parseValidProductId(
            entry.variant_id !== undefined ? entry.variant_id : entry.variantId
          );
          if (
            typeof entry.quantity === 'number' &&
            Number.isSafeInteger(entry.quantity) &&
            entry.quantity > 0
          ) {
            quantity = entry.quantity;
          }
        }

        if (productId === null) {
          continue;
        }

        const newRecord: CartTrackRecord = {
          productId,
          quantity,
          timestamp: new Date().toISOString(),
        };
        if (variantId !== null) {
          newRecord.variantId = variantId;
        }

        records.push(newRecord);
        changed = true;
      }

      const trimmed = trimCartRecords(records);
      if (changed) {
        writeStorageArray(CART_STORAGE_KEY, trimmed, function (item) {
          return item.timestamp;
        });
      }
      return trimmed;
    } catch (_err) {
      return [];
    }
  }

  /**
   * Returns true when the current page URL indicates a Shopify product page.
   */
  function isProductPage(): boolean {
    try {
      return window.location.pathname.includes('/products/') || window.location.href.includes('/products/');
    } catch (_err) {
      return false;
    }
  }

  /**
   * Extracts the Shopify product ID from window.ShopifyAnalytics.meta.
   */
  function extractProductId(): number | null {
    try {
      const meta = window.ShopifyAnalytics && window.ShopifyAnalytics.meta;
      if (!meta) {
        return null;
      }

      const fromProduct = parseValidProductId(meta.product && meta.product.id);
      if (fromProduct !== null) {
        return fromProduct;
      }

      if (meta.page && meta.page.resourceType === 'product') {
        return parseValidProductId(meta.page.resourceId);
      }

      return null;
    } catch (_err) {
      return null;
    }
  }

  /**
   * Updates (or creates) a product record by adding elapsed ms and renewing viewDate.
   */
  function recordProductView(productId: number, additionalDurationMs: number): void {
    const safeDeltaMs =
      Number.isFinite(additionalDurationMs) && additionalDurationMs > 0
        ? Math.round(additionalDurationMs)
        : 0;
    const nowIso = new Date().toISOString();

    const records = readRecords();
    let found = false;

    for (let i = 0; i < records.length; i += 1) {
      if (records[i].productId === productId) {
        records[i] = {
          productId,
          viewdurationMs: records[i].viewdurationMs + safeDeltaMs,
          viewDate: nowIso,
        };
        found = true;
        break;
      }
    }

    if (!found) {
      records.push({
        productId,
        viewdurationMs: safeDeltaMs,
        viewDate: nowIso,
      });
    }

    writeRecords(records);
  }

  /**
   * Flushes any accumulated visible view time for the active product to localStorage.
   */
  function flushActiveDuration(): void {
    if (activeProductId === null) {
      return;
    }

    let elapsedMs = 0;
    const now = nowMonotonic();

    if (activeSegmentStartMs !== null) {
      elapsedMs = Math.max(0, Math.round(now - activeSegmentStartMs));
      activeSegmentStartMs = document.visibilityState === 'visible' ? now : null;
    }

    if (elapsedMs > 0) {
      recordProductView(activeProductId, elapsedMs);
    }
  }

  /**
   * Starts tracking view duration for the resolved product ID.
   */
  function startTracking(productId: number): void {
    if (activeProductId === productId) {
      return;
    }

    activeProductId = productId;
    activeSegmentStartMs = document.visibilityState === 'visible' ? nowMonotonic() : null;

    // Register or renew the product immediately on visit.
    recordProductView(productId, 0);

    if (flushTimerId !== null) {
      window.clearInterval(flushTimerId);
    }
    flushTimerId = window.setInterval(function () {
      if (document.visibilityState === 'visible') {
        flushActiveDuration();
      }
    }, FLUSH_INTERVAL_MS);
  }

  /**
   * Handles tab visibility changes so background tab time is not counted.
   */
  function handleVisibilityChange(): void {
    if (activeProductId === null) {
      return;
    }

    if (document.visibilityState === 'hidden') {
      flushActiveDuration();
      activeSegmentStartMs = null;
    } else if (document.visibilityState === 'visible') {
      if (activeSegmentStartMs === null) {
        activeSegmentStartMs = nowMonotonic();
      }
    }
  }

  /**
   * Handles pagehide/beforeunload events to persist remaining view duration.
   */
  function handlePageExit(): void {
    flushActiveDuration();
    activeSegmentStartMs = null;
  }

  /**
   * Handles pageshow (including bfcache restores) to resume timing cleanly.
   */
  function handlePageShow(event: PageTransitionEvent): void {
    if (event.persisted && activeProductId !== null) {
      activeSegmentStartMs = document.visibilityState === 'visible' ? nowMonotonic() : null;
      recordProductView(activeProductId, 0);
    }
  }

  /**
   * Attempts to resolve the product ID, retrying briefly if ShopifyAnalytics loads late.
   */
  function resolveAndTrackProduct(): void {
    if (!isProductPage()) {
      return;
    }

    const immediateId = extractProductId();
    if (immediateId !== null) {
      startTracking(immediateId);
      return;
    }

    const startedAt = nowMonotonic();
    if (metaRetryTimerId !== null) {
      window.clearInterval(metaRetryTimerId);
    }

    metaRetryTimerId = window.setInterval(function () {
      const resolvedId = extractProductId();
      if (resolvedId !== null) {
        if (metaRetryTimerId !== null) {
          window.clearInterval(metaRetryTimerId);
          metaRetryTimerId = null;
        }
        startTracking(resolvedId);
        return;
      }

      if (nowMonotonic() - startedAt >= META_MAX_WAIT_MS) {
        if (metaRetryTimerId !== null) {
          window.clearInterval(metaRetryTimerId);
          metaRetryTimerId = null;
        }
      }
    }, META_RETRY_INTERVAL_MS);
  }

  /**
   * Initializes background product tracking listeners and starts tracking if on a product page.
   */
  function init(): void {
    if (typeof window === 'undefined' || typeof document === 'undefined') {
      return;
    }

    if (!initialized) {
      initialized = true;
      document.addEventListener('visibilitychange', handleVisibilityChange);
      window.addEventListener('pagehide', handlePageExit);
      window.addEventListener('beforeunload', handlePageExit);
      window.addEventListener('pageshow', handlePageShow);
    }

    // Validate existing storage on startup so corrupted records are repaired immediately.
    readRecords();
    readCartRecords();
    resolveAndTrackProduct();
  }

  /**
   * Returns all tracked products sorted in descending order of viewdurationMs.
   */
  function getTrackedProducts(): ProductViewRecord[] {
    return readRecords();
  }

  /**
   * Clears all tracked products from localStorage.
   */
  function clearTrackedProducts(): void {
    activeSegmentStartMs = document.visibilityState === 'visible' ? nowMonotonic() : null;
    resetCorruptedStorage<ProductViewRecord>(STORAGE_KEY);
  }

  /**
   * Returns all tracked add-to-cart records from localStorage.
   */
  function getTrackedCart(): CartTrackRecord[] {
    return readCartRecords();
  }

  /**
   * Clears cart tracking storage ONLY if the data is corrupted.
   * Returns true if storage was reset, false if it was left intact.
   */
  function clearTrackedCart(): boolean {
    if (!isStorageAvailable()) {
      return false;
    }
    let raw: string | null = null;
    try {
      raw = window.localStorage.getItem(CART_STORAGE_KEY);
    } catch (_err) {
      return false;
    }
    if (isCartStorageCorrupted(raw)) {
      resetCorruptedStorage<CartTrackRecord>(CART_STORAGE_KEY);
      return true;
    }
    return false;
  }

  window.ProductTracking = {
    init,
    flush: flushActiveDuration,
    getTrackedProducts,
    clearTrackedProducts,
    extractProductId,
    trackCart,
    getTrackedCart,
    clearTrackedCart,
  };

  if (typeof document !== 'undefined') {
    if (document.readyState === 'loading') {
      document.addEventListener('DOMContentLoaded', init);
    } else {
      init();
    }
  }
})();
