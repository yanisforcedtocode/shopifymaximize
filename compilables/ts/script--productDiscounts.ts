/* =============================================================================
 * script--productDiscounts.ts  →  assets/script--productDiscounts.js
 * [CUSTOM] <moobi-product-discounts> — sections/product-discounts.liquid (product pages) and
 * sections/collection-discounts.liquid (collection pages, data-context="collection").
 *
 * Finds the best discounts for the current product in Typesense "shopify_discounts_vec"
 * (moobiTypeSenseClient.discounts(), compilables/ts/script--TSClient_core.ts) and renders them
 * as cards in a side-scrolling track (design B3: Offer spotlight with A colours).
 *
 * 1) Input from the page (data attributes): product id, title, price, handle and its top 2
 *    collection ids.
 * 2) Searches, in parallel:
 *      product id    → byGetsProductId (+ whole-order discounts) and byBuysProductId
 *      collection ids → byGetsCollectionId and byBuysCollectionId
 *      product title → vectorSearch (moobinavi embeds the text; skipped if unavailable)
 * 3) Merge (one entry per discount, keeping its closest match), drop discounts that are not live,
 *    then rank: discounts that apply to this product first, by estimated saving on the product
 *    price (ties: closer match first); vector-only matches only fill the remaining slots.
 *    At most data-limit (default 3).
 * 4) Render from <template data-discount-template>; the element stays hidden when nothing is found.
 *
 * Collection pages (data-context="collection"): input is the collection id and title.
 *      collection id    → byGetsCollectionId (+ whole-order discounts) and byBuysCollectionId
 *      collection title → vectorSearch
 *    Ranked the same way; the saving is estimated on data-reference-price (the average price of the
 *    collection's first products, from Liquid).
 *
 * script--TSClient_core.js is loaded on demand (data-tsclient-src) only when it isn't on the page
 * yet: loading it twice would redeclare its classes.
 * ========================================================================== */

/** Card labels, from the section settings (<script type="application/json" data-discount-labels>). */
type ProductDiscountLabels = {
    kindAutomatic: string;
    kindCode: string;
    kindBxgy: string;
    kindShipping: string;
    /** "{value}% OFF" */
    percentOff: string;
    /** "{amount} OFF" */
    amountOff: string;
    /** "Buy {buy} Get {get}" */
    buyGet: string;
    free: string;
    freeShipping: string;
    /** "Min. spend {amount}" */
    minSpend: string;
    /** "Min. {count} items" */
    minQuantity: string;
    wholeOrder: string;
    thisProduct: string;
    thisCollection: string;
    /** "Ends {date}" */
    ends: string;
    copy: string;
    copied: string;
    noCode: string;
    shop: string;
    useCode: string;
    /** "{current} / {total}" */
    counter: string;
    /** "Offer {index} of {total}" */
    dotLabel: string;
}

/** What the section is shown for. */
type DiscountPageContext = {
    kind: 'product' | 'collection';
    /** Product id ('' on collection pages). */
    productId: string;
    productHandle: string;
    /** Current collection on collection pages. */
    collectionId: string;
    collectionHandle: string;
    /** Product or collection title, for the vector search. */
    title: string;
    /** Product collections (product pages) or [current collection]. */
    collectionIds: string[];
}

/** How a discount was found — lower is a closer match to the product. */
type DiscountMatch = {
    doc: ShopifyDiscountDoc;
    tier: number;
    distance: number;
}

class MoobiProductDiscounts extends HTMLElement {
    static readonly elementName = 'moobi-product-discounts'
    static readonly DEFAULT_LIMIT = 3
    /** Nearest neighbours asked from the vector search (filtered and ranked afterwards). */
    static readonly VECTOR_K = 6
    /** Match tiers, closest first. RELATED (vector only) may not apply to this product. */
    static readonly TIER = {
        GETS_PRODUCT: 1,
        GETS_COLLECTION: 2,
        BUYS_PRODUCT: 3,
        BUYS_COLLECTION: 4,
        STORE_WIDE: 5,
        RELATED: 6
    }
    static readonly COPIED_RESET_MS = 2000

    static readonly DEFAULT_LABELS: ProductDiscountLabels = {
        kindAutomatic: 'Automatic',
        kindCode: 'Code',
        kindBxgy: 'Buy X Get Y',
        kindShipping: 'Shipping',
        percentOff: '{value}% OFF',
        amountOff: '{amount} OFF',
        buyGet: 'Buy {buy} Get {get}',
        free: 'FREE',
        freeShipping: 'Free shipping',
        minSpend: 'Min. spend {amount}',
        minQuantity: 'Min. {count} items',
        wholeOrder: 'Whole order',
        thisProduct: 'On this product',
        thisCollection: 'In this collection',
        ends: 'Ends {date}',
        copy: 'Copy',
        copied: 'Copied',
        noCode: 'No code needed',
        shop: 'Shop items',
        useCode: 'Use code',
        counter: '{current} / {total}',
        dotLabel: 'Offer {index} of {total}'
    }

    private observer: IntersectionObserver | null = null
    private started = false
    private tsClientPromise: Promise<boolean> | null = null
    private labels: ProductDiscountLabels = MoobiProductDiscounts.DEFAULT_LABELS
    private track: HTMLElement | null = null
    private frame = 0

    static readonly register = (): void => {
        if (!customElements.get(MoobiProductDiscounts.elementName)) {
            customElements.define(MoobiProductDiscounts.elementName, MoobiProductDiscounts)
        }
    }

    connectedCallback(): void {
        if (this.started) return
        if (!('IntersectionObserver' in window)) {
            void this.load()
            return
        }
        this.observer = new IntersectionObserver((entries) => {
            if (entries.some((entry) => entry.isIntersecting)) {
                this.observer?.disconnect()
                void this.load()
            }
        }, { rootMargin: '400px 0px' })
        // Observe the wrapper: this element is display:none while hidden and would never intersect
        this.observer.observe(this.parentElement ?? this)
    }

    disconnectedCallback(): void {
        this.observer?.disconnect()
        this.observer = null
        if (this.frame) cancelAnimationFrame(this.frame)
    }

    // ------------------------------ helpers -------------------------------

    static readonly storefrontRoot = (): string => {
        const root = (window as any).Shopify?.routes?.root
        return typeof root === 'string' && root ? root : '/'
    }

    static readonly fill = (template: string, values: Record<string, string | number>): string => {
        return Object.entries(values).reduce((text, [key, value]) => text.split(`{${key}}`).join(String(value)), template)
    }

    static readonly locale = (): string => document.documentElement.lang || navigator.language || 'en'

    static readonly currency = (doc?: ShopifyDiscountDoc): string => {
        return doc?.currency || (window as any).Shopify?.currency?.active || 'HKD'
    }

    /** "HK$50" / "HK$49.90" */
    static readonly money = (amount: number, currency: string): string => {
        const whole = Math.round(amount * 100) % 100 === 0
        try {
            return new Intl.NumberFormat(MoobiProductDiscounts.locale(), {
                style: 'currency',
                currency,
                minimumFractionDigits: whole ? 0 : 2,
                maximumFractionDigits: whole ? 0 : 2
            }).format(amount)
        } catch {
            return `${currency} ${whole ? amount.toFixed(0) : amount.toFixed(2)}`
        }
    }

    static readonly formatDate = (seconds: number): string => {
        try {
            return new Date(seconds * 1000).toLocaleDateString(MoobiProductDiscounts.locale(), { year: 'numeric', month: 'short', day: 'numeric' })
        } catch {
            return new Date(seconds * 1000).toISOString().slice(0, 10)
        }
    }

    /** Running now: ACTIVE, started and not ended. */
    static readonly isLive = (doc: ShopifyDiscountDoc, nowSeconds: number): boolean => {
        if (doc.status !== TypesenseDiscountSearch.ACTIVE_STATUS) return false
        if (doc.startsAt && doc.startsAt > nowSeconds) return false
        return !doc.endsAt || doc.endsAt > nowSeconds
    }

    static readonly isShipping = (doc: ShopifyDiscountDoc): boolean => {
        return doc.type === 'free_shipping' || (doc.discountClasses?.length === 1 && doc.discountClasses[0] === 'SHIPPING')
    }

    /** The code to show for a code discount ('' for automatic ones). Falls back to the title until the index has a codes field. */
    static readonly codeOf = (doc: ShopifyDiscountDoc): string => {
        if (doc.method !== 'code') return ''
        return (doc.codes && doc.codes[0]) || doc.code || doc.title || ''
    }

    /** Rough saving on one unit of this product, in currency units — only used to rank. */
    static readonly estimatedSaving = (doc: ShopifyDiscountDoc, price: number): number => {
        const percentage = doc.valuePercentage ?? 0
        if (doc.type === 'bxgy') {
            const buy = doc.buysQuantity || 1
            const get = doc.getsQuantity || 1
            return price * (percentage / 100) * (get / (buy + get))
        }
        if (MoobiProductDiscounts.isShipping(doc)) return doc.maxShippingPrice ?? 0
        if (doc.valueType === 'percentage') return price * percentage / 100
        if (doc.valueType === 'fixed_amount') return doc.valueAmount ?? 0
        return 0
    }

    // ------------------------------ data ----------------------------------

    /** Loads script--TSClient_core.js once when its global isn't on the page yet. */
    private ensureTypesenseClient = (): Promise<boolean> => {
        if (typeof moobiTypeSenseClient !== 'undefined' && typeof moobiTypeSenseClient.discounts === 'function') return Promise.resolve(true)
        const src = this.dataset.tsclientSrc
        if (!src) return Promise.resolve(false)
        if (!this.tsClientPromise) {
            this.tsClientPromise = new Promise<boolean>((resolve) => {
                const script = document.createElement('script')
                script.src = src
                script.onload = () => resolve(typeof moobiTypeSenseClient !== 'undefined')
                script.onerror = () => resolve(false)
                document.head.appendChild(script)
            })
        }
        return this.tsClientPromise
    }

    private readLabels = (): ProductDiscountLabels => {
        const node = this.querySelector('script[data-discount-labels]')
        try {
            const parsed = node?.textContent ? JSON.parse(node.textContent) : {}
            const labels = { ...MoobiProductDiscounts.DEFAULT_LABELS }
            Object.entries(parsed || {}).forEach(([key, value]) => {
                if (typeof value === 'string' && value.trim() && key in labels) (labels as any)[key] = value
            })
            return labels
        } catch {
            return MoobiProductDiscounts.DEFAULT_LABELS
        }
    }

    /** Runs every search and merges the hits: one match per discount, with its closest tier. */
    private search = async (page: DiscountPageContext, includeExpired: boolean, useVector: boolean): Promise<DiscountMatch[]> => {
        const discounts = moobiTypeSenseClient.discounts()
        const options: DiscountSearchOptions = { activeOnly: !includeExpired }
        const TIER = MoobiProductDiscounts.TIER
        const { productId, collectionIds, title } = page
        const isCollection = page.kind === 'collection'
        const none = Promise.resolve([] as ShopifyDiscountHit[])

        const [getsProduct, buysProduct, getsCollection, buysCollection, related] = await Promise.all([
            productId ? discounts.byGetsProductId(productId, { ...options, includeAllItems: true }) : none,
            productId ? discounts.byBuysProductId(productId, options) : none,
            // On collection pages the whole-order discounts come with the collection search
            collectionIds.length ? discounts.byGetsCollectionId(collectionIds, { ...options, includeAllItems: isCollection }) : none,
            collectionIds.length ? discounts.byBuysCollectionId(collectionIds, options) : none,
            useVector && title ? discounts.vectorSearch(title, { ...options, k: MoobiProductDiscounts.VECTOR_K }) : none
        ])

        const matches = new Map<string, DiscountMatch>()
        const add = (hits: ShopifyDiscountHit[] | null, tierOf: (doc: ShopifyDiscountDoc) => number): void => {
            (hits || []).forEach((hit) => {
                const doc = hit.document
                if (!doc?.id) return
                const match: DiscountMatch = { doc, tier: tierOf(doc), distance: hit.vector_distance ?? 0 }
                const existing = matches.get(doc.id)
                if (!existing || match.tier < existing.tier) matches.set(doc.id, match)
            })
        }
        const getsThisProduct = (doc: ShopifyDiscountDoc): boolean => !!productId && (doc.getsProductIds || []).includes(productId)
        const getsTheseCollections = (doc: ShopifyDiscountDoc): boolean => (doc.getsCollectionIds || []).some((id) => collectionIds.includes(String(id)))
        add(getsProduct, (doc) => getsThisProduct(doc) ? TIER.GETS_PRODUCT : TIER.STORE_WIDE)
        add(getsCollection, (doc) => getsTheseCollections(doc) ? TIER.GETS_COLLECTION : TIER.STORE_WIDE)
        add(buysProduct, () => TIER.BUYS_PRODUCT)
        add(buysCollection, () => TIER.BUYS_COLLECTION)
        add(related, (doc) => {
            if (getsThisProduct(doc)) return TIER.GETS_PRODUCT
            if (isCollection && getsTheseCollections(doc)) return TIER.GETS_COLLECTION
            if (doc.getsAllItems) return TIER.STORE_WIDE
            return TIER.RELATED
        })
        return [...matches.values()]
    }

    /** Applicable discounts by saving on this product (ties: closer tier), then related ones by distance. */
    static readonly rank = (matches: DiscountMatch[], price: number, limit: number, includeExpired: boolean): DiscountMatch[] => {
        const now = Math.floor(Date.now() / 1000)
        const live = includeExpired ? matches : matches.filter((m) => MoobiProductDiscounts.isLive(m.doc, now))
        const related = MoobiProductDiscounts.TIER.RELATED
        const applicable = live
            .filter((m) => m.tier < related)
            .sort((a, b) =>
                MoobiProductDiscounts.estimatedSaving(b.doc, price) - MoobiProductDiscounts.estimatedSaving(a.doc, price) ||
                a.tier - b.tier)
        const others = live.filter((m) => m.tier >= related).sort((a, b) => a.distance - b.distance)
        return [...applicable, ...others].slice(0, limit)
    }

    // ----------------------------- rendering ------------------------------

    /** Big value line + the line under it. */
    private valueLines = (doc: ShopifyDiscountDoc, page: DiscountPageContext): { value: string; sub: string } => {
        const L = this.labels
        const fill = MoobiProductDiscounts.fill
        const currency = MoobiProductDiscounts.currency(doc)
        const percentage = doc.valuePercentage ?? 0

        const scope = (): string => {
            if (doc.minRequirementType === 'subtotal' && doc.minSubtotal) return fill(L.minSpend, { amount: MoobiProductDiscounts.money(doc.minSubtotal, currency) })
            if (doc.minRequirementType === 'quantity' && (doc.minQuantity ?? 0) > 1) return fill(L.minQuantity, { count: doc.minQuantity! })
            if (doc.getsAllItems) return L.wholeOrder
            if (page.productHandle && (doc.getsProductHandles || []).includes(page.productHandle)) return L.thisProduct
            if (page.collectionHandle && (doc.getsCollectionHandles || []).includes(page.collectionHandle)) return L.thisCollection
            return (doc.getsCollectionTitles && doc.getsCollectionTitles[0]) || ''
        }

        if (doc.type === 'bxgy') {
            const get = percentage >= 100 ? L.free : fill(L.percentOff, { value: percentage })
            const where = (doc.getsCollectionTitles && doc.getsCollectionTitles[0]) || ''
            return {
                value: fill(L.buyGet, { buy: doc.buysQuantity || 1, get: doc.getsQuantity || 1 }),
                sub: where ? `${get} · ${where}` : get
            }
        }
        if (MoobiProductDiscounts.isShipping(doc)) return { value: L.freeShipping, sub: scope() }
        if (doc.valueType === 'percentage') return { value: fill(L.percentOff, { value: percentage }), sub: scope() }
        if (doc.valueType === 'fixed_amount' && doc.valueAmount) {
            return { value: fill(L.amountOff, { amount: MoobiProductDiscounts.money(doc.valueAmount, currency) }), sub: scope() }
        }
        return { value: doc.appDiscountTitle || doc.title, sub: scope() }
    }

    private kindLabel = (doc: ShopifyDiscountDoc): string => {
        if (doc.method === 'code') return this.labels.kindCode
        if (doc.type === 'bxgy') return this.labels.kindBxgy
        if (MoobiProductDiscounts.isShipping(doc)) return this.labels.kindShipping
        return this.labels.kindAutomatic
    }

    /** Where "Shop items" goes; a code discount goes through /discount/CODE so the code is applied. */
    private shopUrl = (doc: ShopifyDiscountDoc, page: DiscountPageContext, code: string): string => {
        const root = MoobiProductDiscounts.storefrontRoot()
        // Prefer another collection than the one being viewed
        const collections = (doc.getsCollectionHandles || []).filter((handle) => handle !== page.collectionHandle)
        const collection = collections[0]
        const onThisCollection = !!page.collectionHandle && (doc.getsCollectionHandles || []).includes(page.collectionHandle)
        const products = doc.getsProductHandles || []
        let target = ''
        if (collection && !onThisCollection) target = `${root}collections/${encodeURIComponent(collection)}`
        else if (onThisCollection) target = ''
        else if (products.length && !products.includes(page.productHandle)) target = `${root}products/${encodeURIComponent(products[0])}`
        else if (doc.getsAllItems && !code) target = `${root}collections/all`
        if (!code) return target
        const redirect = target || window.location.pathname
        return `${root}discount/${encodeURIComponent(code)}?redirect=${encodeURIComponent(redirect)}`
    }

    private static slot = <T extends HTMLElement = HTMLElement>(root: ParentNode, name: string): T | null =>
        root.querySelector<T>(`[data-slot="${name}"]`)

    private static setText = (root: ParentNode, name: string, text: string): void => {
        const element = MoobiProductDiscounts.slot(root, name)
        if (!element) return
        element.textContent = text
        element.hidden = !text
    }

    private copyCode = async (button: HTMLButtonElement, code: string): Promise<void> => {
        try {
            await navigator.clipboard.writeText(code)
        } catch {
            const field = document.createElement('textarea')
            field.value = code
            field.setAttribute('readonly', '')
            field.style.position = 'fixed'
            field.style.opacity = '0'
            document.body.appendChild(field)
            field.select()
            try { document.execCommand('copy') } catch { /* nothing else to try */ }
            field.remove()
        }
        const label = MoobiProductDiscounts.slot(button, 'copy-label')
        if (!label) return
        label.textContent = this.labels.copied
        window.setTimeout(() => { label.textContent = this.labels.copy }, MoobiProductDiscounts.COPIED_RESET_MS)
    }

    private renderCard = (template: HTMLTemplateElement, doc: ShopifyDiscountDoc, page: DiscountPageContext): HTMLElement | null => {
        const card = template.content.firstElementChild?.cloneNode(true) as HTMLElement | null
        if (!card) return null
        const { value, sub } = this.valueLines(doc, page)
        const code = MoobiProductDiscounts.codeOf(doc)
        const S = MoobiProductDiscounts

        S.setText(card, 'kind', this.kindLabel(doc))
        S.setText(card, 'ends', doc.endsAt ? S.fill(this.labels.ends, { date: S.formatDate(doc.endsAt) }) : '')
        S.setText(card, 'value', value)
        S.setText(card, 'value-sub', sub)
        S.setText(card, 'title', doc.title)
        S.setText(card, 'summary', doc.summary || '')

        const codeButton = S.slot<HTMLButtonElement>(card, 'code-button')
        const auto = S.slot(card, 'auto')
        if (code && codeButton) {
            S.setText(codeButton, 'code', code)
            S.setText(codeButton, 'copy-label', this.labels.copy)
            codeButton.setAttribute('aria-label', `${this.labels.copy}: ${code}`)
            codeButton.hidden = false
            codeButton.addEventListener('click', () => { void this.copyCode(codeButton, code) })
            if (auto) auto.hidden = true
        } else {
            if (codeButton) codeButton.remove()
            if (auto) {
                auto.hidden = false
                S.setText(auto, 'auto-label', this.labels.noCode)
            }
        }

        const shop = S.slot<HTMLAnchorElement>(card, 'shop')
        const url = this.shopUrl(doc, page, code)
        if (shop) {
            if (url) {
                shop.href = url
                S.setText(shop, 'shop-label', code ? this.labels.useCode : this.labels.shop)
                shop.hidden = false
            } else {
                shop.remove()
            }
        }
        return card
    }

    // ------------------------------ slider --------------------------------

    private setupSlider = (count: number): void => {
        const track = this.track
        if (!track) return
        const prev = this.querySelector<HTMLButtonElement>('[data-discount-prev]')
        const next = this.querySelector<HTMLButtonElement>('[data-discount-next]')
        const dots = this.querySelector<HTMLElement>('[data-discount-dots]')

        const step = (): number => {
            const card = track.firstElementChild as HTMLElement | null
            const gap = parseFloat(getComputedStyle(track).columnGap || '0') || 0
            return card ? card.getBoundingClientRect().width + gap : track.clientWidth
        }
        prev?.addEventListener('click', () => track.scrollBy({ left: -step(), behavior: MoobiProductDiscounts.scrollBehavior() }))
        next?.addEventListener('click', () => track.scrollBy({ left: step(), behavior: MoobiProductDiscounts.scrollBehavior() }))

        if (dots) {
            dots.replaceChildren(...Array.from({ length: count }, (_, index) => {
                const dot = document.createElement('button')
                dot.type = 'button'
                dot.className = 'moobi-discounts__dot'
                dot.setAttribute('aria-label', MoobiProductDiscounts.fill(this.labels.dotLabel, { index: index + 1, total: count }))
                dot.addEventListener('click', () => track.scrollTo({ left: index * step(), behavior: MoobiProductDiscounts.scrollBehavior() }))
                return dot
            }))
        }

        track.addEventListener('scroll', this.queueUpdate, { passive: true })
        window.addEventListener('resize', this.queueUpdate)
        this.updateSlider()
    }

    static readonly scrollBehavior = (): ScrollBehavior =>
        window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth'

    private queueUpdate = (): void => {
        if (this.frame) return
        this.frame = requestAnimationFrame(() => {
            this.frame = 0
            this.updateSlider()
        })
    }

    /** Arrows, progress bar, counter and dots follow the track's scroll position. */
    private updateSlider = (): void => {
        const track = this.track
        if (!track) return
        const cards = Array.from(track.children) as HTMLElement[]
        const maxScroll = track.scrollWidth - track.clientWidth
        const overflowing = maxScroll > 4
        const controls = this.querySelector<HTMLElement>('[data-discount-controls]')
        if (controls) controls.hidden = !overflowing
        const dots = this.querySelector<HTMLElement>('[data-discount-dots]')
        if (dots) dots.hidden = !overflowing

        const left = track.scrollLeft
        const atStart = left <= 4
        const atEnd = left >= maxScroll - 4
        const prev = this.querySelector<HTMLButtonElement>('[data-discount-prev]')
        const next = this.querySelector<HTMLButtonElement>('[data-discount-next]')
        if (prev) prev.disabled = atStart
        if (next) next.disabled = atEnd

        // First card whose left edge is in view (the last one once scrolled to the end)
        const trackLeft = track.getBoundingClientRect().left
        let current = cards.findIndex((card) => card.getBoundingClientRect().left >= trackLeft - 4)
        if (atEnd) current = cards.length - 1
        if (current < 0) current = 0

        const visible = cards.filter((card) => {
            const rect = card.getBoundingClientRect()
            return rect.left >= trackLeft - 4 && rect.right <= trackLeft + track.clientWidth + 4
        }).length || 1
        const progress = this.querySelector<HTMLElement>('[data-discount-progress]')
        if (progress) {
            const ratio = overflowing ? Math.min(1, (visible + (maxScroll ? (left / maxScroll) * (cards.length - visible) : 0)) / cards.length) : 1
            progress.style.width = `${Math.round(ratio * 100)}%`
        }
        const counter = this.querySelector<HTMLElement>('[data-discount-counter]')
        if (counter) {
            const pad = (n: number): string => String(n).padStart(2, '0')
            counter.textContent = MoobiProductDiscounts.fill(this.labels.counter, { current: pad(current + 1), total: pad(cards.length) })
        }
        dots?.querySelectorAll<HTMLButtonElement>('.moobi-discounts__dot').forEach((dot, index) => {
            dot.setAttribute('aria-current', index === current ? 'true' : 'false')
        })
    }

    // ------------------------------- load ---------------------------------

    /** Product or collection input from the data attributes. */
    private readPage = (): DiscountPageContext => {
        const d = this.dataset
        const kind = d.context === 'collection' ? 'collection' : 'product'
        const collectionId = kind === 'collection' ? (d.collectionId || '') : ''
        const listed = (d.collectionIds || '').split(',').map((id) => id.trim()).filter(Boolean)
        return {
            kind,
            productId: kind === 'product' ? (d.productId || '') : '',
            productHandle: kind === 'product' ? (d.productHandle || '') : '',
            collectionId,
            collectionHandle: kind === 'collection' ? (d.collectionHandle || '') : '',
            title: (kind === 'collection' ? d.collectionTitle : d.productTitle) || '',
            collectionIds: kind === 'collection' ? (collectionId ? [collectionId] : []) : listed
        }
    }

    private load = async (): Promise<void> => {
        if (this.started) return
        this.started = true

        const page = this.readPage()
        const price = (Number(this.dataset.referencePrice ?? this.dataset.productPrice) || 0) / 100
        const limit = Number(this.dataset.limit) || MoobiProductDiscounts.DEFAULT_LIMIT
        const includeExpired = this.dataset.includeExpired === 'true'
        const useVector = this.dataset.useVector !== 'false'
        this.track = this.querySelector<HTMLElement>('[data-discount-track]')
        const template = this.querySelector<HTMLTemplateElement>('template[data-discount-template]')
        const target = page.kind === 'collection' ? page.collectionId : page.productId
        if (!target || !this.track || !template) return

        if (!(await this.ensureTypesenseClient())) {
            console.warn('[moobi-product-discounts] moobiTypeSenseClient not available (script--TSClient_core.js)')
            return
        }
        this.labels = this.readLabels()

        const ranked = MoobiProductDiscounts.rank(
            await this.search(page, includeExpired, useVector),
            price,
            limit,
            includeExpired
        )
        if (!ranked.length) {
            if ((window as any).Shopify?.designMode) console.info(`[moobi-product-discounts] no discounts for ${page.kind} ${target} (section hidden on the live store)`)
            return
        }

        const cards = ranked
            .map((match) => this.renderCard(template, match.doc, page))
            .filter((card): card is HTMLElement => !!card)
        this.querySelectorAll('[data-discount-placeholder]').forEach((el) => el.remove())
        this.track.replaceChildren(...cards)
        this.hidden = false
        this.setupSlider(cards.length)
    }
}

MoobiProductDiscounts.register()
