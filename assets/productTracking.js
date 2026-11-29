"use strict";
(function () {
    const STORAGE_KEY = 'shopify_product_tracking';
    const MAX_PRODUCTS = 20;
    const FLUSH_INTERVAL_MS = 5000;
    const META_RETRY_INTERVAL_MS = 200;
    const META_MAX_WAIT_MS = 5000;
    let initialized = false;
    let activeProductId = null;
    let activeSegmentStartMs = null;
    let flushTimerId = null;
    let metaRetryTimerId = null;
    /**
     * Returns a monotonic timestamp in milliseconds.
     */
    function nowMonotonic() {
        if (typeof performance !== 'undefined' && typeof performance.now === 'function') {
            return performance.now();
        }
        return Date.now();
    }
    /**
     * Checks whether localStorage is accessible in the current environment.
     */
    function isStorageAvailable() {
        try {
            if (typeof window === 'undefined' || !window.localStorage) {
                return false;
            }
            const probeKey = '__product_tracking_probe__';
            window.localStorage.setItem(probeKey, '1');
            window.localStorage.removeItem(probeKey);
            return true;
        }
        catch (_err) {
            return false;
        }
    }
    /**
     * Validates and normalizes a Shopify product ID.
     */
    function parseValidProductId(rawId) {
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
    function isValidRecord(item) {
        if (typeof item !== 'object' || item === null || Array.isArray(item)) {
            return false;
        }
        const candidate = item;
        const validId = parseValidProductId(candidate.productId) !== null;
        const validDuration = typeof candidate.viewdurationMs === 'number' &&
            Number.isFinite(candidate.viewdurationMs) &&
            candidate.viewdurationMs >= 0;
        const validDate = typeof candidate.viewDate === 'string' &&
            candidate.viewDate.length > 0 &&
            !Number.isNaN(Date.parse(candidate.viewDate));
        return validId && validDuration && validDate;
    }
    /**
     * Deletes corrupted storage data and recreates a clean empty record array.
     */
    function resetCorruptedStorage() {
        try {
            window.localStorage.removeItem(STORAGE_KEY);
            window.localStorage.setItem(STORAGE_KEY, JSON.stringify([]));
        }
        catch (_err) {
            // Ignore storage quota or security errors.
        }
        return [];
    }
    /**
     * Reads tracked product records from localStorage, resetting if corrupted.
     */
    function readRecords() {
        if (!isStorageAvailable()) {
            return [];
        }
        let raw = null;
        try {
            raw = window.localStorage.getItem(STORAGE_KEY);
        }
        catch (_err) {
            return [];
        }
        if (raw === null) {
            return [];
        }
        try {
            const parsed = JSON.parse(raw);
            if (!Array.isArray(parsed)) {
                console.warn('[ProductTracking] Corrupted storage record (not an array). Resetting.');
                return resetCorruptedStorage();
            }
            const deduped = new Map();
            for (let i = 0; i < parsed.length; i += 1) {
                const entry = parsed[i];
                if (!isValidRecord(entry)) {
                    console.warn('[ProductTracking] Corrupted storage entry detected. Resetting.');
                    return resetCorruptedStorage();
                }
                const productId = parseValidProductId(entry.productId);
                if (productId === null) {
                    return resetCorruptedStorage();
                }
                const existing = deduped.get(productId);
                if (!existing) {
                    deduped.set(productId, {
                        productId,
                        viewdurationMs: Math.round(entry.viewdurationMs),
                        viewDate: new Date(Date.parse(entry.viewDate)).toISOString(),
                    });
                }
                else {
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
        }
        catch (_err) {
            console.warn('[ProductTracking] Failed to parse storage record. Resetting.');
            return resetCorruptedStorage();
        }
    }
    /**
     * Removes the single record with the oldest viewDate in-place.
     */
    function removeOldestRecord(records) {
        if (records.length === 0) {
            return;
        }
        let oldestIndex = 0;
        let oldestTimestamp = Date.parse(records[0].viewDate);
        for (let i = 1; i < records.length; i += 1) {
            const ts = Date.parse(records[i].viewDate);
            if (ts < oldestTimestamp) {
                oldestTimestamp = ts;
                oldestIndex = i;
            }
        }
        records.splice(oldestIndex, 1);
    }
    /**
     * Enforces the 20-product cap by evicting the oldest viewDate first,
     * then sorts records in descending order of viewdurationMs.
     */
    function normalizeAndSortRecords(records) {
        const working = records.slice();
        while (working.length > MAX_PRODUCTS) {
            removeOldestRecord(working);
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
    function writeRecords(records) {
        if (!isStorageAvailable()) {
            return;
        }
        const normalized = normalizeAndSortRecords(records);
        try {
            window.localStorage.setItem(STORAGE_KEY, JSON.stringify(normalized));
        }
        catch (_err) {
            // Handle QuotaExceededError by trimming the oldest entry and retrying once.
            try {
                if (normalized.length > 1) {
                    removeOldestRecord(normalized);
                    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(normalized));
                }
            }
            catch (_retryErr) {
                // Ignore unrecoverable storage errors.
            }
        }
    }
    /**
     * Returns true when the current page URL indicates a Shopify product page.
     */
    function isProductPage() {
        try {
            return window.location.pathname.includes('/products/') || window.location.href.includes('/products/');
        }
        catch (_err) {
            return false;
        }
    }
    /**
     * Extracts the Shopify product ID from window.ShopifyAnalytics.meta.
     */
    function extractProductId() {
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
        }
        catch (_err) {
            return null;
        }
    }
    /**
     * Updates (or creates) a product record by adding elapsed ms and renewing viewDate.
     */
    function recordProductView(productId, additionalDurationMs) {
        const safeDeltaMs = Number.isFinite(additionalDurationMs) && additionalDurationMs > 0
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
    function flushActiveDuration() {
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
    function startTracking(productId) {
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
    function handleVisibilityChange() {
        if (activeProductId === null) {
            return;
        }
        if (document.visibilityState === 'hidden') {
            flushActiveDuration();
            activeSegmentStartMs = null;
        }
        else if (document.visibilityState === 'visible') {
            if (activeSegmentStartMs === null) {
                activeSegmentStartMs = nowMonotonic();
            }
        }
    }
    /**
     * Handles pagehide/beforeunload events to persist remaining view duration.
     */
    function handlePageExit() {
        flushActiveDuration();
        activeSegmentStartMs = null;
    }
    /**
     * Handles pageshow (including bfcache restores) to resume timing cleanly.
     */
    function handlePageShow(event) {
        if (event.persisted && activeProductId !== null) {
            activeSegmentStartMs = document.visibilityState === 'visible' ? nowMonotonic() : null;
            recordProductView(activeProductId, 0);
        }
    }
    /**
     * Attempts to resolve the product ID, retrying briefly if ShopifyAnalytics loads late.
     */
    function resolveAndTrackProduct() {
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
    function init() {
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
        resolveAndTrackProduct();
    }
    /**
     * Returns all tracked products sorted in descending order of viewdurationMs.
     */
    function getTrackedProducts() {
        return readRecords();
    }
    /**
     * Clears all tracked products from localStorage.
     */
    function clearTrackedProducts() {
        activeSegmentStartMs = document.visibilityState === 'visible' ? nowMonotonic() : null;
        resetCorruptedStorage();
    }
    window.ProductTracking = {
        init,
        flush: flushActiveDuration,
        getTrackedProducts,
        clearTrackedProducts,
        extractProductId,
    };
    if (typeof document !== 'undefined') {
        if (document.readyState === 'loading') {
            document.addEventListener('DOMContentLoaded', init);
        }
        else {
            init();
        }
    }
})();
