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
const extendedTSClient = new ExtendedTypesenseClient();
/**
 * Direct client access (used by e.g. script--wiperSearchGzox.ts). Never null: it delegates to the
 * real SearchClient, created lazily, so it also works if typesense.min.js loads after this script.
 * Throws (inside the caller's await) when the library is not loaded.
 */
const moobiTypeSenseClient = {
    collections: (collectionName) => extendedTSClient.requireClient().collections(collectionName)
};
