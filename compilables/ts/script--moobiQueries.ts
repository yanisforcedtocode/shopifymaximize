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

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

type VecProductData = {
    status: number;
    data: Array<{
        document: {
            bodyHTML: string;
            collectionTags: string[];
            createdAt: number;
            handle: string;
            hasOutOfStockVariants: boolean;
            id: string;
            imgSrc: string;
            metaSummary: string;
            order: number;
            origin: string[];
            price: number;
            published: number;
            series: string[];
            status: string;
            subSeries: string[];
            tags: string[];
            title: string;
            totalInventory: number;
            updatedAt: number;
            vec: number[];
            vendor: string;
        };
        highlight: Record<string, any>;
        highlights: any[];
        vector_distance: number;
    }>;
};

type VecSmtCollectonData = {
    status: number,
    data: Array<{
        document: {
            admin_graphql_api_id: string;
            body_html: string;
            handle: string;
            hasOutOfStockVariants: boolean;
            id: string;
            published_at?: string;
            published_scope: string;
            rules: [{ column: string, condition: string, relation: string }];
            sort_order: string;
            template_suffix: string;
            title: string;
            updated_at: string;
        };
        highlight: Record<string, any>;
        highlights: any[];
        vector_distance?: number;
    }>;
}

type smartCollectionProductList = {
    status: string,
    data: {
        id: number,
        title: string,
        type: string,
        products: {
            id: number,
            title: string,
            body_html: string,

            vendor: string,
            product_type: string,
            created_at: string,
            handle: string,
            updated_at: string,
            published_at: string,
            template_suffix: string,
            published_scope: string,
            tags: string,
            status: string,
            admin_graphql_api_id: string,
            options: [
                {
                    id: number,
                    product_id: number,
                    name: string,
                    position: number
                }
            ],
            images:
            {
                id: number,
                product_id: number,
                position: number,
                created_at: string,
                updated_at: string,
                alt: string,
                width: number,
                height: number,
                src: string,
                variant_ids: [],
                admin_graphql_api_id: string
            }[],

            image: {
                id: number,
                product_id: number,
                position: number,
                created_at: string,
                updated_at: string,
                alt: string,
                width: 1500,
                height: 1500,
                src: string,
                variant_ids: [],
                admin_graphql_api_id: string
            }
        }[]
    }
}

type TSBlogDocument = {
    "author": string;
    "blog_id": number;
    "body_html": string;
    "created_at": number;
    "handle": string;
    "id": string;
    "image.src": string;
    "image.alt": string;
    "image.height": string;
    "image.created_at": string;
    "image.width": string;
    "published_at": number;
    "summary_html": string;
    "tags": string[];
    "template_suffix": string;
    "title": string;
    "updated_at": number;
    "user_id": number;
    "vec": number[];
};

type VecArticleDataItem = {
    "document": TSBlogDocument;
    "highlight": Record<string, any>;
    "highlights": any[];
    "vector_distance": number;
};

type VecArticleData = {
    "status": number;
    "data": VecArticleDataItem[];
};

type MoobiEmbeddingResponse = { status: number, data: number[] }

/** Standard moobinavi envelope ({ status, results, data }). `T` defaults to `any` for backwards compatibility. */
interface MoobiApiEnvelope<T = any> {
    status: string;
    results?: number;
    data: T;
    [key: string]: unknown;
}

interface NavisSolutionData {
    navis: {
        createdAt: string;
        _id: string;
        part: string;
        problem: string;
        articleHandle: string;
        title: string;
        time: number;
        price: number;
        difficulty: number;
        product: {
            quantity: number;
            productHandle: string;
        }[]
    }[]
}

/** e.g. `moobiQueries.getMongoSolutionById<NavisSolutionData>(id)` resolves to this shape. */
interface NaviSolutionResponse extends MoobiApiEnvelope<NavisSolutionData> {
    results: number;
}

type MoobiCartItemProperty = { key: string, value: string }

type MoobiCartAddItem = {
    variantId: number,
    quantity: number,
    property?: MoobiCartItemProperty[]
}

type MoobiQueryParams = Record<string, string | number>

// ---------------------------------------------------------------------------
// MoobiQueries
// ---------------------------------------------------------------------------

class MoobiQueries {
    /** Primary moobinavi host — every backend URL is built against it, then re-targeted per attempt. */
    hostName: string
    /** Hosts tried in order when the primary is blocked / down (see requestJson). */
    fallbackHosts: string[]
    static localHost = "http://127.0.0.1:3000"
    static cloudHost = "https://moobinavi-sg.as.r.appspot.com"
    /** sessionStorage key remembering the last host that answered, so later calls try it first. */
    static ACTIVE_HOST_KEY = 'moobiQueries.activeHost'
    /** Per-attempt timeout for backend calls (a hanging host must not block the fallback). */
    static REQUEST_TIMEOUT_MS = 10000

    constructor(hostname: string, fallbackHosts: string[] = []) {
        this.hostName = MoobiQueries.normalizeHost(hostname)
        this.fallbackHosts = fallbackHosts.map(MoobiQueries.normalizeHost).filter((h) => h && h !== this.hostName)
    }

    private static normalizeHost = (host: string): string => host.replace(/\/+$/, '')

    /**
     * The local dev server is only a valid fallback on development / preview themes or on
     * the local dev URL. On the published theme a request to 127.0.0.1 is useless for real
     * visitors and newer Chrome versions show them a "local network access" permission prompt.
     */
    static isDevContext = (): boolean => {
        const host = window.location.hostname
        if (host === '127.0.0.1' || host === 'localhost') return true
        const role = (window as any).Shopify?.theme?.role
        return typeof role === 'string' && role !== 'main'
    }

    // ----------------------------- internals ------------------------------

    /** Builds `${hostName}${path}?k=v` with every value URI-encoded. */
    private buildUrl = (path: string, params?: MoobiQueryParams, host: string = this.hostName): string => {
        const query = params
            ? Object.entries(params)
                .map(([key, value]) => `${encodeURIComponent(key)}=${encodeURIComponent(String(value))}`)
                .join('&')
            : ''
        return `${host}${path}${query ? `?${query}` : ''}`
    }

    /** Backend hosts in try order: the last host that worked (this session) first, then primary, then fallbacks. */
    private hostOrder = (): string[] => {
        const hosts = [this.hostName, ...this.fallbackHosts]
        let active: string | null = null
        try { active = sessionStorage.getItem(MoobiQueries.ACTIVE_HOST_KEY) } catch { /* storage disabled */ }
        return active && hosts.includes(active) ? [active, ...hosts.filter((h) => h !== active)] : hosts
    }

    private rememberHost = (host: string): void => {
        try { sessionStorage.setItem(MoobiQueries.ACTIVE_HOST_KEY, host) } catch { /* storage disabled */ }
    }

    /** One fetch + JSON.parse. Throws on network/CORS errors, timeouts, 5xx and non-JSON bodies. */
    private fetchJsonOnce = async <T>(url: string, init: RequestInit, timeoutMs?: number): Promise<T> => {
        const controller = timeoutMs ? new AbortController() : null
        const timer = controller ? window.setTimeout(() => controller.abort(), timeoutMs) : undefined
        try {
            const response = await fetch(url, controller ? { ...init, signal: controller.signal } : init)
            if (timeoutMs && response.status >= 500) throw new Error(`HTTP ${response.status}`)
            const text = await response.text()
            return JSON.parse(text) as T
        } finally {
            window.clearTimeout(timer)
        }
    }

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
    private requestJson = async <T, F>(label: string, url: string, init: RequestInit, fallback: F): Promise<T | F> => {
        const isBackend = url.startsWith(this.hostName + '/')
        if (!isBackend) {
            try {
                return await this.fetchJsonOnce<T>(url, init)
            } catch (err) {
                console.warn(`[MoobiQueries.${label}] request failed`, url, err)
                return fallback
            }
        }

        const path = url.slice(this.hostName.length)
        const hosts = this.hostOrder()
        for (let i = 0; i < hosts.length; i++) {
            try {
                const data = await this.fetchJsonOnce<T>(hosts[i] + path, init, MoobiQueries.REQUEST_TIMEOUT_MS)
                if (hosts[i] !== this.hostName) console.info(`[MoobiQueries.${label}] answered by fallback host ${hosts[i]}`)
                this.rememberHost(hosts[i])
                return data
            } catch (err) {
                const next = hosts[i + 1]
                console.warn(`[MoobiQueries.${label}] ${hosts[i]} failed${next ? ` — trying ${next}` : ''}`, err)
            }
        }
        return fallback
    }

    private getJson = <T, F>(label: string, url: string, fallback: F, redirect: RequestRedirect = 'manual'): Promise<T | F> => {
        return this.requestJson<T, F>(label, url, { method: 'GET', redirect }, fallback)
    }

    private postJson = <T, F>(label: string, url: string, body: unknown, fallback: F, extra: RequestInit = {}): Promise<T | F> => {
        return this.requestJson<T, F>(label, url, {
            method: 'POST',
            headers: { "Content-Type": "application/json" },
            redirect: 'manual',
            body: JSON.stringify(body),
            ...extra
        }, fallback)
    }

    /** Parses `html` and returns the innerHTML of `selector`, or null when it is missing. */
    private getSectionInnerHTML = (html: string, selector: string): string | null => {
        if (typeof html !== 'string') return null
        const elm = new DOMParser().parseFromString(html, "text/html").querySelector(selector)
        return elm ? elm.innerHTML : null
    }

    /** Re-renders the element `#divId` (which carries data-sectionid) from the Section Rendering API. */
    private rerenderSectionDiv = async (divId: string): Promise<void> => {
        const mainDiv = document.getElementById(divId)
        if (!mainDiv) return
        const sectionId = mainDiv.dataset.sectionid
        if (!sectionId) return
        const sectionRes = await this.renderSection<sectionRenderResponse>([sectionId])
        const sectionString = sectionRes?.[sectionId]
        if (typeof sectionString !== 'string') return
        const sectionInnerHTML = this.getSectionInnerHTML(sectionString, `#${divId}`)
        if (sectionInnerHTML === null) return
        mainDiv.innerHTML = sectionInnerHTML
    }

    // ------------------------ moobinavi-sg backend ------------------------

    /** GET /api/v00/dynamicHP/getOnepdt — resolves `null` on error. */
    public getPdtDetails = async <T = any>(handle: string): Promise<T | null> => {
        return this.getJson<T, null>('getPdtDetails', this.buildUrl('/api/v00/dynamicHP/getOnepdt', { handle }), null)
    }

    /** GET /api/v00/comparisons/param — resolves the envelope when `results` is truthy, `false` when empty, `undefined` on error. */
    public getPdtCpr = async <T = any>(handle: string): Promise<MoobiApiEnvelope<T> | false | undefined> => {
        const data = await this.getJson<MoobiApiEnvelope<T> | null, undefined>('getPdtCpr', this.buildUrl('/api/v00/comparisons/param', { handle }), undefined)
        if (data === undefined || data === null) return undefined
        return data.results ? data : false
    }

    /** GET /api/v00/solutions — resolves the envelope when `results` is truthy, `false` when empty, `undefined` on error. */
    public getMongoSolutionById = async <T = any>(id: string): Promise<MoobiApiEnvelope<T> | false | undefined> => {
        const data = await this.getJson<MoobiApiEnvelope<T> | null, undefined>('getMongoSolutionById', this.buildUrl('/api/v00/solutions', { _id: id }), undefined)
        if (data === undefined || data === null) return undefined
        return data.results ? data : false
    }

    /** POST /api/v00/dynamicHP/getPdtListsByTags — resolves `envelope.data`, `undefined` on error. */
    public getPdtLists = async <T = any>(tags: string[]): Promise<T | undefined> => {
        const data = await this.postJson<MoobiApiEnvelope<T> | null, undefined>(
            'getPdtLists',
            this.buildUrl('/api/v00/dynamicHP/getPdtListsByTags'),
            { tags },
            undefined,
            { mode: 'cors' }
        )
        return data === undefined || data === null ? undefined : data.data
    }

    /** GET /api/v00/dynamicHP/getPdtListsById — `undefined` on error. */
    public getProductListbyCollectionId = async (id: string): Promise<smartCollectionProductList | undefined> => {
        return this.getJson<smartCollectionProductList, undefined>('getProductListbyCollectionId', this.buildUrl('/api/v00/dynamicHP/getPdtListsById', { id }), undefined)
    }

    /** GET /api/moobiPoints/reconPointsById — `undefined` on error. */
    public reconMoobiPoints = async <T = any>(userId: number): Promise<T | undefined> => {
        return this.getJson<T, undefined>('reconMoobiPoints', this.buildUrl('/api/moobiPoints/reconPointsById', { customerId: userId }), undefined)
    }

    /** GET /api/carWashNavi/vArticles — `undefined` on error. */
    public articleVectorSearch = async (handle: string): Promise<VecArticleData | undefined> => {
        return this.getJson<VecArticleData, undefined>('articleVectorSearch', this.buildUrl('/api/carWashNavi/vArticles', { articleQ: handle }), undefined, 'follow')
    }

    /** GET /api/carWashNavi/vProducts — `undefined` on error. */
    public productVectorSearch = async (handle: string): Promise<VecProductData | undefined> => {
        return this.getJson<VecProductData, undefined>('productVectorSearch', this.buildUrl('/api/carWashNavi/vProducts', { productQ: handle }), undefined, 'follow')
    }

    /** GET /api/carWashNavi/vSmtCollections — `undefined` on error. */
    public smtCollectionVectorSearch = async (handle: string): Promise<VecSmtCollectonData | undefined> => {
        return this.getJson<VecSmtCollectonData, undefined>('smtCollectionVectorSearch', this.buildUrl('/api/carWashNavi/vSmtCollections', { collectionQ: handle }), undefined, 'follow')
    }

    /** GET /api/v00/dynamicHP/embedquery — `undefined` on error. */
    public getEmbeddings = async (handle: string): Promise<MoobiEmbeddingResponse | undefined> => {
        return this.getJson<MoobiEmbeddingResponse, undefined>('getEmbeddings', this.buildUrl('/api/v00/dynamicHP/embedquery', { searchQuery: handle }), undefined, 'follow')
    }

    // ------------------------ Shopify storefront --------------------------

    /** GET /recommendations/products.json — `undefined` on error. */
    public getRecommendationsbyProductId = async <T = any>(id: number, limit: number): Promise<T | undefined> => {
        return this.getJson<T, undefined>('getRecommendationsbyProductId', this.buildUrl('/recommendations/products.json', { product_id: id, limit }, ''), undefined)
    }

    /** POST /cart/change.js — `id` is the line item key or variant id. `undefined` on error. */
    public changeCartItem = async <T = any>(id: string, quantity: number): Promise<T | undefined> => {
        return this.postJson<T, undefined>('changeCartItem', '/cart/change.js', { id, quantity }, undefined)
    }

    /** GET /cart.js — `undefined` on error. */
    public getCartItems = async <T = any>(): Promise<T | undefined> => {
        return this.getJson<T, undefined>('getCartItems', '/cart.js', undefined)
    }

    /** POST /cart/add.js — 4xx bodies (e.g. { status: 422, ... }) are returned, not thrown. `undefined` on network error. */
    public addCartItem = async <T = any>(items: MoobiCartAddItem[]): Promise<T | undefined> => {
        const bodyItems = items.map((item) => {
            const bodyObject: { id: number, quantity: number, properties?: Record<string, string> } = {
                id: item.variantId,
                quantity: item.quantity
            }
            if (item.property) {
                bodyObject.properties = Object.fromEntries(item.property.map((prop) => [prop.key, prop.value]))
            }
            return bodyObject
        })
        return this.postJson<T, undefined>('addCartItem', '/cart/add.js', { items: bodyItems }, undefined)
    }

    /** GET /?sections=a,b — Section Rendering API (max 5 sections per request). `undefined` on error. */
    public renderSection = async <T = any>(sectionId: string[]): Promise<T | undefined> => {
        const sections = sectionId.map((id) => encodeURIComponent(id)).join(',')
        return this.getJson<T, undefined>('renderSection', `/?sections=${sections}`, undefined)
    }

    /** [OLD THEME DOM] Re-renders #main-cart-div. No-op when the element is absent (it is, in Maximize). */
    public renderMainCart = async (): Promise<void> => {
        await this.rerenderSectionDiv('main-cart-div')
    }

    /** [OLD THEME DOM] Re-renders #redeemOptionsWrapper. No-op when the element is absent. */
    public renderMainCartMoobiPointsRedeem = async (): Promise<void> => {
        await this.rerenderSectionDiv('redeemOptionsWrapper')
    }

    // ------------------------------ misc ----------------------------------

    /** Fetches a URL and parses it as an HTML Document. Rejects on network / non-2xx errors (unchanged behaviour). */
    public fetchAndParseDOM = async (url: string): Promise<Document> => {
        try {
            const response = await fetch(url)
            if (!response.ok) {
                throw new Error(`Network response was not ok: ${response.status} ${response.statusText}`)
            }
            const htmlText = await response.text()
            return new DOMParser().parseFromString(htmlText, 'text/html')
        } catch (error) {
            console.error('[MoobiQueries.fetchAndParseDOM] Error fetching and parsing DOM:', error)
            throw error
        }
    }

    /** GET /products/{handle}.json — resolves the raw `{ product }` response, `undefined` on error. */
    public getProductDataByHandle = async <T = any>(handle: string): Promise<T | undefined> => {
        return this.getJson<T, undefined>('getProductDataByHandle', `/products/${encodeURIComponent(handle)}.json`, undefined)
    }

    /** /products/{handle}.json adapted to ShopifyProductData (prices in cents). `null` on error / not found. */
    public getProductData = async (handle: string): Promise<ShopifyProductData | null> => {
        const response = await this.getProductDataByHandle<ShopifyProductJsonResponse>(handle)
        return MoobiProductJsonAdaptor.toProductData(response)
    }
}

// const moobiQueries = new MoobiQueries('https://moobiwashrepairnavi.df.r.appspot.com')
// Live service first; the local dev server is a fallback on development/preview themes only.
const moobiQueries = new MoobiQueries(
    MoobiQueries.cloudHost,
    MoobiQueries.isDevContext() ? [MoobiQueries.localHost] : []
)
