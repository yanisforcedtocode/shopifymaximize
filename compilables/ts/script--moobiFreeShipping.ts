/* =============================================================================
 * script--moobiFreeShipping.ts  →  assets/script--moobiFreeShipping.js
 * [CUSTOM] <moobi-free-shipping> — the "free_shipping" block of the buy box
 * (snippets/product-template.liquid, schema in sections/main-product.liquid).
 *
 * The bar itself is the theme's snippets/free-shipping.liquid (threshold: Theme settings →
 * Shipping & delivery → Free shipping). After every cart change (CART_EVENT.cartUpdate: product
 * form, cart drawer, <moobi-add-to-cart>, coupons, …) the product section is re-rendered through
 * the Section Rendering API and this element's content is swapped in — the same pattern as
 * theme.js (xFreeShipping, "quantity in cart"), so the block's own message settings are kept.
 *
 * Markup:
 *   <moobi-free-shipping id="MoobiFreeShipping-{{ block.id }}" data-section-id="{{ section.id }}" data-url="{{ product.url }}">
 *     {% render 'free-shipping', … %}
 *   </moobi-free-shipping>
 *
 * CART_EVENT (assets/constants.js) is declared in script--moobiAddToCart.ts.
 * ========================================================================== */

class MoobiFreeShipping extends HTMLElement {
    static readonly elementName = 'moobi-free-shipping'
    static readonly fallbackCartEvent = 'maximize:cart:updated'

    /** Aborts a refresh still running when the cart changes again. */
    private abortController: AbortController | null = null

    static readonly cartUpdateEvent = (): string =>
        typeof CART_EVENT !== 'undefined' && CART_EVENT ? CART_EVENT.cartUpdate : MoobiFreeShipping.fallbackCartEvent

    static readonly register = (): void => {
        if (!customElements.get(MoobiFreeShipping.elementName)) {
            customElements.define(MoobiFreeShipping.elementName, MoobiFreeShipping)
        }
    }

    connectedCallback(): void {
        document.addEventListener(MoobiFreeShipping.cartUpdateEvent(), this.handleCartUpdate)
    }

    disconnectedCallback(): void {
        document.removeEventListener(MoobiFreeShipping.cartUpdateEvent(), this.handleCartUpdate)
        this.abortController?.abort()
    }

    private readonly handleCartUpdate = (): void => {
        void this.refresh()
    }

    /** Section Rendering URL of the product section, e.g. /products/x?section_id=template--1__main */
    private readonly sectionUrl = (): string | null => {
        const { sectionId, url } = this.dataset
        if (!sectionId || !url) return null
        const separator = url.includes('?') ? '&' : '?'
        return `${url}${separator}section_id=${encodeURIComponent(sectionId)}`
    }

    private readonly refresh = async (): Promise<void> => {
        const sectionUrl = this.sectionUrl()
        if (!sectionUrl || !this.id) return

        this.abortController?.abort()
        const controller = new AbortController()
        this.abortController = controller

        try {
            const response = await fetch(sectionUrl, { signal: controller.signal })
            if (!response.ok) return
            const html = new DOMParser().parseFromString(await response.text(), 'text/html')
            const fresh = html.getElementById(this.id)
            if (fresh) this.innerHTML = fresh.innerHTML
        } catch (error) {
            if ((error as Error).name !== 'AbortError') console.error('[moobi-free-shipping]', error)
        } finally {
            if (this.abortController === controller) this.abortController = null
        }
    }
}

MoobiFreeShipping.register()
