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

// ---------------------------------------------------------------------------
// Ambient types for the subset of typesense-js (global build) used here
// ---------------------------------------------------------------------------

type TypesenseNodeConfig = {
  host: string;
  port: string | number;
  protocol: 'http' | 'https';
  path?: string;
}

type TypesenseSearchClientConfig = {
  nodes: TypesenseNodeConfig[];
  apiKey: string;
  connectionTimeoutSeconds?: number;
  cacheSearchResultsForSeconds?: number;
  numRetries?: number;
}

interface TypesenseSearchDocuments {
  /** Accepts TSSearchParams or any other Typesense search-parameter object (e.g. WiperSearchOption). */
  search: <TDoc = any, TParams extends object = TSSearchParams>(params: TParams) => Promise<TypesenseServerResponse<TDoc>>;
}

interface TypesenseSearchCollection {
  documents: () => TypesenseSearchDocuments;
}

interface TypesenseSearchClient {
  collections: (collectionName: string) => TypesenseSearchCollection;
}

interface TypesenseGlobal {
  SearchClient: new (config: TypesenseSearchClientConfig) => TypesenseSearchClient;
  Client: new (config: TypesenseSearchClientConfig) => unknown;
  Errors: Record<string, new (...args: any[]) => Error>;
}

/** Provided by assets/typesense.min.js. May be missing if that script is not loaded. */
declare var Typesense: TypesenseGlobal | undefined;

/** Error shape thrown by typesense-js (HTTP errors carry httpStatus). */
type TypesenseRequestError = Error & { httpStatus?: number };

// ---------------------------------------------------------------------------
// Search types
// ---------------------------------------------------------------------------

type TSSearchOptions = {
  q: string;
  qby: string;
  filterBy?: string | undefined;
  filterString?: string | undefined;
  facetby?: string | undefined;
  pageNo?: number | undefined;
  perPage?: number | undefined;
}

type TSSearchParams = {
  q: string;
  query_by: string;
  sort_by: string;
  facet_by: string;
  max_facet_values: number;
  filter_by: string;
  per_page: number;
  page: number;
}

/** @deprecated misspelled name kept for compatibility — use TSSearchParams. */
type TSSearchParans = TSSearchParams

type TypesenseFacetCount = {
  field_name: string;
  counts: { count: number, highlighted: string, value: string }[];
  stats?: Record<string, number>;
}

type TypesenseHits<TDoc = any> = {
  highlights: any[];
  highlight?: Record<string, any>;
  text_match?: number;
  document: TDoc;
}

type TypesenseServerResponse<TDoc = any> = {
  facet_counts: TypesenseFacetCount[];
  found: number;
  hits: TypesenseHits<TDoc>[];
  out_of: number;
  page: number;
  request_params: {
    collection_name: string;
    per_page: number;
    q: string;
  };
  search_cutoff: boolean;
  search_time_ms: number;
};

// ---------------------------------------------------------------------------
// multi_search (no typesense.min.js needed)
// ---------------------------------------------------------------------------

/** Document of the "smartCollections_vec" collection. id = Shopify collection id (as a string). */
type SmartCollectionVecDoc = {
  id: string;
  handle: string;
  title: string;
  image?: { src: string; alt: string | null; width: number; height: number } | null;
  published_at?: string | null;
  published_scope?: string;
}

type SmartCollectionVecHit = {
  document: SmartCollectionVecDoc;
  vector_distance?: number;
}

type TypesenseMultiSearchHit<TDoc> = { document: TDoc; vector_distance?: number }

type TypesenseMultiSearchResponse<TDoc> = {
  results: Array<{ hits?: TypesenseMultiSearchHit<TDoc>[]; found?: number; error?: string; code?: number }>;
}

// ---------------------------------------------------------------------------
// ExtendedTypesenseClient
// ---------------------------------------------------------------------------

class ExtendedTypesenseClient {
  static readonly config: TypesenseSearchClientConfig = {
    nodes: [{
      host: '2y9h70d3prw6uv8jp-1.a1.typesense.net',
      port: '443',
      protocol: 'https'
    }],
    // search-only key
    apiKey: 'itq7jicFo1XypYg2paZKPQx0qxJFgbG6',
    connectionTimeoutSeconds: 2
  }

  /** Smart collections with a 1536-d embedding in field `vec`; document id = Shopify collection id. */
  static readonly SMART_COLLECTIONS_VEC = 'smartCollections_vec'

  /**
   * One search through POST /multi_search (POST: a vector is too long for a GET query string).
   * Uses only `config` + fetch. Throws on HTTP errors and on a search error.
   */
  // A static method, not an async arrow field: tsc (es2016) emits a global `var _a` class alias
  // for async static arrow fields, which collides across these non-module scripts.
  static async multiSearch<TDoc>(search: Record<string, unknown>): Promise<TypesenseMultiSearchHit<TDoc>[]> {
    const node = ExtendedTypesenseClient.config.nodes[0]
    const response = await fetch(`${node.protocol}://${node.host}:${node.port}/multi_search`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-TYPESENSE-API-KEY': ExtendedTypesenseClient.config.apiKey },
      body: JSON.stringify({ searches: [search] })
    })
    if (!response.ok) throw new Error(`multi_search HTTP ${response.status}`)
    const data: TypesenseMultiSearchResponse<TDoc> = await response.json()
    const result = data.results?.[0]
    if (!result || result.error) throw new Error(`multi_search: ${result?.error || 'no result'}`)
    return result.hits || []
  }

  /** null when the Typesense library is not loaded yet; created lazily on first search. */
  public client: TypesenseSearchClient | null = null

  constructor() {
    // Pages that only need `config` (e.g. script--personalizedCollections) don't load
    // typesense.min.js — stay quiet here; getClient() warns on first real use.
    this.client = typeof Typesense !== 'undefined' ? ExtendedTypesenseClient.createClient() : null
  }

  private static createClient = (): TypesenseSearchClient | null => {
    if (typeof Typesense === 'undefined' || !Typesense?.SearchClient) {
      console.warn('[ExtendedTypesenseClient] Typesense library not loaded (assets/typesense.min.js)')
      return null
    }
    return new Typesense.SearchClient(ExtendedTypesenseClient.config)
  }

  private getClient = (): TypesenseSearchClient | null => {
    if (!this.client) this.client = ExtendedTypesenseClient.createClient()
    return this.client
  }

  /** Same as getClient, but throws a clear error when the library is missing (for direct callers). */
  public requireClient = (): TypesenseSearchClient => {
    const client = this.getClient()
    if (!client) throw new Error("[ExtendedTypesenseClient] Typesense library not loaded (assets/typesense.min.js)")
    return client
  }

  // create search params
  static getSearchParams = (options: TSSearchOptions): TSSearchParams => {
    const filterString = options.filterBy && options.filterString ? `${options.filterBy}:${options.filterString}` : ''
    return {
      q: options.q,
      query_by: options.qby,
      sort_by: '_text_match:desc',
      facet_by: options.facetby || "",
      max_facet_values: 50,
      filter_by: filterString,
      per_page: options.perPage || 50,
      page: options.pageNo || 1
    }
  }

  // core search function — resolves null on any error (never throws)
  private searchCollection = async <TDoc = any>(options: TSSearchOptions, collection: string): Promise<TypesenseServerResponse<TDoc> | null> => {
    const client = this.getClient()
    if (!client) return null
    try {
      const params = ExtendedTypesenseClient.getSearchParams(options)
      return await client.collections(collection).documents().search<TDoc>(params)
    } catch (error) {
      const err = error as TypesenseRequestError
      console.warn(`[ExtendedTypesenseClient] search failed on "${collection}"`, err?.httpStatus ?? '', err?.message ?? err)
      return null
    }
  }

  // collection search functions
  public searchArticleColZH01 = async <TDoc = any>(options: TSSearchOptions): Promise<TypesenseServerResponse<TDoc> | null> => {
    return this.searchCollection<TDoc>(options, "shopify_articles_zh_01")
  }
}

const extendedTSClient = new ExtendedTypesenseClient()
/**
 * Direct client access (used by e.g. script--wiperSearchGzox.ts). Never null: it delegates to the
 * real SearchClient, created lazily, so it also works if typesense.min.js loads after this script.
 * Throws (inside the caller's await) when the library is not loaded.
 */
const moobiTypeSenseClient: TypesenseSearchClient = {
  collections: (collectionName: string) => extendedTSClient.requireClient().collections(collectionName)
}
