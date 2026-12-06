"use strict";
/* =============================================================================
 * script--moobiQueries.ts
 * MOOBI backend (moobinavi-sg) + Shopify storefront requests (global, non-module script).
 * Exposes the global `moobiQueries` instance.
 * Load order: script--moobiObjects.js -> script--moobiQueries.js
 * (loaded from snippets/background-functions.liquid)
 *
 * Error contract (unchanged from the old theme so existing callers keep working):
 *   - Request methods never throw / reject; on network or JSON errors they resolve
 *     to the same fallback as before (undefined, null or false — see each method).
 *   - Non-2xx responses are still parsed and returned as-is (e.g. Shopify 422 bodies).
 *   - fetchAndParseDOM is the exception: it rejects on error, as before.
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
// MoobiQueries
// ---------------------------------------------------------------------------
class MoobiQueries {
    constructor(hostname, fallbackHosts = []) {
        // ----------------------------- internals ------------------------------
        /** Builds `${hostName}${path}?k=v` with every value URI-encoded. */
        this.buildUrl = (path, params, host = this.hostName) => {
            const query = params
                ? Object.entries(params)
                    .map(([key, value]) => `${encodeURIComponent(key)}=${encodeURIComponent(String(value))}`)
                    .join('&')
                : '';
            return `${host}${path}${query ? `?${query}` : ''}`;
        };
        /** Backend hosts in try order: the last host that worked (this session) first, then primary, then fallbacks. */
        this.hostOrder = () => {
            const hosts = [this.hostName, ...this.fallbackHosts];
            let active = null;
            try {
                active = sessionStorage.getItem(MoobiQueries.ACTIVE_HOST_KEY);
            }
            catch ( /* storage disabled */_a) { /* storage disabled */ }
            return active && hosts.includes(active) ? [active, ...hosts.filter((h) => h !== active)] : hosts;
        };
        this.rememberHost = (host) => {
            try {
                sessionStorage.setItem(MoobiQueries.ACTIVE_HOST_KEY, host);
            }
            catch ( /* storage disabled */_a) { /* storage disabled */ }
        };
        /** One fetch + JSON.parse. Throws on network/CORS errors, timeouts, 5xx and non-JSON bodies. */
        this.fetchJsonOnce = (url, init, timeoutMs) => __awaiter(this, void 0, void 0, function* () {
            const controller = timeoutMs ? new AbortController() : null;
            const timer = controller ? window.setTimeout(() => controller.abort(), timeoutMs) : undefined;
            try {
                const response = yield fetch(url, controller ? Object.assign(Object.assign({}, init), { signal: controller.signal }) : init);
                if (timeoutMs && response.status >= 500)
                    throw new Error(`HTTP ${response.status}`);
                const text = yield response.text();
                return JSON.parse(text);
            }
            finally {
                window.clearTimeout(timer);
            }
        });
        /**
         * fetch + JSON.parse. Never throws: on any error it logs and resolves to `fallback`.
         * The body is parsed regardless of HTTP 4xx status (callers rely on Shopify 4xx JSON bodies).
         *
         * moobinavi backend URLs (built on `hostName`) are tried on every host from hostOrder():
         * if the live service is blocked (CORS), unreachable, times out, answers 5xx or returns
         * non-JSON, the same path is retried on the next host (e.g. the local dev server).
         * The host that answers is remembered for the rest of the session.
         * Shopify storefront URLs (relative) are fetched once, exactly as before.
         */
        this.requestJson = (label, url, init, fallback) => __awaiter(this, void 0, void 0, function* () {
            const isBackend = url.startsWith(this.hostName + '/');
            if (!isBackend) {
                try {
                    return yield this.fetchJsonOnce(url, init);
                }
                catch (err) {
                    console.warn(`[MoobiQueries.${label}] request failed`, url, err);
                    return fallback;
                }
            }
            const path = url.slice(this.hostName.length);
            const hosts = this.hostOrder();
            for (let i = 0; i < hosts.length; i++) {
                try {
                    const data = yield this.fetchJsonOnce(hosts[i] + path, init, MoobiQueries.REQUEST_TIMEOUT_MS);
                    if (hosts[i] !== this.hostName)
                        console.info(`[MoobiQueries.${label}] answered by fallback host ${hosts[i]}`);
                    this.rememberHost(hosts[i]);
                    return data;
                }
                catch (err) {
                    const next = hosts[i + 1];
                    console.warn(`[MoobiQueries.${label}] ${hosts[i]} failed${next ? ` — trying ${next}` : ''}`, err);
                }
            }
            return fallback;
        });
        this.getJson = (label, url, fallback, redirect = 'manual') => {
            return this.requestJson(label, url, { method: 'GET', redirect }, fallback);
        };
        this.postJson = (label, url, body, fallback, extra = {}) => {
            return this.requestJson(label, url, Object.assign({ method: 'POST', headers: { "Content-Type": "application/json" }, redirect: 'manual', body: JSON.stringify(body) }, extra), fallback);
        };
        /** Parses `html` and returns the innerHTML of `selector`, or null when it is missing. */
        this.getSectionInnerHTML = (html, selector) => {
            if (typeof html !== 'string')
                return null;
            const elm = new DOMParser().parseFromString(html, "text/html").querySelector(selector);
            return elm ? elm.innerHTML : null;
        };
        /** Re-renders the element `#divId` (which carries data-sectionid) from the Section Rendering API. */
        this.rerenderSectionDiv = (divId) => __awaiter(this, void 0, void 0, function* () {
            const mainDiv = document.getElementById(divId);
            if (!mainDiv)
                return;
            const sectionId = mainDiv.dataset.sectionid;
            if (!sectionId)
                return;
            const sectionRes = yield this.renderSection([sectionId]);
            const sectionString = sectionRes === null || sectionRes === void 0 ? void 0 : sectionRes[sectionId];
            if (typeof sectionString !== 'string')
                return;
            const sectionInnerHTML = this.getSectionInnerHTML(sectionString, `#${divId}`);
            if (sectionInnerHTML === null)
                return;
            mainDiv.innerHTML = sectionInnerHTML;
        });
        // ------------------------ moobinavi-sg backend ------------------------
        /** GET /api/v00/dynamicHP/getOnepdt — resolves `null` on error. */
        this.getPdtDetails = (handle) => __awaiter(this, void 0, void 0, function* () {
            return this.getJson('getPdtDetails', this.buildUrl('/api/v00/dynamicHP/getOnepdt', { handle }), null);
        });
        /** GET /api/v00/comparisons/param — resolves the envelope when `results` is truthy, `false` when empty, `undefined` on error. */
        this.getPdtCpr = (handle) => __awaiter(this, void 0, void 0, function* () {
            const data = yield this.getJson('getPdtCpr', this.buildUrl('/api/v00/comparisons/param', { handle }), undefined);
            if (data === undefined || data === null)
                return undefined;
            return data.results ? data : false;
        });
        /** GET /api/v00/solutions — resolves the envelope when `results` is truthy, `false` when empty, `undefined` on error. */
        this.getMongoSolutionById = (id) => __awaiter(this, void 0, void 0, function* () {
            const data = yield this.getJson('getMongoSolutionById', this.buildUrl('/api/v00/solutions', { _id: id }), undefined);
            if (data === undefined || data === null)
                return undefined;
            return data.results ? data : false;
        });
        /** POST /api/v00/dynamicHP/getPdtListsByTags — resolves `envelope.data`, `undefined` on error. */
        this.getPdtLists = (tags) => __awaiter(this, void 0, void 0, function* () {
            const data = yield this.postJson('getPdtLists', this.buildUrl('/api/v00/dynamicHP/getPdtListsByTags'), { tags }, undefined, { mode: 'cors' });
            return data === undefined || data === null ? undefined : data.data;
        });
        /** GET /api/v00/dynamicHP/getPdtListsById — `undefined` on error. */
        this.getProductListbyCollectionId = (id) => __awaiter(this, void 0, void 0, function* () {
            return this.getJson('getProductListbyCollectionId', this.buildUrl('/api/v00/dynamicHP/getPdtListsById', { id }), undefined);
        });
        /** GET /api/moobiPoints/reconPointsById — `undefined` on error. */
        this.reconMoobiPoints = (userId) => __awaiter(this, void 0, void 0, function* () {
            return this.getJson('reconMoobiPoints', this.buildUrl('/api/moobiPoints/reconPointsById', { customerId: userId }), undefined);
        });
        /** GET /api/carWashNavi/vArticles — `undefined` on error. */
        this.articleVectorSearch = (handle) => __awaiter(this, void 0, void 0, function* () {
            return this.getJson('articleVectorSearch', this.buildUrl('/api/carWashNavi/vArticles', { articleQ: handle }), undefined, 'follow');
        });
        /** GET /api/carWashNavi/vProducts — `undefined` on error. */
        this.productVectorSearch = (handle) => __awaiter(this, void 0, void 0, function* () {
            return this.getJson('productVectorSearch', this.buildUrl('/api/carWashNavi/vProducts', { productQ: handle }), undefined, 'follow');
        });
        /** GET /api/carWashNavi/vSmtCollections — `undefined` on error. */
        this.smtCollectionVectorSearch = (handle) => __awaiter(this, void 0, void 0, function* () {
            return this.getJson('smtCollectionVectorSearch', this.buildUrl('/api/carWashNavi/vSmtCollections', { collectionQ: handle }), undefined, 'follow');
        });
        /** GET /api/v00/dynamicHP/embedquery — `undefined` on error. */
        this.getEmbeddings = (handle) => __awaiter(this, void 0, void 0, function* () {
            return this.getJson('getEmbeddings', this.buildUrl('/api/v00/dynamicHP/embedquery', { searchQuery: handle }), undefined, 'follow');
        });
        // ------------------------ Shopify storefront --------------------------
        /** GET /recommendations/products.json — `undefined` on error. */
        this.getRecommendationsbyProductId = (id, limit) => __awaiter(this, void 0, void 0, function* () {
            return this.getJson('getRecommendationsbyProductId', this.buildUrl('/recommendations/products.json', { product_id: id, limit }, ''), undefined);
        });
        /** POST /cart/change.js — `id` is the line item key or variant id. `undefined` on error. */
        this.changeCartItem = (id, quantity) => __awaiter(this, void 0, void 0, function* () {
            return this.postJson('changeCartItem', '/cart/change.js', { id, quantity }, undefined);
        });
        /** GET /cart.js — `undefined` on error. */
        this.getCartItems = () => __awaiter(this, void 0, void 0, function* () {
            return this.getJson('getCartItems', '/cart.js', undefined);
        });
        /** POST /cart/add.js — 4xx bodies (e.g. { status: 422, ... }) are returned, not thrown. `undefined` on network error. */
        this.addCartItem = (items) => __awaiter(this, void 0, void 0, function* () {
            const bodyItems = items.map((item) => {
                const bodyObject = {
                    id: item.variantId,
                    quantity: item.quantity
                };
                if (item.property) {
                    bodyObject.properties = Object.fromEntries(item.property.map((prop) => [prop.key, prop.value]));
                }
                return bodyObject;
            });
            return this.postJson('addCartItem', '/cart/add.js', { items: bodyItems }, undefined);
        });
        /** GET /?sections=a,b — Section Rendering API (max 5 sections per request). `undefined` on error. */
        this.renderSection = (sectionId) => __awaiter(this, void 0, void 0, function* () {
            const sections = sectionId.map((id) => encodeURIComponent(id)).join(',');
            return this.getJson('renderSection', `/?sections=${sections}`, undefined);
        });
        /** [OLD THEME DOM] Re-renders #main-cart-div. No-op when the element is absent (it is, in Maximize). */
        this.renderMainCart = () => __awaiter(this, void 0, void 0, function* () {
            yield this.rerenderSectionDiv('main-cart-div');
        });
        /** [OLD THEME DOM] Re-renders #redeemOptionsWrapper. No-op when the element is absent. */
        this.renderMainCartMoobiPointsRedeem = () => __awaiter(this, void 0, void 0, function* () {
            yield this.rerenderSectionDiv('redeemOptionsWrapper');
        });
        // ------------------------------ misc ----------------------------------
        /** Fetches a URL and parses it as an HTML Document. Rejects on network / non-2xx errors (unchanged behaviour). */
        this.fetchAndParseDOM = (url) => __awaiter(this, void 0, void 0, function* () {
            try {
                const response = yield fetch(url);
                if (!response.ok) {
                    throw new Error(`Network response was not ok: ${response.status} ${response.statusText}`);
                }
                const htmlText = yield response.text();
                return new DOMParser().parseFromString(htmlText, 'text/html');
            }
            catch (error) {
                console.error('[MoobiQueries.fetchAndParseDOM] Error fetching and parsing DOM:', error);
                throw error;
            }
        });
        /** GET /products/{handle}.json — resolves the raw `{ product }` response, `undefined` on error. */
        this.getProductDataByHandle = (handle) => __awaiter(this, void 0, void 0, function* () {
            return this.getJson('getProductDataByHandle', `/products/${encodeURIComponent(handle)}.json`, undefined);
        });
        /** /products/{handle}.json adapted to ShopifyProductData (prices in cents). `null` on error / not found. */
        this.getProductData = (handle) => __awaiter(this, void 0, void 0, function* () {
            const response = yield this.getProductDataByHandle(handle);
            return MoobiProductJsonAdaptor.toProductData(response);
        });
        this.hostName = MoobiQueries.normalizeHost(hostname);
        this.fallbackHosts = fallbackHosts.map(MoobiQueries.normalizeHost).filter((h) => h && h !== this.hostName);
    }
}
MoobiQueries.localHost = "http://127.0.0.1:3000";
MoobiQueries.cloudHost = "https://moobinavi-sg.as.r.appspot.com";
/** sessionStorage key remembering the last host that answered, so later calls try it first. */
MoobiQueries.ACTIVE_HOST_KEY = 'moobiQueries.activeHost';
/** Per-attempt timeout for backend calls (a hanging host must not block the fallback). */
MoobiQueries.REQUEST_TIMEOUT_MS = 10000;
MoobiQueries.normalizeHost = (host) => host.replace(/\/+$/, '');
/**
 * The local dev server is only a valid fallback on development / preview themes or on
 * the local dev URL. On the published theme a request to 127.0.0.1 is useless for real
 * visitors and newer Chrome versions show them a "local network access" permission prompt.
 */
MoobiQueries.isDevContext = () => {
    var _a, _b;
    const host = window.location.hostname;
    if (host === '127.0.0.1' || host === 'localhost')
        return true;
    const role = (_b = (_a = window.Shopify) === null || _a === void 0 ? void 0 : _a.theme) === null || _b === void 0 ? void 0 : _b.role;
    return typeof role === 'string' && role !== 'main';
};
// const moobiQueries = new MoobiQueries('https://moobiwashrepairnavi.df.r.appspot.com')
// Live service first; the local dev server is a fallback on development/preview themes only.
const moobiQueries = new MoobiQueries(MoobiQueries.cloudHost, MoobiQueries.isDevContext() ? [MoobiQueries.localHost] : []);
