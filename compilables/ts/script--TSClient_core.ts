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
// Discounts ("shopify_discounts_vec") — see TypesenseDiscountSearch
// ---------------------------------------------------------------------------

/**
 * Document of "shopify_discounts_vec" (synced from the Admin API). id = Shopify discount id (string).
 * Dates are unix seconds. Product / collection ids are bare numeric ids as strings.
 * appliesToTruncated: the gets/buys id lists are incomplete (too many items to sync).
 */
type ShopifyDiscountDoc = {
  id: string;
  gid?: string;
  /** 'automatic' | 'code' */
  method: string;
  /** e.g. 'basic' | 'bxgy' | 'free_shipping' | 'app' */
  type: string;
  title: string;
  summary?: string;
  /** 'ACTIVE' | 'SCHEDULED' | 'EXPIRED' */
  status: string;
  startsAt: number;
  endsAt?: number;
  createdAt: number;
  updatedAt: number;
  /** 'PRODUCT' | 'ORDER' | 'SHIPPING' */
  discountClasses: string[];
  combinesWithOrder: boolean;
  combinesWithProduct: boolean;
  combinesWithShipping: boolean;
  usageCount: number;
  usesPerOrderLimit?: number;
  /** 'percentage' | 'fixed_amount' */
  valueType?: string;
  valuePercentage?: number;
  valueAmount?: number;
  appliesOnEachItem?: boolean;
  currency?: string;
  maxShippingPrice?: number;
  appDiscountTitle?: string;
  /** 'subtotal' | 'quantity' */
  minRequirementType?: string;
  minQuantity?: number;
  minSubtotal?: number;
  getsAllItems: boolean;
  getsQuantity?: number;
  getsProductIds?: string[];
  getsProductTitles?: string[];
  getsProductHandles?: string[];
  getsCollectionIds?: string[];
  getsCollectionTitles?: string[];
  getsCollectionHandles?: string[];
  buysQuantity?: number;
  buysAmount?: number;
  buysProductIds?: string[];
  buysProductTitles?: string[];
  buysProductHandles?: string[];
  buysCollectionIds?: string[];
  buysCollectionTitles?: string[];
  buysCollectionHandles?: string[];
  appliesToTruncated: boolean;
  /** Not in the index schema yet: the code(s) of a code discount. */
  code?: string;
  codes?: string[];
}

type ShopifyDiscountHit = {
  document: ShopifyDiscountDoc;
  /** Vector searches only: distance to the query (lower = closer). */
  vector_distance?: number;
}

type DiscountSearchOptions = {
  /** Only status ACTIVE (default true). */
  activeOnly?: boolean;
  /** Id searches only: also return discounts on every item (getsAllItems), e.g. whole-order discounts (default false). */
  includeAllItems?: boolean;
  /** Only 'automatic' or only 'code' discounts. */
  method?: 'automatic' | 'code';
  /** Page size of id searches (default 50). */
  perPage?: number;
}

type DiscountVectorSearchOptions = DiscountSearchOptions & {
  /** Nearest neighbours to return (default 10). */
  k?: number;
}

/** A Shopify id: number, numeric string or gid ("gid://shopify/Product/123"); or a list of them (matches any). */
type DiscountIdInput = string | number | Array<string | number>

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

  /** Shopify discounts with a 1536-d embedding in field `vec`; document id = Shopify discount id. */
  static readonly SHOPIFY_DISCOUNTS_VEC = 'shopify_discounts_vec'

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

  private discountSearch: TypesenseDiscountSearch | null = null

  /** Discount searches on "shopify_discounts_vec" (one shared instance). */
  public discounts = (): TypesenseDiscountSearch => {
    if (!this.discountSearch) this.discountSearch = new TypesenseDiscountSearch(ExtendedTypesenseClient.SHOPIFY_DISCOUNTS_VEC)
    return this.discountSearch
  }
}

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
  static readonly ACTIVE_STATUS = 'ACTIVE'
  static readonly DEFAULT_PER_PAGE = 50
  static readonly DEFAULT_K = 10

  constructor(private readonly collection: string) {}

  /** Bare numeric ids from numbers, numeric strings or gids; anything else is dropped. */
  static readonly normalizeIds = (input: DiscountIdInput): string[] => {
    const values = Array.isArray(input) ? input : [input]
    return values
      .map((value) => String(value).trim().split('/').pop() || '')
      .filter((value, index, list) => /^\d+$/.test(value) && list.indexOf(value) === index)
  }

  /** Filters shared by every search (status, method). */
  private static readonly baseFilters = (options: DiscountSearchOptions): string[] => {
    const filters: string[] = []
    if (options.activeOnly !== false) filters.push(`status:=${TypesenseDiscountSearch.ACTIVE_STATUS}`)
    if (options.method) filters.push(`method:=${options.method}`)
    return filters
  }

  /** Text → 1536-d vector through moobinavi (moobiQueries.getEmbeddings). null when unavailable. */
  // A static method, not an async arrow field: tsc (es2016) emits a global `var _a` class alias
  // for async static arrow fields, which collides across these non-module scripts.
  static async embed(text: string): Promise<number[] | null> {
    if (typeof moobiQueries === 'undefined') {
      console.warn('[TypesenseDiscountSearch] moobiQueries not available (script--moobiQueries.js) — pass a vector instead')
      return null
    }
    const response = await moobiQueries.getEmbeddings(text)
    return Array.isArray(response?.data) && response!.data.length ? response!.data : null
  }

  private readonly run = async (label: string, search: Record<string, unknown>): Promise<ShopifyDiscountHit[] | null> => {
    try {
      return await ExtendedTypesenseClient.multiSearch<ShopifyDiscountDoc>({
        collection: this.collection,
        exclude_fields: 'vec',
        ...search
      })
    } catch (error) {
      console.warn(`[TypesenseDiscountSearch.${label}] search failed`, error)
      return null
    }
  }

  /** Discounts whose `field` (a string[] of ids) holds any of `ids`, newest start first. */
  private readonly byIdField = async (field: string, ids: DiscountIdInput, options: DiscountSearchOptions = {}): Promise<ShopifyDiscountHit[] | null> => {
    const list = TypesenseDiscountSearch.normalizeIds(ids)
    if (!list.length) return []
    const match = `${field}:=[${list.map((id) => `\`${id}\``).join(',')}]`
    const scope = options.includeAllItems ? `(${match} || getsAllItems:=true)` : match
    return this.run(field, {
      q: '*',
      filter_by: [scope, ...TypesenseDiscountSearch.baseFilters(options)].join(' && '),
      sort_by: 'startsAt:desc',
      per_page: options.perPage ?? TypesenseDiscountSearch.DEFAULT_PER_PAGE
    })
  }

  /** Discounts that give a discount on these collections (customerGets). */
  public byGetsCollectionId = (ids: DiscountIdInput, options?: DiscountSearchOptions) => this.byIdField('getsCollectionIds', ids, options)

  /** Discounts that give a discount on these products (customerGets). */
  public byGetsProductId = (ids: DiscountIdInput, options?: DiscountSearchOptions) => this.byIdField('getsProductIds', ids, options)

  /** Buy X get Y discounts whose "buy" side includes these collections (customerBuys). */
  public byBuysCollectionId = (ids: DiscountIdInput, options?: DiscountSearchOptions) => this.byIdField('buysCollectionIds', ids, options)

  /** Buy X get Y discounts whose "buy" side includes these products (customerBuys). */
  public byBuysProductId = (ids: DiscountIdInput, options?: DiscountSearchOptions) => this.byIdField('buysProductIds', ids, options)

  /**
   * Nearest discounts to a text (embedded by moobinavi) or a ready 1536-d vector, closest first.
   * Resolves null when the text can't be embedded or the search fails.
   */
  public vectorSearch = async (query: string | number[], options: DiscountVectorSearchOptions = {}): Promise<ShopifyDiscountHit[] | null> => {
    if (typeof query === 'string' && !query.trim()) return []
    const vector = typeof query === 'string' ? await TypesenseDiscountSearch.embed(query.trim()) : query
    if (!vector || !vector.length) return null
    const k = options.k ?? TypesenseDiscountSearch.DEFAULT_K
    const filters = TypesenseDiscountSearch.baseFilters(options)
    const hits = await this.run('vectorSearch', {
      q: '*',
      vector_query: `vec:([${vector.join(',')}], k:${k})`,
      filter_by: filters.length ? filters.join(' && ') : undefined,
      per_page: k
    })
    return hits ? [...hits].sort((a, b) => (a.vector_distance ?? 0) - (b.vector_distance ?? 0)) : null
  }
}

/** moobiTypeSenseClient: the typesense-js style `collections()` plus `discounts()`. */
type MoobiTypesenseClient = TypesenseSearchClient & {
  discounts: () => TypesenseDiscountSearch;
}

const extendedTSClient = new ExtendedTypesenseClient()
/**
 * Direct client access (used by script--wiperSearch.ts). Never null: it delegates to the
 * real SearchClient, created lazily, so it also works if typesense.min.js loads after this script.
 * Throws (inside the caller's await) when the library is not loaded.
 * discounts() needs no library (POST /multi_search with fetch).
 */
const moobiTypeSenseClient: MoobiTypesenseClient = {
  collections: (collectionName: string) => extendedTSClient.requireClient().collections(collectionName),
  discounts: () => extendedTSClient.discounts()
}
