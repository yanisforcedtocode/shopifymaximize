/* =============================================================================
 * script--moobiObjects.ts
 * Shared types + MoobiUtilities (global, non-module script).
 * Load order: script--moobiObjects.js -> script--moobiQueries.js
 * (loaded from snippets/background-functions.liquid)
 * ========================================================================== */

// ---------------------------------------------------------------------------
// Active types
// ---------------------------------------------------------------------------

type sectionRenderQuery = {
    sectionID: string,
    targetIdentifier: string,
    sectionidentifier: string
}[]

interface sectionRenderResponse {
    [key: string]: string
}

interface Window {
    Shopify?: {
        currency?: { active?: string, rate?: string }
        [key: string]: unknown
    }
}

type OverlayCoverOptions = {
    notification: boolean,
    message?: string | undefined,
    callBack?: Function | undefined
}

// ---------------------------------------------------------------------------
// MoobiUtilities
// ---------------------------------------------------------------------------

class MoobiUtilities {
    constructor() { }

    /** Matches the file extension of an image URL path (ignores ?query / #hash). */
    private static readonly IMAGE_EXT_REGEX = /\.(jpe?g|png|gif|webp|avif)(?=($|[?#]))/i

    /** Inserts `suffix` before the image extension. Returns the url unchanged when no known extension is found. */
    private static insertImageSuffix = (url: string, suffix: string): string => {
        if (typeof url !== 'string' || !url) return url
        const match = MoobiUtilities.IMAGE_EXT_REGEX.exec(url)
        if (!match) return url
        return url.slice(0, match.index) + suffix + url.slice(match.index)
    }

    static listenToElem = (elm: HTMLElement, handlers: Function[], type: string, arg: any[]): void => {
        if (!elm) return
        elm.addEventListener(type, (evt) => {
            handlers.forEach((handler) => {
                try {
                    handler(evt, ...arg)
                } catch (err) {
                    console.warn('[MoobiUtilities.listenToElem] handler failed', err)
                }
            })
        })
    }

    static wait = (time: number): Promise<void> => {
        return new Promise((resolve) => setTimeout(resolve, time))
    }

    /**
     * Formats a Shopify price in cents (e.g. 18900 -> "HK$189.00").
     * Uses the storefront's active currency (window.Shopify.currency.active), falling back to USD.
     */
    static formatShopifyPrice = (price: number, currency?: string): string => {
        const activeCurrency = currency || window.Shopify?.currency?.active || 'USD'
        const amount = Number(price) / 100
        if (!Number.isFinite(amount)) return ''
        try {
            return new Intl.NumberFormat('en-US', { style: 'currency', currency: activeCurrency }).format(amount)
        } catch {
            // invalid currency code
            return new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' }).format(amount)
        }
    }

    /** Shopify CDN width-based resize: "a.jpg" -> "a_{imgRes}x.jpg". */
    static resizeImageSrc = (src: string, imgRes: number): string => {
        return MoobiUtilities.insertImageSuffix(src, `_${imgRes}x`)
    }

    /** Shopify CDN height-based resize: "a.jpg" -> "a_x{res}.jpg". */
    static resizeImages = (url: string, res: number): string => {
        return MoobiUtilities.insertImageSuffix(url, `_x${res}`)
    }

    /**
     * Fetches sections through the Section Rendering API and replaces each target's innerHTML
     * with the innerHTML of `sectionidentifier` inside the rendered section.
     */
    static renderSection = async (sectionQuery: sectionRenderQuery): Promise<void> => {
        if (!Array.isArray(sectionQuery) || sectionQuery.length === 0) return
        const ids = sectionQuery.map((query) => query.sectionID)
        const sectionData: sectionRenderResponse | undefined = await moobiQueries.renderSection(ids)
        if (!sectionData || typeof sectionData !== 'object') return

        const parser = new DOMParser()
        sectionQuery.forEach((query) => {
            const target = document.querySelector(query.targetIdentifier)
            const sectionString = sectionData[query.sectionID]
            if (!target || typeof sectionString !== 'string') return
            const template = parser.parseFromString(sectionString, 'text/html').querySelector(query.sectionidentifier)
            if (!template) return
            target.innerHTML = template.innerHTML
        })
    }

    static bulkInsertElm = (target: HTMLElement, subject: HTMLElement[]): HTMLElement => {
        subject.forEach((el) => {
            target.insertAdjacentElement('beforeend', el)
        })
        return target
    }

    /**
     * Returns the closest element (self included) with `className`.
     * When none is found, returns the top-most ancestor (same fallback as the previous implementation).
     */
    static findNearestParentByClass = (item: HTMLElement, className: string): HTMLElement => {
        const match = className ? item.closest<HTMLElement>(`.${CSS.escape(className)}`) : null
        if (match) return match
        let top = item
        while (top.parentElement) top = top.parentElement
        return top
    }

    /** Full-screen overlay, optionally with a "MOOBI 提提你" notification box and confirm callback. */
    static renderOverlayCover = (options: OverlayCoverOptions): void => {
        const overlay = document.createElement('div')
        overlay.classList.add('moobi_overLayCover')

        if (options.notification) {
            const notificationBox = document.createElement('div')
            notificationBox.classList.add('moobi_notificationBox')
            if (options.message) {
                const header = document.createElement('h4')
                header.innerText = 'MOOBI 提提你'
                const message = document.createElement('p')
                message.innerText = options.message
                notificationBox.append(header, message)
            }
            const confirmationButton = document.createElement('button')
            confirmationButton.type = 'button'
            confirmationButton.innerText = '知道了'
            confirmationButton.addEventListener('click', () => {
                overlay.remove()
                if (typeof options.callBack === 'function') options.callBack()
            })
            notificationBox.append(confirmationButton)
            overlay.append(notificationBox)
        }

        document.body.insertAdjacentElement('afterbegin', overlay)
    }

    /** Returns true with the given probability (0-100, clamped). */
    static setProbability = (probability: number): boolean => {
        const percentage = Math.min(100, Math.max(0, Number(probability) || 0))
        return Math.random() * 100 < percentage
    }

    /** Random integer in [min, max] (inclusive). Throws when min > max. */
    static randomNumberFromRange = (min: number, max: number): number => {
        if (min > max) {
            throw new Error("Minimum value cannot be greater than the maximum value.")
        }
        const low = Math.ceil(min)
        const high = Math.floor(max)
        return Math.floor(Math.random() * (high - low + 1)) + low
    }

    /** Overlay wrapping an external element; clicking outside that element closes the overlay. */
    static renderOverlayExternalCover = (options: { externalSection: HTMLElement }): HTMLDivElement => {
        const overlay = document.createElement('div')
        overlay.classList.add('moobi_overLayCover')
        overlay.insertAdjacentElement('beforeend', options.externalSection)
        overlay.addEventListener('click', (evt) => {
            const target = evt.target
            if (target instanceof Node && options.externalSection.contains(target)) return
            overlay.remove()
        })
        document.body.insertAdjacentElement('afterbegin', overlay)
        return overlay
    }

    static removeHtmlTags = (input: string): string => {
        if (typeof input !== 'string') return ''
        return input.replace(/<[^>]*>/g, '')
    }
}


// ---------------------------------------------------------------------------
// Normalized product model (output of the adaptors)
// Prices are in CENTS (same unit as the Shopify cart API and formatShopifyPrice).
// ---------------------------------------------------------------------------

interface ShopifyProductData {
    handle: string,
    images: string[],
    title: string,
    vendor: string,
    price: number,
    compare_at_price?: number | null,
    variants?: ShopifyVariantdata[],
    defaultVariantId: number
    quantity?: number
    url: string
    image: string
    image_X100: string
    image_X200: string
    image_X300: string
    image_X400: string
    image_X600: string
    // --- optional extras (added for /products/{handle}.json) ---
    id?: number
    currency?: string
    tags?: string[]
    productType?: string
}

interface ShopifyVariantdata {
    id: number;
    title: string;
    price: number;
    // featured_image?: string;
    compare_at_price: number | null;
    // --- optional extras ---
    sku?: string | null;
    options?: string[];
    imageId?: number | null;
}

// ---------------------------------------------------------------------------
// /products/{handle}.json response (verified against the live store, 2026-12-06)
// ---------------------------------------------------------------------------

interface ShopifyProductJsonResponse {
    product: ShopifyProductJson
}

interface ShopifyProductJson {
    id: number;
    title: string;
    body_html: string;
    vendor: string;
    product_type: string;
    created_at: string;
    handle: string;
    updated_at: string;
    published_at: string;
    template_suffix: string | null;
    published_scope: string;
    /** Comma-separated, e.g. "All, BEST_PICK, SOFT99" */
    tags: string;
    variants: ShopifyProductJsonVariant[];
    options: ShopifyProductJsonOption[];
    images: ShopifyProductJsonImage[];
    /** Main image; null when the product has no images */
    image: ShopifyProductJsonImage | null;
}

interface ShopifyProductJsonVariant {
    id: number;
    product_id: number;
    title: string;
    /** Decimal string in shop currency, e.g. "139.00" */
    price: string;
    sku: string | null;
    position: number;
    /** Decimal string, or "" / null when unset */
    compare_at_price: string | null;
    fulfillment_service: string;
    inventory_management: string | null;
    option1: string | null;
    option2: string | null;
    option3: string | null;
    created_at: string;
    updated_at: string;
    taxable: boolean;
    barcode: string | null;
    grams: number;
    image_id: number | null;
    weight: number;
    weight_unit: string;
    requires_shipping: boolean;
    quantity_rule?: { min: number, max: number | null, increment: number };
    /** e.g. "HKD" */
    price_currency?: string;
    compare_at_price_currency?: string;
    quantity_price_breaks?: unknown[];
}

interface ShopifyProductJsonOption {
    id: number;
    product_id: number;
    name: string;
    position: number;
    values: string[];
}

interface ShopifyProductJsonImage {
    id: number;
    product_id: number;
    position: number;
    created_at: string;
    updated_at: string;
    alt: string | null;
    width: number;
    height: number;
    src: string;
    variant_ids: number[];
}

// ---------------------------------------------------------------------------
// MoobiProductJsonAdaptor: /products/{handle}.json -> ShopifyProductData
// ---------------------------------------------------------------------------

class MoobiProductJsonAdaptor {
    /** "139.00" -> 13900. Returns null for "", null, undefined or non-numeric values. */
    static priceToCents = (price: string | number | null | undefined): number | null => {
        if (price === null || price === undefined || price === '') return null
        const value = typeof price === 'number' ? price : parseFloat(price)
        return Number.isFinite(value) ? Math.round(value * 100) : null
    }

    static toVariantData = (variant: ShopifyProductJsonVariant): ShopifyVariantdata => {
        return {
            id: variant.id,
            title: variant.title,
            price: MoobiProductJsonAdaptor.priceToCents(variant.price) ?? 0,
            compare_at_price: MoobiProductJsonAdaptor.priceToCents(variant.compare_at_price),
            sku: variant.sku,
            options: [variant.option1, variant.option2, variant.option3].filter((opt): opt is string => typeof opt === 'string'),
            imageId: variant.image_id
        }
    }

    /**
     * Accepts the raw response (`{ product }`) or the inner product object.
     * Returns null when the input is not a product with at least one variant.
     */
    static toProductData = (input: ShopifyProductJsonResponse | ShopifyProductJson | null | undefined): ShopifyProductData | null => {
        const product = input && 'product' in input ? input.product : input
        if (!product || !Array.isArray(product.variants) || product.variants.length === 0) return null

        const variants = product.variants.map(MoobiProductJsonAdaptor.toVariantData)
        const defaultVariant = variants[0]
        const images = (product.images ?? []).map((img) => img.src).filter(Boolean)
        const mainImage = product.image?.src ?? images[0] ?? ''
        const resize = (res: number) => mainImage ? MoobiUtilities.resizeImages(mainImage, res) : ''

        return {
            id: product.id,
            handle: product.handle,
            title: product.title,
            vendor: product.vendor,
            productType: product.product_type,
            tags: product.tags ? product.tags.split(',').map((tag) => tag.trim()).filter(Boolean) : [],
            currency: product.variants[0].price_currency || window.Shopify?.currency?.active,
            price: defaultVariant.price,
            compare_at_price: defaultVariant.compare_at_price,
            variants,
            defaultVariantId: defaultVariant.id,
            url: `/products/${product.handle}`,
            images,
            image: mainImage,
            image_X100: resize(100),
            image_X200: resize(200),
            image_X300: resize(300),
            image_X400: resize(400),
            image_X600: resize(600)
        }
    }
}


/* =============================================================================
 * [LEGACY CODE — OLD THEME] Shopify AJAX API response types + MoobiAdaptors
 * -----------------------------------------------------------------------------
 * Disabled: Shopify AJAX API objects (/products/{handle}.json,
 * /recommendations/products.json, /cart.js, /cart/add.js) change often and
 * these shapes were written for the old theme. Kept for reference only.
 * Known issues if revived:
 *   - adaptorShopifyProductResponseToData: parseInt("189.00") -> 189 (dollars),
 *     but formatShopifyPrice expects cents.
 *   - '.replace(".jpg", ...)' image sizing ignores png/webp (use MoobiUtilities.resizeImages).
 *   - ShopifyGetCartResponse.items and ShopifyAjaxAddCartResponseItem duplicate each other.
 * ShopifyProductData / ShopifyVariantdata moved out (active, see MoobiProductJsonAdaptor).
 * /products/{handle}.json is handled by MoobiProductJsonAdaptor instead of adaptorShopifyProductResponseToData.
 * =============================================================================

interface ShopifyProductResponse {
    id: number;
    title: string;
    body_html: string;
    vendor: string;
    product_type: string;
    created_at: string;
    handle: string;
    updated_at: string;
    published_at: string;
    template_suffix: string;
    published_scope: string;
    tags: string;
    variants: ShopifyProductResponsesVariant[];
    options: ShopifyProductResponsesOption[];
    images: ShopifyProductResponsesImage[];
}

interface ShopifyProductResponsesVariant {
    id: number;
    product_id: number;
    title: string;
    price: string;
    sku: string | null;
    position: number;
    compare_at_price: string | null;
    fulfillment_service: string;
    inventory_management: string;
    option1: string;
    option2: string | null;
    option3: string | null;
    created_at: string;
    updated_at: string;
    taxable: boolean;
    barcode: string | null;
    grams: number;
    image_id: string | null;
    weight: number;
    weight_unit: string;
    requires_shipping: boolean;
}

interface ShopifyProductResponsesOption {
    id: number;
    product_id: number;
    name: string;
    position: number;
    values: string[];
}

interface ShopifyProductResponsesImage {
    id: number;
    product_id: number;
    position: number;
    created_at: string;
    updated_at: string;
    alt: string;
    width: number;
    height: number;
    src: string;
    variant_ids: number[];
}

interface ShopifyRecommendedProductResponse {
    id: number;
    title: string;
    handle: string;
    description: string;
    published_at: string;
    created_at: string;
    vendor: string;
    type: string;
    tags: string[];
    price: number;
    price_min: number;
    price_max: number;
    available: boolean;
    price_varies: boolean;
    compare_at_price: number | null;
    compare_at_price_min: number;
    compare_at_price_max: number;
    compare_at_price_varies: boolean;
    variants: RecommendedVariant[];
    images: string[];
    featured_image: string;
    url: string;
    requires_selling_plan: boolean;
    selling_plan_groups: any[];
}

interface RecommendedVariant {
    id: number;
    title: string;
    option1: string;
    option2: string | null;
    option3: string | null;
    sku: string;
    requires_shipping: boolean;
    taxable: boolean;
    featured_image: RecommendedFeaturedImage;
    available: boolean;
    name: string;
    public_title: string;
    options: string[];
    price: number;
    weight: number;
    compare_at_price: number | null;
    inventory_management: string;
    barcode: string;
    requires_selling_plan: boolean;
    selling_plan_allocations: any[];
}

interface RecommendedFeaturedImage {
    id: number;
    product_id: number;
    position: number;
    created_at: string;
    updated_at: string;
    alt: string;
    width: number;
    height: number;
    src: string;
    variant_ids: number[];
}

interface CardOptions {
    variantSelector: { on: boolean, target?: HTMLElement }
    targetElm: HTMLElement
    renderMap: Map<ProductCardKeys, { identifier: string, attribute: HTMLAttributes }>
}

interface ShopifyGetCartResponse {
    token: string;
    note: string | null;
    attributes: Record<string, unknown>;
    original_total_price: number;
    total_price: number;
    total_discount: number;
    total_weight: number;
    item_count: number;
    items: {
        id: number;
        properties: null;
        quantity: number;
        variant_id: number;
        key: string;
        title: string;
        price: number;
        original_price: number;
        discounted_price: number;
        line_price: number;
        original_line_price: number;
        total_discount: number;
        discounts: any[];
        sku: string;
        grams: number;
        vendor: string;
        taxable: boolean;
        product_id: number;
        product_has_only_default_variant: boolean;
        gift_card: boolean;
        final_price: number;
        final_line_price: number;
        url: string;
        featured_image: {
            aspect_ratio: number;
            alt: string;
            height: number;
            url: string;
            width: number;
        };
        image: string;
        handle: string;
        requires_shipping: boolean;
        product_type: string;
        product_title: string;
        product_description: string;
        variant_title: string | null;
        variant_options: string[];
        options_with_values: {
            name: string;
            value: string;
        }[];
        line_level_discount_allocations: any[];
        line_level_total_discount: number;
    }[];
    requires_shipping: boolean;
    currency: string;
    items_subtotal_price: number;
    cart_level_discount_applications: any[];
}

interface ShopifyAjaxAddCartResponseItem {
    id: number;
    properties: any;
    quantity: number;
    variant_id: number;
    key: string;
    title: string;
    price: number;
    original_price: number;
    discounted_price: number;
    line_price: number;
    original_line_price: number;
    total_discount: number;
    discounts: any[];
    sku: string;
    grams: number;
    vendor: string;
    taxable: boolean;
    product_id: number;
    product_has_only_default_variant: boolean;
    gift_card: boolean;
    final_price: number;
    final_line_price: number;
    url: string;
    featured_image: {
        aspect_ratio: number;
        alt: string;
        height: number;
        url: string;
        width: number;
    };
    image: string;
    handle: string;
    requires_shipping: boolean;
    product_type: string;
    product_title: string;
    product_description: string;
    variant_title: any;
    variant_options: string[];
    options_with_values: { name: string; value: string }[];
    line_level_discount_allocations: any[]
}

type ProductCardKeys = keyof ShopifyProductData
type ProductVariantKeys = keyof ShopifyVariantdata
type HTMLAttributes = 'id' | 'style' | 'width' | 'height' | 'src' | 'disabled' | 'value' | 'placeholder' | 'title' | 'alt' | 'max' | 'min' | 'step' | 'target' | 'rel' | 'href' | 'name' | 'for' | 'type'

class MoobiAdaptors {
    static adaptorShopifyProductResponseToData(response: ShopifyProductResponse) {
        const mainImage = response.images[0].src
        const variantDataArray: ShopifyVariantdata[] = response.variants.map((el) => {
            return {
                id: el.id,
                title: el.title,
                price: parseInt(el.price),
                compare_at_price: el.compare_at_price ? parseInt(el.compare_at_price) : null
            }
        })

        const productData: ShopifyProductData = {
            handle: response.handle,
            compare_at_price: response.variants[0].compare_at_price ? parseInt(response.variants[0].compare_at_price) : null,
            images: response.images.map((el) => { return el.src }),
            price: parseInt(response.variants[0].price),
            title: response.title,
            variants: variantDataArray,
            defaultVariantId: response.variants[0].id,
            vendor: response.vendor,
            url: `/products/${response.handle}`,
            image: mainImage,
            image_X100: mainImage.replace('.jpg', '_x100.jpg'),
            image_X200: mainImage.replace('.jpg', '_x200.jpg'),
            image_X300: mainImage.replace('.jpg', '_x300.jpg'),
            image_X400: mainImage.replace('.jpg', '_x400.jpg'),
            image_X600: mainImage.replace('.jpg', '_x600.jpg')
        }
        return productData
    }

    static adaptorShopifyRecommendedProductResponseToData(response: ShopifyRecommendedProductResponse) {
        const mainImage = response.featured_image
        const variants = response.variants.map((el) => {
            const filteredVariant = { id: el.id, title: el.title, price: el.price, compare_at_price: el.compare_at_price }
            return filteredVariant
        })
        const productData: ShopifyProductData = {
            handle: response.handle,
            compare_at_price: response.variants[0].compare_at_price ? response.variants[0].compare_at_price : undefined,
            images: response.images,
            price: response.variants[0].price,
            title: response.title,
            variants: variants,
            defaultVariantId: response.variants[0].id,
            vendor: response.vendor,
            url: `/products/${response.handle}`,
            image: mainImage,
            image_X100: mainImage.replace('.jpg', '_x100.jpg'),
            image_X200: mainImage.replace('.jpg', '_x200.jpg'),
            image_X300: mainImage.replace('.jpg', '_x300.jpg'),
            image_X400: mainImage.replace('.jpg', '_x400.jpg'),
            image_X600: mainImage.replace('.jpg', '_x600.jpg')
        }
        return productData
    }

    static adaptorShopifyAjaxAddCartResponseToData(response: ShopifyAjaxAddCartResponseItem[]) {
        const dataArray = response.map((el) => {
            const dataObj: ShopifyProductData = {
                handle: el.handle,
                compare_at_price: undefined,
                images: [el.image],
                price: el.price,
                title: el.title,
                variants: undefined,
                defaultVariantId: el.variant_id,
                vendor: el.vendor,
                url: el.url,
                image: el.featured_image.url,
                image_X100: el.featured_image.url.replace('.jpg', '_x100.jpg'),
                image_X200: el.featured_image.url.replace('.jpg', '_x200.jpg'),
                image_X300: el.featured_image.url.replace('.jpg', '_x300.jpg'),
                image_X400: el.featured_image.url.replace('.jpg', '_x400.jpg'),
                image_X600: el.featured_image.url.replace('.jpg', '_x600.jpg')
            }
            return dataObj
        })
        return dataArray
    }
}

 * ========================= [END LEGACY CODE — OLD THEME] ================== */
