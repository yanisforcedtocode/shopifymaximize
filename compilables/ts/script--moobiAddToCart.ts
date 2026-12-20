/* =============================================================================
 * script--moobiAddToCart.ts  →  assets/script--moobiAddToCart.js
 * [CUSTOM] <moobi-add-to-cart> — a standalone add-to-cart button for markup built in
 * TypeScript (wiper-search overlay, personalised cards, …) or plain Liquid.
 * Replaces the legacy <ajax-addtocartbutton> (old theme; removed 2026-12-13).
 *
 * Loaded globally from snippets/background-functions.liquid; styles in
 * compilables/scss/moobi-add-to-cart.scss → assets/moobi-add-to-cart.css.
 *
 * Usage (TypeScript):
 *   const button = MoobiAddToCart.create({
 *     variantId: 123456789,
 *     properties: { 'Wiper Adaptor': 'B1' },
 *     closeClosest: '.moobi_overLayCover',
 *   })
 *
 * Usage (Liquid):
 *   <moobi-add-to-cart data-variant-id="{{ variant.id }}" data-properties='{"Wiper Adaptor":"B1"}'></moobi-add-to-cart>
 *   data-button-style="secondary" (buttonStyle) uses the theme's secondary button instead of the primary one.
 *
 * -----------------------------------------------------------------------------
 * Same as xProductForm (assets/product-form.js) — the cart side of an add:
 *   - POST cart/add.js requesting window.xCartHelper.getSectionsToRender(...) in the same call,
 *     then swaps those sections in (cart icon bubble, #CartDrawer / #MainCart__Items, shipping bar).
 *   - Opens the cart drawer, refreshes xCartHelper's item count and dispatches
 *     CART_EVENT.cartUpdate ('maximize:cart:updated'), so every listener runs: free-shipping bar,
 *     drawer upsell, "in cart" quantity on product forms, product recommendations, quick view.
 *   - fetchWrapper.ts sees the cart/add.js call (add-to-cart tracking keeps working).
 *
 * LIMITATIONS vs xProductForm (it has no product <form>, so nothing form-based runs):
 *   - No gift wrapping (#GiftWrappingInput__{formId}).
 *   - No additional-fee items (.additional-fee__card add-ons and the _item_id property link).
 *   - No validation of required custom fields (.customizable-option).
 *   - No variant picker: one fixed variant per button. No availability / pre-order / back-order
 *     state or label — pass a variant you know is purchasable; Shopify's 422 is shown if not.
 *   - No gift card recipient form.
 *   - No pick-up availability.
 *   - No quantity selector (fixed `quantity`, default 1).
 *   - Errors appear under this button (role="alert"), not in xProductForm's error area.
 *   - Without window.xCartHelper (new-cart-helper.js) the cart sections are not re-rendered;
 *     the item is still added and CART_EVENT.cartUpdate is still dispatched.
 * ========================================================================== */

type MoobiAddToCartOptions = {
    /** Variant to add (required). */
    variantId: number | string;
    /** Quantity to add. Default 1. */
    quantity?: number;
    /** Line-item properties, shown in cart / order, e.g. { 'Wiper Adaptor': 'B1' }. */
    properties?: Record<string, string>;
    /** Button text. Default: the theme's "Add to cart" string (window.Maximize.variantStrings.addToCart). */
    label?: string;
    /** Text shown briefly after a successful add. Default '已加入購物車'. */
    addedLabel?: string;
    /** Open the cart drawer after adding. Default true (ignored on the cart page / drawer disabled). */
    openCartDrawer?: boolean;
    /** Selector of an ancestor to remove after adding, e.g. '.moobi_overLayCover' (so the drawer isn't covered). */
    closeClosest?: string;
    /** Extra classes for the inner <button>. */
    buttonClass?: string;
    /** Theme button style: 'primary' (default) or 'secondary' (assets/buttons.css). */
    buttonStyle?: 'primary' | 'secondary';
}

type MoobiAddToCartDetail = {
    variantId: string;
    quantity: number;
    response: unknown;
}

type ShopifyCartAddError = {
    status?: number;
    message?: string;
    description?: string;
}

type CartHelperSection = { id: string; selector: string }

/** window.xCartHelper (assets/new-cart-helper.js) — only the parts used here. */
type MaximizeCartHelper = {
    getSectionsToRender: (sectionId?: string | false) => CartHelperSection[];
    updateCurrentCountItem?: () => void;
}

type MaximizeGlobals = {
    isCartPage?: boolean;
    isEnableCartDrawer?: boolean;
    variantStrings?: { addToCart?: string };
}

interface Window {
    xCartHelper?: MaximizeCartHelper;
    Maximize?: MaximizeGlobals;
}

/** From assets/constants.js / assets/theme.js (classic scripts, global lexical scope). */
declare const CART_EVENT: { cartUpdate: string } | undefined
declare const getSectionInnerHTML: ((html: string, selector?: string) => string | undefined) | undefined

/** <cart-drawer id="CartDrawer"> (assets/cart-drawer.js). */
interface CartDrawerElement extends HTMLElement {
    isOpen?: boolean;
}

class MoobiAddToCart extends HTMLElement {
    static readonly TAG = 'moobi-add-to-cart'
    static readonly ADDED_EVENT = 'moobi:add-to-cart:added'
    static readonly ERROR_EVENT = 'moobi:add-to-cart:error'
    static readonly DEFAULT_LABEL = '加入購物車'
    static readonly DEFAULT_ADDED_LABEL = '已加入購物車'
    static readonly DEFAULT_ERROR = '未能加入購物車，請稍後再試。'
    static readonly ADDED_LABEL_MS = 2000
    static readonly CART_UPDATE_FALLBACK = 'maximize:cart:updated'

    private button: HTMLButtonElement | null = null
    private labelEl: HTMLSpanElement | null = null
    private errorEl: HTMLParagraphElement | null = null
    private busy = false
    private labelTimer: number | undefined

    /** Builds a button from options (sets the data-* attributes the element reads). */
    static create = (options: MoobiAddToCartOptions): MoobiAddToCart => {
        const el = document.createElement(MoobiAddToCart.TAG) as MoobiAddToCart
        el.dataset.variantId = String(options.variantId)
        if (options.quantity) el.dataset.quantity = String(options.quantity)
        if (options.properties && Object.keys(options.properties).length) el.dataset.properties = JSON.stringify(options.properties)
        if (options.label) el.dataset.label = options.label
        if (options.addedLabel) el.dataset.addedLabel = options.addedLabel
        if (options.openCartDrawer === false) el.dataset.openCartDrawer = 'false'
        if (options.closeClosest) el.dataset.closeClosest = options.closeClosest
        if (options.buttonClass) el.dataset.buttonClass = options.buttonClass
        if (options.buttonStyle) el.dataset.buttonStyle = options.buttonStyle
        return el
    }

    static define = (): void => {
        if (!customElements.get(MoobiAddToCart.TAG)) customElements.define(MoobiAddToCart.TAG, MoobiAddToCart)
    }

    connectedCallback(): void {
        if (!this.button) this.render()
    }

    disconnectedCallback(): void {
        window.clearTimeout(this.labelTimer)
    }

    // ----------------------------------------------------------------- options

    private get variantId(): string { return this.dataset.variantId || '' }

    private get quantity(): number { return Math.max(1, parseInt(this.dataset.quantity || '1', 10) || 1) }

    private get properties(): Record<string, string> | undefined {
        if (!this.dataset.properties) return undefined
        try {
            const parsed = JSON.parse(this.dataset.properties)
            return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : undefined
        } catch {
            console.warn('[MoobiAddToCart] data-properties is not a JSON object', this.dataset.properties)
            return undefined
        }
    }

    private get label(): string {
        return this.dataset.label || window.Maximize?.variantStrings?.addToCart || MoobiAddToCart.DEFAULT_LABEL
    }

    // ------------------------------------------------------------------ render

    private render = (): void => {
        const button = document.createElement('button')
        button.type = 'button'
        // Theme button classes (assets/buttons.css) — follows the theme's button settings.
        const style = this.dataset.buttonStyle === 'secondary' ? 'button-secondary' : 'button-primary'
        button.className = `moobi-add-to-cart__button button ${style} rounded-corners-md ${this.dataset.buttonClass || ''}`.trim()
        button.disabled = !this.variantId

        const label = document.createElement('span')
        label.className = 'moobi-add-to-cart__label'
        label.textContent = this.label

        const spinner = document.createElement('span')
        spinner.className = 'moobi-add-to-cart__spinner'
        spinner.setAttribute('aria-hidden', 'true')

        const error = document.createElement('p')
        error.className = 'moobi-add-to-cart__error'
        error.setAttribute('role', 'alert')
        error.hidden = true

        button.append(label, spinner)
        button.addEventListener('click', this.onClick)
        this.replaceChildren(button, error)
        this.button = button
        this.labelEl = label
        this.errorEl = error
    }

    private setBusy = (busy: boolean): void => {
        this.busy = busy
        this.classList.toggle('is-loading', busy)
        this.setAttribute('aria-busy', String(busy))
        if (this.button) this.button.disabled = busy || !this.variantId
    }

    private showError = (message: string): void => {
        if (!this.errorEl) return
        this.errorEl.textContent = message
        this.errorEl.hidden = false
    }

    private clearError = (): void => {
        if (!this.errorEl) return
        this.errorEl.textContent = ''
        this.errorEl.hidden = true
    }

    private flashAdded = (): void => {
        if (!this.labelEl) return
        this.classList.add('is-added')
        this.labelEl.textContent = this.dataset.addedLabel || MoobiAddToCart.DEFAULT_ADDED_LABEL
        window.clearTimeout(this.labelTimer)
        this.labelTimer = window.setTimeout(() => {
            this.classList.remove('is-added')
            if (this.labelEl) this.labelEl.textContent = this.label
        }, MoobiAddToCart.ADDED_LABEL_MS)
    }

    // -------------------------------------------------------------------- cart

    private onClick = (): void => {
        if (!this.busy) this.add()
    }

    /** Same section lookup as xProductForm.handleAddToCart. */
    private cartSectionId = (): string | false => {
        const selector = window.Maximize?.isCartPage ? '#MainCart__Items' : '#CartDrawer'
        return document.querySelector<HTMLElement>(selector)?.dataset.sectionId || false
    }

    private sectionsToRender = (): CartHelperSection[] => {
        try {
            return window.xCartHelper?.getSectionsToRender(this.cartSectionId()) ?? []
        } catch {
            return []
        }
    }

    public add = async (): Promise<boolean> => {
        if (!this.variantId) return false
        this.setBusy(true)
        this.clearError()

        const sections = this.sectionsToRender()
        const body = {
            items: [{ id: Number(this.variantId), quantity: this.quantity, ...(this.properties ? { properties: this.properties } : {}) }],
            sections: sections.map((s) => s.id),
            sections_url: window.location.pathname
        }

        try {
            const root = ((window as any).Shopify?.routes?.root as string | undefined) || '/'
            const response = await fetch(`${root}cart/add.js`, {
                method: 'POST',
                credentials: 'same-origin',
                headers: { 'Content-Type': 'application/json', Accept: 'application/json', 'X-Requested-With': 'XMLHttpRequest' },
                body: JSON.stringify(body)
            })
            const data = await response.json().catch(() => ({}))

            if (!response.ok || (data as ShopifyCartAddError).status) {
                const err = data as ShopifyCartAddError
                this.fail(err.description || err.message || MoobiAddToCart.DEFAULT_ERROR, data)
                return false
            }

            this.renderSections(sections, (data as { sections?: Record<string, string> }).sections)
            this.afterAdd(data)
            return true
        } catch (error) {
            console.warn('[MoobiAddToCart] add failed', error)
            this.fail(MoobiAddToCart.DEFAULT_ERROR, error)
            return false
        } finally {
            this.setBusy(false)
        }
    }

    private renderSections = (sections: CartHelperSection[], rendered: Record<string, string> | undefined): void => {
        if (!rendered || typeof getSectionInnerHTML !== 'function') return
        sections.forEach((section) => {
            const el = document.querySelector(section.selector)
            const html = rendered[section.id]
            if (!el || !html) return
            const inner = getSectionInnerHTML(html, section.selector)
            if (inner !== undefined) el.innerHTML = inner
        })
    }

    /** Mirrors the success branch of xProductForm.handleAddToCart. */
    private afterAdd = (response: unknown): void => {
        const detail: MoobiAddToCartDetail = { variantId: this.variantId, quantity: this.quantity, response }
        this.flashAdded()

        // Close the host overlay first, so the drawer isn't hidden behind it.
        const closeSelector = this.dataset.closeClosest
        if (closeSelector) this.closest(closeSelector)?.remove()

        if (this.dataset.openCartDrawer !== 'false' && !window.Maximize?.isCartPage) {
            const drawer = document.getElementById('CartDrawer') as CartDrawerElement | null
            if (drawer && window.Maximize?.isEnableCartDrawer !== false) {
                drawer.isOpen = true
                document.getElementById('CartDrawer__Wrapper')?.classList.add('is-visible')
            }
        }

        window.xCartHelper?.updateCurrentCountItem?.()
        const cartUpdate = typeof CART_EVENT !== 'undefined' && CART_EVENT ? CART_EVENT.cartUpdate : MoobiAddToCart.CART_UPDATE_FALLBACK
        document.dispatchEvent(new CustomEvent(cartUpdate, { bubbles: true, detail: { isItemCountChanged: true } }))
        // `this` may be detached by closeClosest — dispatch on document as well.
        document.dispatchEvent(new CustomEvent(MoobiAddToCart.ADDED_EVENT, { detail }))
    }

    private fail = (message: string, response: unknown): void => {
        this.showError(message)
        document.dispatchEvent(new CustomEvent(MoobiAddToCart.ERROR_EVENT, {
            detail: { variantId: this.variantId, quantity: this.quantity, message, response }
        }))
    }
}

MoobiAddToCart.define()
