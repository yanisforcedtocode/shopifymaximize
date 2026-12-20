"use strict";
/* =============================================================================
 * script--moobiRelatedCollections.ts  →  assets/script--moobiRelatedCollections.js
 * [CUSTOM] <moobi-related-collections> — sections/moobi-related-collections.liquid (product pages).
 *
 * Shows the smart collections related to the current product, closest first, as links.
 * Collections without an image (most have none in Shopify yet — see known issue) are shown as
 * text pills first, then get their first product's image from
 * /collections/{handle}/products.json?limit=1 (cached per session).
 * Data: moobiQueries.smtCollectionVectorSearch(product.handle) — moobinavi
 * GET /api/carWashNavi/vSmtCollections?collectionQ=<handle> (script--moobiQueries.ts, loaded on
 * every page by snippets/background-functions.liquid).
 * The request starts when the section comes near the viewport; the element stays hidden when
 * there is nothing to show (no results, or moobinavi unreachable — see known issue: CORS only
 * allows https://www.mymoobi.com; dev themes fall back to MoobiQueries.localHost).
 *
 * Markup:
 *   <moobi-related-collections hidden data-product-handle="{{ product.handle }}" data-limit="8">
 *     …heading…
 *     <ul data-related-list></ul>
 *   Theme editor: no hidden attribute, plus [data-related-placeholder] items/note — removed on results.
 *   </moobi-related-collections>
 * ========================================================================== */
var __awaiter = (this && this.__awaiter) || function (thisArg, _arguments, P, generator) {
    function adopt(value) { return value instanceof P ? value : new P(function (resolve) { resolve(value); }); }
    return new (P || (P = Promise))(function (resolve, reject) {
        function fulfilled(value) { try { step(generator.next(value)); } catch (e) { reject(e); } }
        function rejected(value) { try { step(generator["throw"](value)); } catch (e) { reject(e); } }
        function step(result) { result.done ? resolve(result.value) : adopt(result.value).then(fulfilled, rejected); }
        step((generator = generator.apply(thisArg, _arguments || [])).next());
    });
};
class MoobiRelatedCollections extends HTMLElement {
    constructor() {
        super(...arguments);
        this.observer = null;
        this.started = false;
        /** Text pills (collections without an image) get their first product's image, in parallel. */
        this.fillMissingImages = (links, items) => __awaiter(this, void 0, void 0, function* () {
            yield Promise.all(links.map((collection, index) => __awaiter(this, void 0, void 0, function* () {
                var _a;
                if (collection.image)
                    return;
                const link = (_a = items[index]) === null || _a === void 0 ? void 0 : _a.querySelector('a');
                if (!link)
                    return;
                try {
                    const src = yield MoobiRelatedCollections.fallbackImage(collection.handle);
                    if (src && link.isConnected)
                        MoobiRelatedCollections.addImage(link, src);
                }
                catch (error) {
                    console.warn(`[moobi-related-collections] fallback image for "${collection.handle}" failed`, error);
                }
            })));
        });
        this.load = () => __awaiter(this, void 0, void 0, function* () {
            var _a;
            if (this.started)
                return;
            this.started = true;
            const productHandle = this.dataset.productHandle || '';
            const limit = Number(this.dataset.limit) || MoobiRelatedCollections.DEFAULT_LIMIT;
            const list = this.querySelector('[data-related-list]');
            if (!productHandle || !list)
                return;
            if (typeof moobiQueries === 'undefined') {
                console.warn('[moobi-related-collections] moobiQueries not available (script--moobiQueries.js)');
                return;
            }
            const links = MoobiRelatedCollections.toLinks(yield moobiQueries.smtCollectionVectorSearch(productHandle), limit);
            if (!links.length) {
                if ((_a = window.Shopify) === null || _a === void 0 ? void 0 : _a.designMode)
                    console.info(`[moobi-related-collections] no results for "${productHandle}" (placeholders kept in the theme editor)`);
                return;
            }
            this.querySelectorAll('[data-related-placeholder]').forEach((el) => el.remove());
            const items = links.map(MoobiRelatedCollections.createItem);
            list.replaceChildren(...items);
            this.hidden = false;
            void this.fillMissingImages(links, items);
        });
    }
    connectedCallback() {
        var _a;
        if (this.started)
            return;
        if (!('IntersectionObserver' in window)) {
            void this.load();
            return;
        }
        this.observer = new IntersectionObserver((entries) => {
            var _a;
            if (entries.some((entry) => entry.isIntersecting)) {
                (_a = this.observer) === null || _a === void 0 ? void 0 : _a.disconnect();
                void this.load();
            }
        }, { rootMargin: '300px 0px' });
        // Observe the wrapper: this element is display:none while hidden and would never intersect
        this.observer.observe((_a = this.parentElement) !== null && _a !== void 0 ? _a : this);
    }
    disconnectedCallback() {
        var _a;
        (_a = this.observer) === null || _a === void 0 ? void 0 : _a.disconnect();
        this.observer = null;
    }
    /**
     * Image of the collection's first product — the same fallback Shopify uses for
     * collection.featured_image. '' when the collection has no product image.
     */
    // A static method, not an async arrow field: tsc (es2016) emits a global `var _a` class alias
    // for async static arrow fields, which collides across these non-module scripts.
    static fallbackImage(handle) {
        return __awaiter(this, void 0, void 0, function* () {
            var _a, _b;
            const cached = MoobiRelatedCollections.readFallbackCache()[handle];
            if (typeof cached === 'string')
                return cached;
            const url = `${MoobiRelatedCollections.storefrontRoot()}collections/${encodeURIComponent(handle)}/products.json?limit=1`;
            const response = yield fetch(url);
            if (!response.ok)
                return ''; // not cached: may be a temporary error
            const json = yield response.json();
            const product = Array.isArray(json === null || json === void 0 ? void 0 : json.products) ? json.products[0] : null;
            const src = typeof ((_b = (_a = product === null || product === void 0 ? void 0 : product.images) === null || _a === void 0 ? void 0 : _a[0]) === null || _b === void 0 ? void 0 : _b.src) === 'string' ? product.images[0].src : '';
            MoobiRelatedCollections.writeFallbackCache(handle, src);
            return src;
        });
    }
}
MoobiRelatedCollections.elementName = 'moobi-related-collections';
MoobiRelatedCollections.DEFAULT_LIMIT = 8;
/** Thumbnail width requested from the Shopify CDN (≈3× the 32px display size). */
MoobiRelatedCollections.THUMBNAIL_WIDTH = 96;
/** sessionStorage: collection handle → fallback image src ('' = the collection has none). */
MoobiRelatedCollections.FALLBACK_CACHE_KEY = 'moobi-related-collections.fallback-images';
MoobiRelatedCollections.register = () => {
    if (!customElements.get(MoobiRelatedCollections.elementName)) {
        customElements.define(MoobiRelatedCollections.elementName, MoobiRelatedCollections);
    }
};
MoobiRelatedCollections.storefrontRoot = () => {
    var _a, _b;
    const root = (_b = (_a = window.Shopify) === null || _a === void 0 ? void 0 : _a.routes) === null || _b === void 0 ? void 0 : _b.root;
    return typeof root === 'string' && root ? root : '/';
};
/** Shopify CDN image URL at a given width (keeps existing query parameters, e.g. ?v=). */
MoobiRelatedCollections.imageUrl = (src, width) => {
    const separator = src.includes('?') ? '&' : '?';
    return `${src}${separator}width=${width}`;
};
/** moobinavi hits → links, closest first, without duplicates or hits missing a handle. */
MoobiRelatedCollections.toLinks = (response, limit) => {
    const hits = Array.isArray(response === null || response === void 0 ? void 0 : response.data) ? [...response.data] : [];
    const seen = new Set();
    return hits
        .sort((a, b) => { var _a, _b; return ((_a = a.vector_distance) !== null && _a !== void 0 ? _a : 0) - ((_b = b.vector_distance) !== null && _b !== void 0 ? _b : 0); })
        .map((hit) => hit.document)
        .filter((doc) => {
        if (!(doc === null || doc === void 0 ? void 0 : doc.handle) || seen.has(doc.handle))
            return false;
        seen.add(doc.handle);
        return true;
    })
        .slice(0, limit)
        .map((doc) => {
        var _a;
        return ({
            handle: doc.handle,
            title: doc.title || doc.handle,
            url: `${MoobiRelatedCollections.storefrontRoot()}collections/${encodeURIComponent(doc.handle)}`,
            image: ((_a = doc.image) === null || _a === void 0 ? void 0 : _a.src) ? { src: doc.image.src, alt: doc.image.alt || '' } : null
        });
    });
};
/** Puts the thumbnail first in the pill and drops the text-only modifier. */
MoobiRelatedCollections.addImage = (link, src) => {
    const image = document.createElement('img');
    image.className = 'moobi-related-collections__image';
    image.src = MoobiRelatedCollections.imageUrl(src, MoobiRelatedCollections.THUMBNAIL_WIDTH);
    image.alt = '';
    image.width = 32;
    image.height = 32;
    image.loading = 'lazy';
    image.decoding = 'async';
    link.prepend(image);
    link.classList.remove('moobi-related-collections__link--text');
};
MoobiRelatedCollections.createItem = (collection) => {
    const item = document.createElement('li');
    const link = document.createElement('a');
    link.className = 'moobi-related-collections__link';
    link.href = collection.url;
    const title = document.createElement('span');
    title.textContent = collection.title;
    link.appendChild(title);
    if (collection.image) {
        MoobiRelatedCollections.addImage(link, collection.image.src);
    }
    else {
        link.classList.add('moobi-related-collections__link--text');
    }
    item.appendChild(link);
    return item;
};
MoobiRelatedCollections.readFallbackCache = () => {
    try {
        const cache = JSON.parse(sessionStorage.getItem(MoobiRelatedCollections.FALLBACK_CACHE_KEY) || '{}');
        return cache && typeof cache === 'object' ? cache : {};
    }
    catch (_a) {
        return {};
    }
};
MoobiRelatedCollections.writeFallbackCache = (handle, src) => {
    try {
        const cache = MoobiRelatedCollections.readFallbackCache();
        cache[handle] = src;
        sessionStorage.setItem(MoobiRelatedCollections.FALLBACK_CACHE_KEY, JSON.stringify(cache));
    }
    catch ( /* storage full / disabled */_a) { /* storage full / disabled */ }
};
MoobiRelatedCollections.register();
