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

/** One related collection, as rendered. */
type RelatedCollectionLink = {
    handle: string;
    title: string;
    url: string;
    image: { src: string; alt: string } | null;
}

class MoobiRelatedCollections extends HTMLElement {
    static readonly elementName = 'moobi-related-collections'
    static readonly DEFAULT_LIMIT = 8
    /** Thumbnail width requested from the Shopify CDN (≈3× the 32px display size). */
    static readonly THUMBNAIL_WIDTH = 96
    /** sessionStorage: collection handle → fallback image src ('' = the collection has none). */
    static readonly FALLBACK_CACHE_KEY = 'moobi-related-collections.fallback-images'

    private observer: IntersectionObserver | null = null
    private started = false

    static readonly register = (): void => {
        if (!customElements.get(MoobiRelatedCollections.elementName)) {
            customElements.define(MoobiRelatedCollections.elementName, MoobiRelatedCollections)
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
        }, { rootMargin: '300px 0px' })
        // Observe the wrapper: this element is display:none while hidden and would never intersect
        this.observer.observe(this.parentElement ?? this)
    }

    disconnectedCallback(): void {
        this.observer?.disconnect()
        this.observer = null
    }

    static readonly storefrontRoot = (): string => {
        const root = (window as any).Shopify?.routes?.root
        return typeof root === 'string' && root ? root : '/'
    }

    /** Shopify CDN image URL at a given width (keeps existing query parameters, e.g. ?v=). */
    static readonly imageUrl = (src: string, width: number): string => {
        const separator = src.includes('?') ? '&' : '?'
        return `${src}${separator}width=${width}`
    }

    /** moobinavi hits → links, closest first, without duplicates or hits missing a handle. */
    static readonly toLinks = (response: VecSmtCollectionData | undefined, limit: number): RelatedCollectionLink[] => {
        const hits = Array.isArray(response?.data) ? [...response!.data] : []
        const seen = new Set<string>()
        return hits
            .sort((a, b) => (a.vector_distance ?? 0) - (b.vector_distance ?? 0))
            .map((hit) => hit.document)
            .filter((doc) => {
                if (!doc?.handle || seen.has(doc.handle)) return false
                seen.add(doc.handle)
                return true
            })
            .slice(0, limit)
            .map((doc) => ({
                handle: doc.handle,
                title: doc.title || doc.handle,
                url: `${MoobiRelatedCollections.storefrontRoot()}collections/${encodeURIComponent(doc.handle)}`,
                image: doc.image?.src ? { src: doc.image.src, alt: doc.image.alt || '' } : null
            }))
    }

    /** Puts the thumbnail first in the pill and drops the text-only modifier. */
    private static addImage = (link: HTMLAnchorElement, src: string): void => {
        const image = document.createElement('img')
        image.className = 'moobi-related-collections__image'
        image.src = MoobiRelatedCollections.imageUrl(src, MoobiRelatedCollections.THUMBNAIL_WIDTH)
        image.alt = ''
        image.width = 32
        image.height = 32
        image.loading = 'lazy'
        image.decoding = 'async'
        link.prepend(image)
        link.classList.remove('moobi-related-collections__link--text')
    }

    private static createItem = (collection: RelatedCollectionLink): HTMLLIElement => {
        const item = document.createElement('li')
        const link = document.createElement('a')
        link.className = 'moobi-related-collections__link'
        link.href = collection.url

        const title = document.createElement('span')
        title.textContent = collection.title
        link.appendChild(title)

        if (collection.image) {
            MoobiRelatedCollections.addImage(link, collection.image.src)
        } else {
            link.classList.add('moobi-related-collections__link--text')
        }
        item.appendChild(link)
        return item
    }

    private static readFallbackCache = (): Record<string, string> => {
        try {
            const cache = JSON.parse(sessionStorage.getItem(MoobiRelatedCollections.FALLBACK_CACHE_KEY) || '{}')
            return cache && typeof cache === 'object' ? cache : {}
        } catch {
            return {}
        }
    }

    private static writeFallbackCache = (handle: string, src: string): void => {
        try {
            const cache = MoobiRelatedCollections.readFallbackCache()
            cache[handle] = src
            sessionStorage.setItem(MoobiRelatedCollections.FALLBACK_CACHE_KEY, JSON.stringify(cache))
        } catch { /* storage full / disabled */ }
    }

    /**
     * Image of the collection's first product — the same fallback Shopify uses for
     * collection.featured_image. '' when the collection has no product image.
     */
    // A static method, not an async arrow field: tsc (es2016) emits a global `var _a` class alias
    // for async static arrow fields, which collides across these non-module scripts.
    static async fallbackImage(handle: string): Promise<string> {
        const cached = MoobiRelatedCollections.readFallbackCache()[handle]
        if (typeof cached === 'string') return cached

        const url = `${MoobiRelatedCollections.storefrontRoot()}collections/${encodeURIComponent(handle)}/products.json?limit=1`
        const response = await fetch(url)
        if (!response.ok) return '' // not cached: may be a temporary error
        const json = await response.json()
        const product = Array.isArray(json?.products) ? json.products[0] : null
        const src = typeof product?.images?.[0]?.src === 'string' ? product.images[0].src : ''
        MoobiRelatedCollections.writeFallbackCache(handle, src)
        return src
    }

    /** Text pills (collections without an image) get their first product's image, in parallel. */
    private readonly fillMissingImages = async (links: RelatedCollectionLink[], items: HTMLLIElement[]): Promise<void> => {
        await Promise.all(links.map(async (collection, index) => {
            if (collection.image) return
            const link = items[index]?.querySelector<HTMLAnchorElement>('a')
            if (!link) return
            try {
                const src = await MoobiRelatedCollections.fallbackImage(collection.handle)
                if (src && link.isConnected) MoobiRelatedCollections.addImage(link, src)
            } catch (error) {
                console.warn(`[moobi-related-collections] fallback image for "${collection.handle}" failed`, error)
            }
        }))
    }

    private readonly load = async (): Promise<void> => {
        if (this.started) return
        this.started = true

        const productHandle = this.dataset.productHandle || ''
        const limit = Number(this.dataset.limit) || MoobiRelatedCollections.DEFAULT_LIMIT
        const list = this.querySelector<HTMLElement>('[data-related-list]')
        if (!productHandle || !list) return

        if (typeof moobiQueries === 'undefined') {
            console.warn('[moobi-related-collections] moobiQueries not available (script--moobiQueries.js)')
            return
        }

        const links = MoobiRelatedCollections.toLinks(await moobiQueries.smtCollectionVectorSearch(productHandle), limit)
        if (!links.length) {
            if ((window as any).Shopify?.designMode) console.info(`[moobi-related-collections] no results for "${productHandle}" (placeholders kept in the theme editor)`)
            return
        }

        this.querySelectorAll('[data-related-placeholder]').forEach((el) => el.remove())
        const items = links.map(MoobiRelatedCollections.createItem)
        list.replaceChildren(...items)
        this.hidden = false
        void this.fillMissingImages(links, items)
    }
}

MoobiRelatedCollections.register()
