"use strict";
/* =============================================================================
 * script--personalizedCollections.ts
 * Personalised tabs for <custom-collections> (sections/featured-collections.liquid).
 *
 *   1. Top 3 most-viewed products from localStorage "shopify_product_tracking"
 *      (written by productTracking.js — { productId, viewdurationMs, viewDate }).
 *   2. Product id → tags via the storefront search + helper section
 *      sections/moobi-personalized-collection.liquid.
 *   3. Tag embeddings (moobinavi-sg, moobiQueries.getEmbeddings) — tags describe the
 *      product category better than titles; noise tags (All, BEST_PICK, Made in …) are
 *      dropped. Averaged and weighted by view time.
 *   4. Typesense vector search on "smartCollections_vec" → related smart collections, ranked.
 *   5. Product cards for those collections via the helper section, one collection per tab
 *      (best → tab 1) of every <custom-collections data-personalize>. With fewer usable
 *      results than tabs, only the first tabs are replaced.
 *
 * Placeholders: the section's inline bootstrap adds the loading classes before
 * first paint (only when tracking data exists). They are removed on success, on
 * any failure (default content stays) and after a hard timeout.
 *
 * Loaded once per page from snippets/background-functions.liquid (after
 * script--moobiQueries.js); a no-op when no section has personalisation enabled.
 * script--TSClient_core.js (ExtendedTypesenseClient.config) is loaded on demand from
 * the section's data-tsclient-src when the page doesn't already include it.
 * Note: moobinavi-sg (cloudHost) only allows CORS from https://www.mymoobi.com — on
 * 127.0.0.1:9292 test against MoobiQueries.localHost.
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
// ---------------------------------------------------------------------------
// Recommender — shared by every personalised section on the page
// ---------------------------------------------------------------------------
class PersonalizedCollectionRecommender {
    /** @param tsClientSrc asset URL of script--TSClient_core.js, loaded only if ExtendedTypesenseClient is missing. */
    constructor(tsClientSrc = '') {
        this.tsClientSrc = tsClientSrc;
        this.candidatesPromise = null;
        this.tsClientPromise = null;
        /** Ranked smart-collection handles (best first) for the current visitor. Shared promise. */
        this.getCandidateHandles = () => {
            if (!this.candidatesPromise) {
                this.candidatesPromise = this.resolveCandidateHandles().catch((error) => {
                    console.warn('[PersonalizedCollections] recommendation failed', error);
                    return [];
                });
            }
            return this.candidatesPromise;
        };
        this.resolveCandidateHandles = () => __awaiter(this, void 0, void 0, function* () {
            const top = PersonalizedCollectionRecommender.getTopViewed();
            if (!top.length)
                return [];
            const signature = top.map((t) => t.productId).join(',');
            const cached = this.readCache(signature);
            if (cached)
                return cached;
            const products = yield this.lookupProducts(top.map((t) => t.productId));
            if (!products.length)
                return [];
            const vector = yield this.buildQueryVector(top, products);
            if (!vector)
                return [];
            const handles = yield this.vectorSearchCollections(vector);
            if (handles.length)
                this.writeCache(signature, handles);
            return handles;
        });
        /** Product id → { handle, title, tags, ... } through the storefront search ("id:1 OR id:2"). */
        this.lookupProducts = (ids) => __awaiter(this, void 0, void 0, function* () {
            var _a;
            const q = ids.map((id) => `id:${id}`).join(' OR ');
            const url = `${PersonalizedCollectionRecommender.routeRoot()}search?type=product&q=${encodeURIComponent(q)}&section_id=${PersonalizedCollectionRecommender.HELPER_SECTION}`;
            const response = yield fetch(url);
            if (!response.ok)
                throw new Error(`product lookup HTTP ${response.status}`);
            const doc = new DOMParser().parseFromString(yield response.text(), 'text/html');
            const json = ((_a = doc.querySelector('script[data-moobi-products]')) === null || _a === void 0 ? void 0 : _a.textContent) || '[]';
            const parsed = JSON.parse(json);
            return Array.isArray(parsed) ? parsed.filter((p) => p && typeof p.title === 'string' && p.title.trim()) : [];
        });
        /** View-time weighted mean of the tag embeddings, L2-normalised. null when no embedding is available. */
        this.buildQueryVector = (top, products) => __awaiter(this, void 0, void 0, function* () {
            if (typeof moobiQueries === 'undefined') {
                console.warn('[PersonalizedCollections] moobiQueries not loaded (script--moobiQueries.js)');
                return null;
            }
            const byId = new Map(products.map((p) => [Number(p.id), p]));
            const weighted = yield Promise.all(top.map((t) => __awaiter(this, void 0, void 0, function* () {
                const product = byId.get(t.productId);
                if (!product)
                    return null;
                const res = yield moobiQueries.getEmbeddings(PersonalizedCollectionRecommender.embeddingText(product));
                const vec = res && Array.isArray(res.data) && res.data.length ? res.data : null;
                return vec ? { vec, weight: t.viewdurationMs } : null;
            })));
            const usable = weighted.filter((w) => !!w);
            if (!usable.length)
                return null;
            const dim = usable[0].vec.length;
            const sameDim = usable.filter((u) => u.vec.length === dim);
            const totalWeight = sameDim.reduce((sum, u) => sum + u.weight, 0) || 1;
            const mean = new Array(dim).fill(0);
            sameDim.forEach((u) => u.vec.forEach((v, i) => { mean[i] += v * (u.weight / totalWeight); }));
            const norm = Math.sqrt(mean.reduce((sum, v) => sum + v * v, 0)) || 1;
            return mean.map((v) => v / norm);
        });
        /** Loads script--TSClient_core.js once when its global isn't on the page yet. */
        this.ensureTypesenseConfig = () => {
            if (typeof ExtendedTypesenseClient !== 'undefined')
                return Promise.resolve(true);
            if (!this.tsClientSrc)
                return Promise.resolve(false);
            if (!this.tsClientPromise) {
                this.tsClientPromise = new Promise((resolve) => {
                    const script = document.createElement('script');
                    script.src = this.tsClientSrc;
                    script.onload = () => resolve(typeof ExtendedTypesenseClient !== 'undefined');
                    script.onerror = () => resolve(false);
                    document.head.appendChild(script);
                });
            }
            return this.tsClientPromise;
        };
        /** Typesense multi_search (POST — a 1536-d vector is too long for a GET query string). */
        this.vectorSearchCollections = (vector) => __awaiter(this, void 0, void 0, function* () {
            var _a;
            if (!(yield this.ensureTypesenseConfig())) {
                console.warn('[PersonalizedCollections] ExtendedTypesenseClient not available (script--TSClient_core.js)');
                return [];
            }
            const { nodes, apiKey } = ExtendedTypesenseClient.config;
            const node = nodes[0];
            const k = PersonalizedCollectionRecommender.CANDIDATES;
            const response = yield fetch(`${node.protocol}://${node.host}:${node.port}/multi_search`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json', 'X-TYPESENSE-API-KEY': apiKey },
                body: JSON.stringify({
                    searches: [{
                            collection: PersonalizedCollectionRecommender.VECTOR_COLLECTION,
                            q: '*',
                            vector_query: `vec:([${vector.join(',')}], k:${k})`,
                            include_fields: 'id,handle,title',
                            per_page: k
                        }]
                })
            });
            if (!response.ok)
                throw new Error(`vector search HTTP ${response.status}`);
            const data = yield response.json();
            const result = (_a = data.results) === null || _a === void 0 ? void 0 : _a[0];
            if (!result || result.error)
                throw new Error(`vector search: ${(result === null || result === void 0 ? void 0 : result.error) || 'no result'}`);
            return (result.hits || [])
                .sort((a, b) => { var _a, _b; return ((_a = a.vector_distance) !== null && _a !== void 0 ? _a : 0) - ((_b = b.vector_distance) !== null && _b !== void 0 ? _b : 0); })
                .map((h) => { var _a; return (_a = h.document) === null || _a === void 0 ? void 0 : _a.handle; })
                .filter((h) => typeof h === 'string' && !!h);
        });
        this.readCache = (signature) => {
            try {
                const cache = JSON.parse(sessionStorage.getItem(PersonalizedCollectionRecommender.CACHE_KEY) || 'null');
                if (cache && cache.signature === signature && Date.now() - cache.savedAt < PersonalizedCollectionRecommender.CACHE_TTL_MS && Array.isArray(cache.handles) && cache.handles.length) {
                    return cache.handles;
                }
            }
            catch ( /* ignore */_a) { /* ignore */ }
            return null;
        };
        this.writeCache = (signature, handles) => {
            try {
                const cache = { signature, handles, savedAt: Date.now() };
                sessionStorage.setItem(PersonalizedCollectionRecommender.CACHE_KEY, JSON.stringify(cache));
            }
            catch ( /* storage full / disabled */_a) { /* storage full / disabled */ }
        };
        /** Product cards of a collection (helper section). null on error / fewer than MIN_PRODUCTS. Cached per handle. */
        this.cardsCache = new Map();
        this.getCollectionCards = (handle) => {
            if (!this.cardsCache.has(handle)) {
                this.cardsCache.set(handle, this.fetchCollectionCards(handle).catch((error) => {
                    console.warn(`[PersonalizedCollections] cards for "${handle}" failed`, error);
                    return null;
                }));
            }
            return this.cardsCache.get(handle);
        };
        this.fetchCollectionCards = (handle) => __awaiter(this, void 0, void 0, function* () {
            const url = `${PersonalizedCollectionRecommender.routeRoot()}collections/${encodeURIComponent(handle)}?section_id=${PersonalizedCollectionRecommender.HELPER_SECTION}`;
            const response = yield fetch(url);
            if (!response.ok)
                return null;
            const doc = new DOMParser().parseFromString(yield response.text(), 'text/html');
            const root = doc.querySelector('[data-moobi-collection-cards]');
            if (!root)
                return null;
            const cards = Array.from(root.querySelectorAll(':scope > [data-moobi-card]'));
            if (cards.length < PersonalizedCollectionRecommender.MIN_PRODUCTS)
                return null;
            return {
                handle: root.dataset.collectionHandle || handle,
                title: root.dataset.collectionTitle || handle,
                url: root.dataset.collectionUrl || `${PersonalizedCollectionRecommender.routeRoot()}collections/${handle}`,
                image: root.dataset.collectionImage || '',
                cards
            };
        });
    }
}
PersonalizedCollectionRecommender.TRACKING_KEY = 'shopify_product_tracking';
PersonalizedCollectionRecommender.CACHE_KEY = 'moobi-personalized-collection-v2';
PersonalizedCollectionRecommender.CACHE_TTL_MS = 30 * 60 * 1000;
PersonalizedCollectionRecommender.HELPER_SECTION = 'moobi-personalized-collection';
PersonalizedCollectionRecommender.VECTOR_COLLECTION = 'smartCollections_vec';
PersonalizedCollectionRecommender.TOP_N = 3;
PersonalizedCollectionRecommender.CANDIDATES = 10;
/** Catch-all collections that are never a useful recommendation. */
PersonalizedCollectionRecommender.EXCLUDED_HANDLES = ['all', 'frontpage', 'all-products'];
/** Store-wide / merchandising tags that say nothing about the product category. */
PersonalizedCollectionRecommender.IGNORED_TAGS = ['all', 'shorts', 'best_pick'];
PersonalizedCollectionRecommender.IGNORED_TAG_PATTERNS = [/^made in\b/i, /^[A-Z0-9]+(_[A-Z0-9]+)+$/, /promo/i];
/** A collection needs at least this many products to fill a tab (sparser ones are skipped). */
PersonalizedCollectionRecommender.MIN_PRODUCTS = 4;
PersonalizedCollectionRecommender.routeRoot = () => {
    var _a, _b;
    const root = (_b = (_a = window.Shopify) === null || _a === void 0 ? void 0 : _a.routes) === null || _b === void 0 ? void 0 : _b.root;
    return typeof root === 'string' && root ? root : '/';
};
/** Top N tracked products by total view time (longest first). Empty on missing/corrupt data. */
PersonalizedCollectionRecommender.getTopViewed = (limit = PersonalizedCollectionRecommender.TOP_N) => {
    try {
        const raw = JSON.parse(localStorage.getItem(PersonalizedCollectionRecommender.TRACKING_KEY) || '[]');
        if (!Array.isArray(raw))
            return [];
        return raw
            .filter((r) => r && Number.isFinite(Number(r.productId)) && Number.isFinite(Number(r.viewdurationMs)) && Number(r.viewdurationMs) > 0)
            .map((r) => (Object.assign(Object.assign({}, r), { productId: Number(r.productId), viewdurationMs: Number(r.viewdurationMs) })))
            .sort((a, b) => b.viewdurationMs - a.viewdurationMs)
            .slice(0, limit);
    }
    catch (_a) {
        return [];
    }
};
PersonalizedCollectionRecommender.hasTrackingData = () => PersonalizedCollectionRecommender.getTopViewed(1).length > 0;
/** Category-describing tags, de-duplicated ("SOFT 99" = "SOFT99"); falls back to product type, then title. */
PersonalizedCollectionRecommender.embeddingText = (product) => {
    const R = PersonalizedCollectionRecommender;
    const seen = new Set();
    const tags = (Array.isArray(product.tags) ? product.tags : [])
        .map((t) => String(t).trim())
        .filter((t) => t && !R.IGNORED_TAGS.includes(t.toLowerCase()) && !R.IGNORED_TAG_PATTERNS.some((re) => re.test(t)))
        .filter((t) => {
        const key = t.toLowerCase().replace(/\s+/g, '');
        if (seen.has(key))
            return false;
        seen.add(key);
        return true;
    });
    if (tags.length)
        return tags.join(', ');
    return (product.type || '').trim() || product.title.trim();
};
// ---------------------------------------------------------------------------
// One <custom-collections data-personalize> section
// ---------------------------------------------------------------------------
class PersonalizedCollectionSection {
    constructor(root, recommender) {
        this.root = root;
        this.recommender = recommender;
        this.settled = false;
        /** Live wrapper / tab count seen at start — a different node or count later means the section was re-rendered. */
        this.initialWrapper = null;
        this.initialTabCount = 0;
        this.run = () => __awaiter(this, void 0, void 0, function* () {
            var _a;
            if (!this.sectionId || !PersonalizedCollectionRecommender.hasTrackingData()) {
                this.finish('no tracking data');
                return;
            }
            // Check the live markup before showing placeholders — never personalise half a section.
            const markupProblem = this.checkLiveMarkup(this.tabCount());
            if (markupProblem) {
                this.finish(markupProblem);
                return;
            }
            this.initialWrapper = this.wrapper();
            this.initialTabCount = this.tabs().length;
            this.setLoading(true);
            this.timeoutId = window.setTimeout(() => this.finish('timeout'), PersonalizedCollectionSection.TIMEOUT_MS);
            try {
                const [pristineHtml, handles] = yield Promise.all([
                    this.fetchPristineWrapperHtml(),
                    this.recommender.getCandidateHandles()
                ]);
                if (this.settled)
                    return;
                if (!pristineHtml)
                    return this.finish('section render failed');
                const ranked = handles.filter((h) => !PersonalizedCollectionRecommender.EXCLUDED_HANDLES.includes(h));
                if (!ranked.length)
                    return this.finish('no related collection');
                const picked = yield this.pickCollections(ranked);
                if (this.settled)
                    return;
                if (!picked.length)
                    return this.finish('related collections have no products');
                this.finish((_a = this.apply(pristineHtml, picked)) !== null && _a !== void 0 ? _a : undefined);
            }
            catch (error) {
                console.warn('[PersonalizedCollections] failed', error);
                this.finish('error');
            }
        });
        /** Number of tabs to fill (a single-block section has no tab buttons but still one collection). */
        this.tabCount = () => Math.max(1, this.tabs().length);
        /**
         * Best related collections that have products, one per tab (best → tab 1).
         * With fewer results than tabs, only the first tabs are replaced; picks that
         * duplicate a remaining default tab are dropped.
         */
        this.pickCollections = (ranked) => __awaiter(this, void 0, void 0, function* () {
            const wanted = this.tabCount();
            const picked = [];
            // First batch in parallel, then one at a time only if some had no products.
            const firstBatch = yield Promise.all(ranked.slice(0, wanted).map((h) => this.recommender.getCollectionCards(h)));
            firstBatch.forEach((c) => { if (c)
                picked.push(c); });
            for (const handle of ranked.slice(wanted)) {
                if (picked.length >= wanted || this.settled)
                    break;
                const collection = yield this.recommender.getCollectionCards(handle);
                if (collection)
                    picked.push(collection);
            }
            let result = picked.slice(0, wanted);
            while (result.length < wanted) {
                const keptDefaults = this.originalTabHandles.slice(result.length);
                const deduped = result.filter((c) => !keptDefaults.includes(c.handle));
                if (deduped.length === result.length)
                    break;
                result = deduped;
            }
            return result;
        });
        this.setLoading = (on) => {
            this.root.classList.toggle(PersonalizedCollectionSection.LOADING_TAB_CLASS, on);
            this.root.classList.toggle(PersonalizedCollectionSection.LOADING_CARDS_CLASS, on);
            this.root.setAttribute('aria-busy', on ? 'true' : 'false');
        };
        /** Remove the placeholders — the default (server-rendered) content stays unless apply() ran. */
        this.finish = (reason) => {
            if (this.settled)
                return;
            this.settled = true;
            window.clearTimeout(this.timeoutId);
            this.setLoading(false);
            this.root.removeAttribute('aria-busy');
            this.root.dataset.personalizeState = reason ? 'default' : 'personalized';
            if (reason)
                console.info(`[PersonalizedCollections] ${this.sectionId}: default content (${reason})`);
        };
        this.wrapper = () => document.getElementById(`Collections--${this.sectionId}`);
        this.tabs = () => Array.from(this.root.querySelectorAll('.collection-title[data-tab-index]'));
        this.tab = (index) => this.root.querySelector(`.collection-title[data-tab-index="${index}"]`);
        this.tabLabel = (tab) => tab.querySelector('.moobi-cc__tab-label') || tab.querySelector(':scope > div > span');
        /**
         * Everything apply() touches must exist in the live DOM: the wrapper with its product list and
         * items, and (multi-tab sections) a button + label for tabs 1..count. Returns the problem, or null.
         */
        this.checkLiveMarkup = (count) => {
            const wrapper = this.wrapper();
            if (!wrapper || !this.root.contains(wrapper))
                return 'live wrapper missing';
            const list = wrapper.querySelector('.feature-collection__list-items');
            if (!list)
                return 'live product list missing';
            if (!list.querySelector('.feature-collection__item'))
                return 'live product items missing';
            if (!this.tabs().length)
                return count === 1 ? null : 'tab buttons missing';
            for (let i = 1; i <= count; i++) {
                const tab = this.tab(i);
                if (!tab)
                    return `tab ${i} missing`;
                if (!this.tabLabel(tab))
                    return `tab ${i} label missing`;
            }
            return null;
        };
        /** Same checks as at start, plus: the section was not re-rendered / rebuilt while we were fetching. */
        this.checkStillIntact = (count) => {
            if (!this.root.isConnected)
                return 'section removed';
            if (this.wrapper() !== this.initialWrapper)
                return 'section re-rendered';
            if (this.tabs().length !== this.initialTabCount)
                return 'tab count changed';
            return this.checkLiveMarkup(count);
        };
        this.readTabHandles = () => {
            const tabs = this.tabs();
            if (!tabs.length)
                return [PersonalizedCollectionSection.handleFromUrl(this.root.dataset.defaultViewAllLink || '')];
            return tabs
                .sort((a, b) => Number(a.dataset.tabIndex) - Number(b.dataset.tabIndex))
                .map((t) => PersonalizedCollectionSection.handleFromUrl(t.dataset.viewAllLink || ''));
        };
        /** Tab markup straight from the server (before Alpine / swiffy touched it) — the template for every tab. */
        this.fetchPristineWrapperHtml = () => __awaiter(this, void 0, void 0, function* () {
            var _a, _b;
            try {
                const response = yield fetch(`${window.location.pathname}?section_id=${encodeURIComponent(this.sectionId)}&page=1`);
                if (!response.ok)
                    return null;
                const doc = new DOMParser().parseFromString(yield response.text(), 'text/html');
                return (_b = (_a = doc.getElementById(`Collections--${this.sectionId}`)) === null || _a === void 0 ? void 0 : _a.innerHTML) !== null && _b !== void 0 ? _b : null;
            }
            catch (_c) {
                return null;
            }
        });
        /** Pristine tab markup with its product items swapped for the collection's cards. */
        this.buildWrapperHtml = (pristineHtml, collection) => {
            const holder = document.createElement('div');
            holder.innerHTML = pristineHtml;
            const list = holder.querySelector('.feature-collection__list-items');
            const items = list ? Array.from(list.querySelectorAll(':scope > .feature-collection__item')) : [];
            if (!list || !items.length)
                return null;
            const template = items[0];
            const helperId = PersonalizedCollectionRecommender.HELPER_SECTION;
            items.forEach((item) => item.remove());
            collection.cards.slice(0, items.length).forEach((card, index) => {
                const item = template.cloneNode(false);
                item.dataset.itemIndex = String(index + 1);
                // Cards were rendered by the helper section — give their ids the real section id.
                item.innerHTML = card.innerHTML.split(helperId).join(this.sectionId);
                list.appendChild(item);
            });
            // The reveal animation already ran for this section (same as CustomCollections' tab cache).
            holder.querySelectorAll('.anm-reveal-item').forEach((el) => el.classList.remove('anm-reveal-item'));
            return holder.innerHTML;
        };
        /**
         * All-or-nothing: build every tab's HTML first, re-check the live DOM, then swap cards and
         * rename tabs together. Returns a reason (nothing changed) or null (applied).
         */
        this.apply = (pristineHtml, collections) => {
            var _a;
            const prepared = collections.map((collection) => ({ collection, html: this.buildWrapperHtml(pristineHtml, collection) }));
            if (prepared.some((p) => !p.html))
                return 'unexpected tab markup';
            const problem = this.checkStillIntact(prepared.length);
            if (problem)
                return problem;
            const wrapper = this.wrapper(); // verified by checkStillIntact
            const currentTab = (_a = this.root.currentTab) !== null && _a !== void 0 ? _a : 1;
            prepared.forEach(({ collection, html }, i) => {
                const tabIndex = i + 1;
                if (currentTab === tabIndex)
                    wrapper.innerHTML = html;
                // Pre-fill CustomCollections' tab cache so a tab click shows this content instead of
                // fetching the default. Tab 1 before _init: _init clones the updated DOM itself.
                if (this.root.cachedData && (tabIndex > 1 || this.root._initialized)) {
                    this.root.cachedData[`tabIndex-${tabIndex}`] = html;
                }
                this.updateTab(tabIndex, collection);
                // Before CustomCollections._init its view-all links aren't collected —
                // _init reads data-default-view-all-link itself.
                if (tabIndex === 1)
                    this.root.dataset.defaultViewAllLink = collection.url;
                if (this.root._initialized && currentTab === tabIndex && typeof this.root.setViewAllLink === 'function') {
                    this.root.setViewAllLink(collection.url);
                }
            });
            this.root.dataset.personalizedCollection = collections.map((c) => c.handle).join(',');
            return null;
        };
        this.updateTab = (tabIndex, collection) => {
            const tab = this.tab(tabIndex);
            if (!tab)
                return;
            tab.dataset.viewAllLink = collection.url;
            tab.title = collection.title;
            const label = this.tabLabel(tab);
            if (label)
                label.textContent = collection.title;
            const img = tab.querySelector('img');
            if (img && collection.image) {
                img.removeAttribute('srcset');
                img.removeAttribute('sizes');
                img.src = collection.image;
                img.alt = collection.title;
            }
        };
        this.sectionId = root.dataset.sectionId || '';
        this.originalTabHandles = this.readTabHandles();
    }
}
PersonalizedCollectionSection.LOADING_TAB_CLASS = 'moobi-cc--loading-tab';
PersonalizedCollectionSection.LOADING_CARDS_CLASS = 'moobi-cc--loading-cards';
PersonalizedCollectionSection.TIMEOUT_MS = 8000;
PersonalizedCollectionSection.handleFromUrl = (link) => (link.split('/collections/')[1] || '').split(/[?#/]/)[0];
// ---------------------------------------------------------------------------
// Bootstrap
// ---------------------------------------------------------------------------
class PersonalizedCollections {
}
PersonalizedCollections.SELECTOR = 'custom-collections[data-personalize]';
PersonalizedCollections.started = false;
PersonalizedCollections.init = () => {
    if (PersonalizedCollections.started)
        return;
    PersonalizedCollections.started = true;
    const sections = Array.from(document.querySelectorAll(PersonalizedCollections.SELECTOR));
    if (!sections.length)
        return;
    const recommender = new PersonalizedCollectionRecommender(sections[0].dataset.tsclientSrc || '');
    sections.forEach((root) => {
        var _a;
        const section = new PersonalizedCollectionSection(root, recommender);
        // Theme editor: always show the merchant's configured collections.
        if ((_a = window.Shopify) === null || _a === void 0 ? void 0 : _a.designMode) {
            root.classList.remove(PersonalizedCollectionSection.LOADING_TAB_CLASS, PersonalizedCollectionSection.LOADING_CARDS_CLASS);
            return;
        }
        section.run();
    });
};
/** Deferred scripts run before DOMContentLoaded — wait so every deferred global exists. */
PersonalizedCollections.boot = () => {
    if (document.readyState === 'complete') {
        PersonalizedCollections.init();
    }
    else {
        document.addEventListener('DOMContentLoaded', PersonalizedCollections.init, { once: true });
        window.addEventListener('load', PersonalizedCollections.init, { once: true });
    }
};
PersonalizedCollections.boot();
