"use strict";
/* =============================================================================
 * script--TSClient_core.ts
 * Typesense search client wrapper (global, non-module script).
 * Requires assets/typesense.min.js (typesense-js 3.x, exposes global `Typesense`)
 * to be loaded BEFORE this script.
 * Exposes globals: `extendedTSClient`, `moobiTypeSenseClient`.
 *
 * ExtendedTypesenseClient.multiSearch only needs `config` and fetch — it works on pages
 * that don't load typesense.min.js.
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
// ExtendedTypesenseClient
// ---------------------------------------------------------------------------
class ExtendedTypesenseClient {
    /**
     * One search through POST /multi_search (POST: a vector is too long for a GET query string).
     * Uses only `config` + fetch. Throws on HTTP errors and on a search error.
     */
    // A static method, not an async arrow field: tsc (es2016) emits a global `var _a` class alias
    // for async static arrow fields, which collides across these non-module scripts.
    static multiSearch(search) {
        return __awaiter(this, void 0, void 0, function* () {
            var _a;
            const node = ExtendedTypesenseClient.config.nodes[0];
            const response = yield fetch(`${node.protocol}://${node.host}:${node.port}/multi_search`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json', 'X-TYPESENSE-API-KEY': ExtendedTypesenseClient.config.apiKey },
                body: JSON.stringify({ searches: [search] })
            });
            if (!response.ok)
                throw new Error(`multi_search HTTP ${response.status}`);
            const data = yield response.json();
            const result = (_a = data.results) === null || _a === void 0 ? void 0 : _a[0];
            if (!result || result.error)
                throw new Error(`multi_search: ${(result === null || result === void 0 ? void 0 : result.error) || 'no result'}`);
            return result.hits || [];
        });
    }
    constructor() {
        /** null when the Typesense library is not loaded yet; created lazily on first search. */
        this.client = null;
        this.getClient = () => {
            if (!this.client)
                this.client = ExtendedTypesenseClient.createClient();
            return this.client;
        };
        /** Same as getClient, but throws a clear error when the library is missing (for direct callers). */
        this.requireClient = () => {
            const client = this.getClient();
            if (!client)
                throw new Error("[ExtendedTypesenseClient] Typesense library not loaded (assets/typesense.min.js)");
            return client;
        };
        // core search function — resolves null on any error (never throws)
        this.searchCollection = (options, collection) => __awaiter(this, void 0, void 0, function* () {
            var _a, _b;
            const client = this.getClient();
            if (!client)
                return null;
            try {
                const params = ExtendedTypesenseClient.getSearchParams(options);
                return yield client.collections(collection).documents().search(params);
            }
            catch (error) {
                const err = error;
                console.warn(`[ExtendedTypesenseClient] search failed on "${collection}"`, (_a = err === null || err === void 0 ? void 0 : err.httpStatus) !== null && _a !== void 0 ? _a : '', (_b = err === null || err === void 0 ? void 0 : err.message) !== null && _b !== void 0 ? _b : err);
                return null;
            }
        });
        // collection search functions
        this.searchArticleColZH01 = (options) => __awaiter(this, void 0, void 0, function* () {
            return this.searchCollection(options, "shopify_articles_zh_01");
        });
        this.discountSearch = null;
        /** Discount searches on "shopify_discounts_vec" (one shared instance). */
        this.discounts = () => {
            if (!this.discountSearch)
                this.discountSearch = new TypesenseDiscountSearch(ExtendedTypesenseClient.SHOPIFY_DISCOUNTS_VEC);
            return this.discountSearch;
        };
        // Pages that only need `config` (e.g. script--personalizedCollections) don't load
        // typesense.min.js — stay quiet here; getClient() warns on first real use.
        this.client = typeof Typesense !== 'undefined' ? ExtendedTypesenseClient.createClient() : null;
    }
}
ExtendedTypesenseClient.config = {
    nodes: [{
            host: '2y9h70d3prw6uv8jp-1.a1.typesense.net',
            port: '443',
            protocol: 'https'
        }],
    // search-only key
    apiKey: 'itq7jicFo1XypYg2paZKPQx0qxJFgbG6',
    connectionTimeoutSeconds: 2
};
/** Smart collections with a 1536-d embedding in field `vec`; document id = Shopify collection id. */
ExtendedTypesenseClient.SMART_COLLECTIONS_VEC = 'smartCollections_vec';
/** Shopify discounts with a 1536-d embedding in field `vec`; document id = Shopify discount id. */
ExtendedTypesenseClient.SHOPIFY_DISCOUNTS_VEC = 'shopify_discounts_vec';
ExtendedTypesenseClient.createClient = () => {
    if (typeof Typesense === 'undefined' || !(Typesense === null || Typesense === void 0 ? void 0 : Typesense.SearchClient)) {
        console.warn('[ExtendedTypesenseClient] Typesense library not loaded (assets/typesense.min.js)');
        return null;
    }
    return new Typesense.SearchClient(ExtendedTypesenseClient.config);
};
// create search params
ExtendedTypesenseClient.getSearchParams = (options) => {
    const filterString = options.filterBy && options.filterString ? `${options.filterBy}:${options.filterString}` : '';
    return {
        q: options.q,
        query_by: options.qby,
        sort_by: '_text_match:desc',
        facet_by: options.facetby || "",
        max_facet_values: 50,
        filter_by: filterString,
        per_page: options.perPage || 50,
        page: options.pageNo || 1
    };
};
// ---------------------------------------------------------------------------
// TypesenseDiscountSearch
// ---------------------------------------------------------------------------
/**
 * Searches "shopify_discounts_vec" through ExtendedTypesenseClient.multiSearch (POST, no
 * typesense.min.js needed). Every method resolves the hits ([] when nothing matches) or null on
 * any error — it never throws. `vec` is never returned.
 *
 *   const discounts = moobiTypeSenseClient.discounts()
 *   await discounts.vectorSearch('洗車 優惠')                    // text (needs moobiQueries) or a 1536-d vector
 *   await discounts.byGetsProductId(3483824488522)
 *   await discounts.byGetsCollectionId(['159015501898', 'gid://shopify/Collection/126467833930'])
 *   await discounts.byBuysCollectionId(126467833930, { activeOnly: false })
 *   await discounts.byBuysProductId('3440320806986', { includeAllItems: true })
 *
 * Note: the search key is public, so anything in this index can be read by any visitor.
 */
class TypesenseDiscountSearch {
    constructor(collection) {
        this.collection = collection;
        this.run = (label, search) => __awaiter(this, void 0, void 0, function* () {
            try {
                return yield ExtendedTypesenseClient.multiSearch(Object.assign({ collection: this.collection, exclude_fields: 'vec' }, search));
            }
            catch (error) {
                console.warn(`[TypesenseDiscountSearch.${label}] search failed`, error);
                return null;
            }
        });
        /** Discounts whose `field` (a string[] of ids) holds any of `ids`, newest start first. */
        this.byIdField = (field_1, ids_1, ...args_1) => __awaiter(this, [field_1, ids_1, ...args_1], void 0, function* (field, ids, options = {}) {
            var _a;
            const list = TypesenseDiscountSearch.normalizeIds(ids);
            if (!list.length)
                return [];
            const match = `${field}:=[${list.map((id) => `\`${id}\``).join(',')}]`;
            const scope = options.includeAllItems ? `(${match} || getsAllItems:=true)` : match;
            return this.run(field, {
                q: '*',
                filter_by: [scope, ...TypesenseDiscountSearch.baseFilters(options)].join(' && '),
                sort_by: 'startsAt:desc',
                per_page: (_a = options.perPage) !== null && _a !== void 0 ? _a : TypesenseDiscountSearch.DEFAULT_PER_PAGE
            });
        });
        /** Discounts that give a discount on these collections (customerGets). */
        this.byGetsCollectionId = (ids, options) => this.byIdField('getsCollectionIds', ids, options);
        /** Discounts that give a discount on these products (customerGets). */
        this.byGetsProductId = (ids, options) => this.byIdField('getsProductIds', ids, options);
        /** Buy X get Y discounts whose "buy" side includes these collections (customerBuys). */
        this.byBuysCollectionId = (ids, options) => this.byIdField('buysCollectionIds', ids, options);
        /** Buy X get Y discounts whose "buy" side includes these products (customerBuys). */
        this.byBuysProductId = (ids, options) => this.byIdField('buysProductIds', ids, options);
        /**
         * Nearest discounts to a text (embedded by moobinavi) or a ready 1536-d vector, closest first.
         * Resolves null when the text can't be embedded or the search fails.
         */
        this.vectorSearch = (query_1, ...args_1) => __awaiter(this, [query_1, ...args_1], void 0, function* (query, options = {}) {
            var _a;
            if (typeof query === 'string' && !query.trim())
                return [];
            const vector = typeof query === 'string' ? yield TypesenseDiscountSearch.embed(query.trim()) : query;
            if (!vector || !vector.length)
                return null;
            const k = (_a = options.k) !== null && _a !== void 0 ? _a : TypesenseDiscountSearch.DEFAULT_K;
            const filters = TypesenseDiscountSearch.baseFilters(options);
            const hits = yield this.run('vectorSearch', {
                q: '*',
                vector_query: `vec:([${vector.join(',')}], k:${k})`,
                filter_by: filters.length ? filters.join(' && ') : undefined,
                per_page: k
            });
            return hits ? [...hits].sort((a, b) => { var _a, _b; return ((_a = a.vector_distance) !== null && _a !== void 0 ? _a : 0) - ((_b = b.vector_distance) !== null && _b !== void 0 ? _b : 0); }) : null;
        });
    }
    /** Text → 1536-d vector through moobinavi (moobiQueries.getEmbeddings). null when unavailable. */
    // A static method, not an async arrow field: tsc (es2016) emits a global `var _a` class alias
    // for async static arrow fields, which collides across these non-module scripts.
    static embed(text) {
        return __awaiter(this, void 0, void 0, function* () {
            if (typeof moobiQueries === 'undefined') {
                console.warn('[TypesenseDiscountSearch] moobiQueries not available (script--moobiQueries.js) — pass a vector instead');
                return null;
            }
            const response = yield moobiQueries.getEmbeddings(text);
            return Array.isArray(response === null || response === void 0 ? void 0 : response.data) && response.data.length ? response.data : null;
        });
    }
}
TypesenseDiscountSearch.ACTIVE_STATUS = 'ACTIVE';
TypesenseDiscountSearch.DEFAULT_PER_PAGE = 50;
TypesenseDiscountSearch.DEFAULT_K = 10;
/** Bare numeric ids from numbers, numeric strings or gids; anything else is dropped. */
TypesenseDiscountSearch.normalizeIds = (input) => {
    const values = Array.isArray(input) ? input : [input];
    return values
        .map((value) => String(value).trim().split('/').pop() || '')
        .filter((value, index, list) => /^\d+$/.test(value) && list.indexOf(value) === index);
};
/** Filters shared by every search (status, method). */
TypesenseDiscountSearch.baseFilters = (options) => {
    const filters = [];
    if (options.activeOnly !== false)
        filters.push(`status:=${TypesenseDiscountSearch.ACTIVE_STATUS}`);
    if (options.method)
        filters.push(`method:=${options.method}`);
    return filters;
};
const extendedTSClient = new ExtendedTypesenseClient();
/**
 * Direct client access (used by script--wiperSearch.ts). Never null: it delegates to the
 * real SearchClient, created lazily, so it also works if typesense.min.js loads after this script.
 * Throws (inside the caller's await) when the library is not loaded.
 * discounts() needs no library (POST /multi_search with fetch).
 */
const moobiTypeSenseClient = {
    collections: (collectionName) => extendedTSClient.requireClient().collections(collectionName),
    discounts: () => extendedTSClient.discounts()
};
