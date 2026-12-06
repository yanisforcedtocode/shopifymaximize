/* =============================================================================
 * script--wiperSearch.ts
 * Master wiper-size search controller (global, non-module script).
 * Defines types + `WiperSearchController` only — it does NOT create an instance.
 * Instances live in their own files, loaded AFTER this one:
 *   - script--wiperSearch3M.ts   -> wiperController      (3M Ultimate / Extreme)
 *   - script--wiperSearchGzox.ts -> wiperGzoxController  (SOFT99 G'zox)
 * Runtime dependencies (looked up when used, not at load):
 *   moobiTypeSenseClient (script--TSClient_core.js), moobiQueries + MoobiUtilities
 *   (script--moobiQueries.js / script--moobiObjects.js).
 * ========================================================================== */

// ---------------------------------------------------------------------------
// Types
// ---------------------------------------------------------------------------

type WiperSearchSectionIds = {
    brandSelect: string,
    queryTextField: string,
    resultsArea: string,
    queriesVP: string,
    resultCount: string,
    /** defaults to 'wiperResearchPagination_container' */
    pagination?: string
}

type WiperSearchStates = {
    brand: {
        brand: string | undefined,
        brandQuery: string | undefined,
    },
    model: {
        modelQuery: string | undefined,
        timer: () => boolean
    },
    query: {
        page: number,
        per_page: number
    },
    result: {
        documents: {}[],
    },
    sectionsId: WiperSearchSectionIds
}

type WiperSearchOption = {
    q: string,
    query_by: string,
    sort_by: string,
    facet_by: string,
    max_facet_values: number,
    filter_by: string,
    per_page: number,
    page: number
}

type WiperSearchCountItem = {
    count: number;
    highlighted: string;
    value: string;
};

type WiperSearchFacetCount = {
    counts: WiperSearchCountItem[];
    field_name: string;
    stats: {
        total_values: number;
    };
};

type WiperSearchDocument = {
    adaptor: string;
    name: string;
    brand: string;
    code: string;
    id: string;
    inch_driver: string;
    inch_side: string;
    model: string;
    /** "ultimate" | "extreme" (wiperSearchData), "gZox" (gzoxWiperSearchData) */
    product: string;
    year: string;
    remark: "Disable" | undefined
};

type WiperSearchHighlightItem = {
    matched_tokens: string[];
    snippet: string;
};

type WiperSearchHighlight = {
    [key: string]: WiperSearchHighlightItem; // dynamic keys based on the field name
};

type WiperSearchTextMatchInfo = {
    best_field_score: string;
    best_field_weight: number;
    fields_matched: number;
    score: string;
    tokens_matched: number;
};

type WiperSearchHitItem = {
    document: WiperSearchDocument;
    highlight: WiperSearchHighlight;
    highlights: WiperSearchHighlight[];
    text_match: number;
    text_match_info: WiperSearchTextMatchInfo;
};

type WiperSearchSearchResponse = {
    facet_counts: WiperSearchFacetCount[];
    found: number;
    hits: WiperSearchHitItem[];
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

type WiperInfo = {
    title: string
    handle: string
    variants: {
        id: number;
        title: string;
        price: string;
        sku: string | null;
    }[];
    image: string;
    href: string;
}

/** Shopify product shown in the result overlay; fallbacks are used when the product fetch fails. */
type WiperProductConfig = {
    handle: string,
    fallbackTitle: string,
    fallbackImage: string
}

type WiperSearchConfig = {
    /** Typesense collection to search */
    collection: string,
    sectionsId: WiperSearchSectionIds,
    /** Maps WiperSearchDocument.product to a Shopify product. Key "" = documents without a product value. */
    products: Record<string, WiperProductConfig>,
    perPage?: number
}

// ---------------------------------------------------------------------------
// WiperSearchController (master)
// ---------------------------------------------------------------------------

class WiperSearchController {
    /** Shared product catalogue for instances to pick from. */
    static readonly PRODUCTS = {
        ultimate: {
            handle: '3m-hk-ultimate-coating-wiper-blades',
            fallbackTitle: '3M 極致鍍膜水撥 Ultimate Coating Wiper Blades',
            fallbackImage: 'https://cdn.shopify.com/s/files/1/0046/0990/0618/files/3M_HK_Ultimate_Coating_Wiper_blade_U_hook_for_Japanese_cars_Moobi_main_07f43ed5-6b09-48b7-9d2b-17ca1fea264d.jpg?v=1703838995'
        },
        extreme: {
            handle: '3m-hk-extreme-coating-wiper-blades-for-european-cars',
            fallbackTitle: '3M 至尊鍍膜水撥 Extreme Coating Wiper Blades',
            fallbackImage: 'https://cdn.shopify.com/s/files/1/0046/0990/0618/files/3M_HK_Extreme_Coating_Wiper_blade_multifit_for_European_cars_Moobi_main_e061e446-3643-4754-815c-bc9a17f14daa.jpg?v=1703838997'
        },
        gZox: {
            handle: 'soft99-gzox-rain-repellent-coating-wiper-blades',
            fallbackTitle: "SOFT99 G'zox 超視野鍍膜水撥 Rain Repellent Coating Wiper Blades",
            fallbackImage: 'https://cdn.shopify.com/s/files/1/0046/0990/0618/files/SOFT99-Gzox-wipers-Moobi-HK-main.jpg?v=1763573954'
        },
        hepa: {
            handle: 'hepa-king-silicone-coating-wiper-blades',
            fallbackTitle: 'Hepa King 矽膠鍍膜水撥 Silicone Coating Wiper Blades',
            fallbackImage: 'https://cdn.shopify.com/s/files/1/0046/0990/0618/files/HK_Moobi-WiperInfoIMG_06.jpg?v=1747050133'
        }
    } satisfies Record<string, WiperProductConfig>

    static readonly DEFAULT_PAGINATION_ID = 'wiperResearchPagination_container'

    readonly config: WiperSearchConfig
    initState: WiperSearchStates
    currentState: WiperSearchStates

    constructor(config: WiperSearchConfig) {
        this.config = config
        this.initState = {
            brand: {
                brand: undefined,
                brandQuery: undefined,
            },
            model: {
                modelQuery: undefined,
                timer: this.createRefactoryTracker(1500)
            },
            query: {
                page: 1,
                per_page: config.perPage ?? 10
            },
            result: {
                documents: [],
            },
            sectionsId: { ...config.sectionsId }
        }
        this.currentState = JSON.parse(JSON.stringify(this.initState))
        this.init()
    }

    // ------------------------------ init ----------------------------------
    init = (): void => {
        this.listenToModelQuery()
        this.hydrateBrandItems()
    }

    // ----------------------------- hydrate --------------------------------
    listenToModelQuery = (): void => {
        const textField = document.getElementById(this.initState.sectionsId.queryTextField) as HTMLInputElement | null
        if (!textField) return
        textField.addEventListener('input', () => { this.changeQueryHandler(textField.value) })
        // also catches autofill / programmatic changes that do not fire `input`
        setInterval(() => { this.changeQueryHandler(textField.value) }, 1500)
    }

    hydrateBrandItems = (): void => {
        const brandContainer = document.getElementById(this.initState.sectionsId.brandSelect)
        if (!brandContainer) return
        const brandItems = Array.from(brandContainer.querySelectorAll<HTMLElement>('.wiperBrandSelector_item'))
        brandItems.forEach((item) => {
            item.addEventListener('click', async () => {
                const brandTitle = item.dataset.brandtitle
                if (!brandTitle) return
                this.updateBrandSelected(brandTitle)
                await this.evokeModelBrandQueryUpdate()
            })
        })
    }

    hydratePaginationNumber = (pagNum: HTMLElement): void => {
        pagNum.addEventListener('click', () => {
            const pageNum = Number(pagNum.dataset.pagenum)
            if (!pageNum) return
            this.updatePageSelected(pageNum)
            this.evokePageUpdate()
        })
    }

    hydratePaginationArrowR = (arrowR: HTMLElement, totalPages: number): void => {
        arrowR.addEventListener('click', () => {
            this.updatePageSelected(Math.min(this.currentState.query.page + 1, totalPages))
            this.evokePageUpdate()
        })
    }

    hydratePaginationArrowL = (arrowL: HTMLElement): void => {
        arrowL.addEventListener('click', () => {
            this.updatePageSelected(Math.max(this.currentState.query.page - 1, 1))
            this.evokePageUpdate()
        })
    }

    // ----------------------------- checks ---------------------------------
    /** Returns a function that is true at most once every `refactory` ms. */
    createRefactoryTracker = (refactory: number): (() => boolean) => {
        let lastUpdateTime = 0
        return () => {
            const timeNow = Date.now()
            if ((timeNow - lastUpdateTime) <= refactory) return false
            lastUpdateTime = timeNow
            return true
        }
    }

    // ---------------------------- handlers --------------------------------
    changeQueryHandler = async (newQuery: string): Promise<void> => {
        if (newQuery === this.currentState.model.modelQuery) return
        if (!this.initState.model.timer()) return
        this.updateModelQuery(newQuery)
        this.evokeModelBrandQueryUpdate()
    }

    modelDivHandler = async (doc: WiperSearchDocument): Promise<void> => {
        const overlay = await this.getResultExternalOverlay(doc)
        if (!overlay) return
        MoobiUtilities.renderOverlayExternalCover({ externalSection: overlay })
    }

    // -------------------------- update states -----------------------------
    updateModelQuery = (newQuery: string): string => {
        this.currentState.model.modelQuery = newQuery
        return newQuery
    }

    updateBrandSelected = (newBrand: string): void => {
        if (this.currentState.brand.brand === newBrand) return
        this.currentState.brand.brand = newBrand
    }

    updatePageSelected = (newPage: number): void => {
        if (this.currentState.query.page === newPage) return
        this.currentState.query.page = newPage
    }

    // ----------------------------- get elm --------------------------------
    getModelDocuments = (res: WiperSearchSearchResponse): WiperSearchDocument[] => {
        return res.hits.map((hit) => hit.document)
    }

    getModelDiv = (doc: WiperSearchDocument, handler: () => void): HTMLElement => {
        const docDiv = document.createElement('div')
        docDiv.classList.add('wiperSearch_result_item')
        const title = document.createElement('h4')
        title.classList.add('h4main')
        title.innerText = doc.model
        const brand = document.createElement('h4')
        brand.classList.add('brand', 'h5main')
        brand.innerText = doc.brand
        const year = document.createElement('p')
        year.classList.add('sizes', 'paragraph03')
        year.innerText = `年份: ${doc.year}`
        this.bulkInsertElm(docDiv, [title, brand, year])
        docDiv.addEventListener('click', handler)
        return docDiv
    }

    getWiperMainWrapper = (): HTMLElement => {
        const resultWrapper = document.createElement('div')
        resultWrapper.classList.add('wiperSearch_resultOverlay')
        return resultWrapper
    }

    getWiperImageWrapper = (src: string): HTMLElement => {
        const imageWrapper = document.createElement('div')
        imageWrapper.classList.add('wiperSearch_resultOverlay_imageWrapper', 'imageSkeleton')
        const image = document.createElement('img')
        image.src = src
        imageWrapper.insertAdjacentElement('beforeend', image)
        return imageWrapper
    }

    getWiperContentWrapper = (doc: WiperSearchDocument, product: { title: string, handle: string }, wiperInfo: WiperInfo | undefined): HTMLElement => {
        const contentWrapper = document.createElement('div')
        contentWrapper.classList.add('wiperSearch_resultOverlay_contentWrapper')
        const title = document.createElement('h2')
        title.innerText = product.title
        title.classList.add('wiperSearch_resultOverlay_title')
        const modelTitle = document.createElement('h2')
        modelTitle.innerText = `${doc.brand}: ${doc.code}`
        modelTitle.classList.add('wiperSearch_resultOverlay_modelTitle')
        const message = document.createElement('h4')
        message.innerText = '最合適閣下座駕的水撥尺寸為: '
        const driverSize = document.createElement('p')
        driverSize.innerText = `駕駛座: ${doc.inch_driver}吋`
        const sideSize = document.createElement('p')
        sideSize.innerText = doc.inch_side ? `副駛座: ${doc.inch_side}吋` : "副駛座:"
        const linkedButton = document.createElement('a')
        linkedButton.classList.add('wiperSearch_resultOverlay_linkedButton')
        linkedButton.href = '/cart'
        linkedButton.innerText = '前往購物車'

        if (!wiperInfo) {
            this.bulkInsertElm(contentWrapper, [title, modelTitle, message, driverSize, sideSize, linkedButton])
            return contentWrapper
        }

        const resultGrid = document.createElement('div')
        resultGrid.classList.add('wiperSearch_resultOverlay_Grid')
        const driverCartButton = this.getAddWiperButton(wiperInfo, { size: Number(doc.inch_driver), adaptor: doc.adaptor })
        const sideCartButton = this.getAddWiperButton(wiperInfo, { size: Number(doc.inch_side), adaptor: doc.adaptor })
        this.bulkInsertElm(resultGrid, [driverSize, driverCartButton, sideSize, sideCartButton])

        const elmLists: HTMLElement[] = [title, modelTitle, message]
        if (doc.adaptor) {
            const adaptor = document.createElement('h3')
            adaptor.innerText = `合適的接頭︰ ${doc.adaptor}`
            adaptor.classList.add('wiperSearch_resultOverlay_adaptorTitle')
            elmLists.push(adaptor)
        }
        this.bulkInsertElm(contentWrapper, [...elmLists, resultGrid, linkedButton])
        return contentWrapper
    }

    /** Overlay for one product (replaces the old getUltimateElm / getExtremeElm copies). */
    getProductElm = (doc: WiperSearchDocument, product: WiperProductConfig, productInfo: WiperInfo | undefined): HTMLElement => {
        const productTitle = productInfo ? productInfo.title : product.fallbackTitle
        const productImage = productInfo ? productInfo.image : product.fallbackImage
        const productHandle = productInfo ? productInfo.handle : product.handle
        const resultWrapper = this.getWiperMainWrapper()
        const imageWrapper = this.getWiperImageWrapper(productImage)
        const contentWrapper = this.getWiperContentWrapper(doc, { title: productTitle, handle: productHandle }, productInfo)
        this.bulkInsertElm(resultWrapper, [imageWrapper, contentWrapper])
        return resultWrapper
    }

    /** Fetches live product info, falling back to the configured title/image (replaces getUltimateResult / getExtremeResult / getGzoxResult / getHepaResult). */
    getProductResult = async (doc: WiperSearchDocument, product: WiperProductConfig): Promise<HTMLElement> => {
        const wiperInfo = await this.getWiperInfo(product.handle)
        return this.getProductElm(doc, product, wiperInfo)
    }

    getResultExternalOverlay = async (doc: WiperSearchDocument): Promise<HTMLElement | undefined> => {
        const product = this.config.products[doc.product || '']
        if (!product) {
            console.warn(`[WiperSearchController] no product configured for "${doc.product}" in ${this.config.collection}`)
            return undefined
        }
        return this.getProductResult(doc, product)
    }

    getSearchedBrands = (res: WiperSearchSearchResponse): WiperSearchCountItem[] => {
        return res.facet_counts[0]?.counts ?? []
    }

    getCurrentBrandDiv = (): HTMLElement => {
        const brandQueryDiv = document.createElement('div')
        brandQueryDiv.classList.add('searchBrandQueriesItem')
        brandQueryDiv.innerText = this.currentState.brand.brand ?? ""
        brandQueryDiv.addEventListener('click', async () => {
            this.updateBrandSelected('')
            await this.evokeModelBrandQueryUpdate()
        })
        return brandQueryDiv
    }

    getPagination = (res: WiperSearchSearchResponse): void => {
        const target = document.getElementById(this.initState.sectionsId.pagination ?? WiperSearchController.DEFAULT_PAGINATION_ID)
        if (!target) return
        target.innerHTML = ''
        const arrowL = document.createElement('p')
        arrowL.innerText = "<"
        const arrowR = document.createElement('p')
        arrowR.innerText = ">"
        const totalPages = Math.ceil(res.found / this.initState.query.per_page)
        target.appendChild(arrowL)
        this.hydratePaginationArrowL(arrowL)
        this.hydratePaginationArrowR(arrowR, totalPages)
        for (let i = 1; i <= totalPages; i++) {
            const pageElement = document.createElement('p')
            pageElement.innerText = i.toString()
            pageElement.dataset.pagenum = i.toString()
            this.hydratePaginationNumber(pageElement)
            target.appendChild(pageElement)
        }
        target.appendChild(arrowR)
        this.hideManyPagination(target)
    }

    /**
     * Matches a variant whose title contains the size as a whole number
     * ("14吋 14inches" matches 14, but no longer 1 or 4).
     */
    findVariantBySize = (wiperInfo: WiperInfo, size: number) => {
        if (!size) return undefined
        return wiperInfo.variants.find((variant) => (variant.title.match(/\d+(\.\d+)?/g) ?? []).map(Number).includes(size))
    }

    getAddWiperButton = (wiperInfo: WiperInfo, options: { size: number, adaptor: string | undefined }): HTMLElement => {
        const variant = this.findVariantBySize(wiperInfo, options.size)
        if (!variant?.id) return this.getNoAddWiperInfo("不適用")

        // [LEGACY ELEMENT] <ajax-addtocartbutton> is defined in script--moobiElements.ts (old theme, not loaded).
        const button = document.createElement('ajax-addtocartbutton')
        button.dataset.variantid = String(variant.id)
        button.dataset.property = options.adaptor ? JSON.stringify([{ key: "Wiper Adaptor", value: options.adaptor }]) : ''
        button.classList.add('product-form__submit', 'button01')
        button.innerHTML = `<span>加入購物車</span>
        <div class="loading-overlay__spinner hidden">
          <svg aria-hidden="true" focusable="false" role="presentation" class="spinner" viewBox="0 0 66 66" xmlns="http://www.w3.org/2000/svg">
            <circle class="path" fill="none" stroke-width="6" cx="33" cy="33" r="30"></circle>
          </svg>
        </div>`
        return button
    }

    getNoAddWiperInfo = (message: string): HTMLElement => {
        const contentWrapper = document.createElement('div')
        const messageP = document.createElement('p')
        messageP.innerText = message
        contentWrapper.append(messageP)
        return contentWrapper
    }

    // --------------------------- DOM changes ------------------------------
    bulkInsertElm = (target: HTMLElement, subject: HTMLElement[]): HTMLElement => {
        return MoobiUtilities.bulkInsertElm(target, subject)
    }

    clearModelsResult = (): void => {
        const resultDiv = document.getElementById(this.initState.sectionsId.resultsArea)
        if (!resultDiv) return
        resultDiv.innerHTML = ''
    }

    printModelsResult = (res: WiperSearchSearchResponse): void => {
        const resultDiv = document.getElementById(this.initState.sectionsId.resultsArea)
        if (!resultDiv) return
        this.getModelDocuments(res).forEach((doc) => {
            resultDiv.insertAdjacentElement('beforeend', this.getModelDiv(doc, () => { this.modelDivHandler(doc) }))
        })
        if (res.found === 0) this.printNoSearchResult(resultDiv)
    }

    showBrandItem = (item: HTMLElement, count: number): void => {
        const countSpan = item.querySelector<HTMLElement>('.brand_count')
        if (countSpan) countSpan.innerText = String(count)
        item.style.display = 'block'
    }

    hideBrandItem = (item: HTMLElement): void => {
        item.style.display = 'none'
    }

    printCurrentQueries = (): void => {
        const viewPort = document.getElementById(this.initState.sectionsId.queriesVP)
        if (!viewPort) return
        viewPort.innerHTML = ""
        this.bulkInsertElm(viewPort, [this.getCurrentBrandDiv()])
    }

    printBrandsResult = (res: WiperSearchSearchResponse): void => {
        const brandContainer = document.getElementById(this.initState.sectionsId.brandSelect)
        if (!brandContainer) return
        const brandItems = Array.from(brandContainer.querySelectorAll<HTMLElement>('.wiperBrandSelector_item'))
        const searchedBrands = this.getSearchedBrands(res)
        brandItems.forEach((item) => {
            const itemTitle = item.dataset.brandtitle
            if (!itemTitle) return
            const match = searchedBrands.find((brand) => brand.value === itemTitle)
            if (match) this.showBrandItem(item, match.count)
            else this.hideBrandItem(item)
        })
    }

    printNoSearchResult = (resultDiv: HTMLElement): void => {
        resultDiv.innerHTML = ''
        const noResultsDiv = document.createElement('div')
        const noResultText = document.createElement('p')
        noResultsDiv.classList.add('wiperSearchReseult_noResult')
        noResultText.innerText = "找不到此車款。請再輸入或聯絡客服協助。"
        this.bulkInsertElm(noResultsDiv, [noResultText])
        this.bulkInsertElm(resultDiv, [noResultsDiv])
    }

    /** Shows first/last pages and ±2 around the current page; collapses the rest into "...". */
    hideManyPagination = (target: HTMLElement): void => {
        const currentPage = this.currentState.query.page
        const items = Array.from(target.children) as HTMLElement[]
        items.forEach((elm, ind, arr) => {
            const pageNum = Number(elm.innerText)
            const nearCurrent = pageNum >= currentPage - 2 && pageNum <= currentPage + 2
            const atEdge = ind <= 2 || ind >= arr.length - 2
            if (pageNum === currentPage) elm.classList.add('currentPage')
            elm.style.display = nearCurrent || atEdge ? 'block' : 'none'
            if (elm.style.display === 'none') elm.innerText = "..."
        })
        // show one "..." per hidden run (the last one before a visible item)
        items.forEach((elm, ind) => {
            const nextElm = items[ind + 1]
            if (elm.innerText === '...' && nextElm && nextElm.innerText !== '...') elm.style.display = 'block'
        })
    }

    printResultCount = (res: WiperSearchSearchResponse): void => {
        const resultCountTarget = document.getElementById(this.initState.sectionsId.resultCount)
        if (!resultCountTarget) return
        resultCountTarget.innerText = `(${res.found})`
    }

    // -------------------------- call Typesense ----------------------------
    getSearchParams = (options: { model: string, brand: string, pageNo: number }): WiperSearchOption => {
        const filterString = options.brand ? `brand:${options.brand}&&remark:!=Disable` : 'remark:!=Disable'
        return {
            q: options.model,
            query_by: 'code',
            sort_by: '_text_match:desc',
            facet_by: 'brand',
            max_facet_values: 50,
            filter_by: filterString,
            per_page: this.initState.query.per_page,
            page: options.pageNo
        }
    }

    searchWiperCollection = async (wiperSearchOption: WiperSearchOption): Promise<WiperSearchSearchResponse> => {
        return moobiTypeSenseClient.collections(this.config.collection).documents().search<WiperSearchDocument, WiperSearchOption>(wiperSearchOption) as unknown as Promise<WiperSearchSearchResponse>
    }

    searchWiperDataBase = async (options: { model: string, brand: string, pageNo: number }): Promise<WiperSearchSearchResponse | false> => {
        try {
            return await this.searchWiperCollection(this.getSearchParams(options))
        } catch (error) {
            console.warn(`[WiperSearchController] search failed on "${this.config.collection}"`, error)
            return false
        }
    }

    getWiperInfo = async (wiperHandle: string): Promise<WiperInfo | undefined> => {
        const res = await moobiQueries.getProductDataByHandle<ShopifyProductJsonResponse>(wiperHandle)
        const product = res?.product
        if (!product) {
            console.warn(`[WiperSearchController] no product data for "${wiperHandle}"`)
            return undefined
        }
        return {
            handle: wiperHandle,
            title: product.title,
            variants: product.variants.map(({ id, title, price, sku }) => ({ id, title, price, sku })),
            image: product.image?.src ?? product.images[0]?.src ?? '',
            href: '/products/' + wiperHandle
        }
    }

    // --------------------------- evoke states -----------------------------
    private currentSearchOptions = (pageNo: number) => ({
        model: this.currentState.model.modelQuery ?? '',
        brand: this.currentState.brand.brand ?? '',
        pageNo
    })

    /** New model / brand query: resets to page 1 and refreshes everything. */
    evokeModelBrandQueryUpdate = async (): Promise<void> => {
        this.currentState.query.page = 1
        const res = await this.searchWiperDataBase(this.currentSearchOptions(1))
        if (!res) return
        this.clearModelsResult()
        this.printCurrentQueries()
        this.printResultCount(res)
        this.printModelsResult(res)
        this.printBrandsResult(res)
        this.getPagination(res)
    }

    /** Page change: refreshes results + pagination only. */
    evokePageUpdate = async (): Promise<void> => {
        const res = await this.searchWiperDataBase(this.currentSearchOptions(this.currentState.query.page))
        if (!res) return
        this.clearModelsResult()
        this.printModelsResult(res)
        this.getPagination(res)
    }
}
