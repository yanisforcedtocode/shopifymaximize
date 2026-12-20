"use strict";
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
var __awaiter = (this && this.__awaiter) || function (thisArg, _arguments, P, generator) {
    function adopt(value) { return value instanceof P ? value : new P(function (resolve) { resolve(value); }); }
    return new (P || (P = Promise))(function (resolve, reject) {
        function fulfilled(value) { try { step(generator.next(value)); } catch (e) { reject(e); } }
        function rejected(value) { try { step(generator["throw"](value)); } catch (e) { reject(e); } }
        function step(result) { result.done ? resolve(result.value) : adopt(result.value).then(fulfilled, rejected); }
        step((generator = generator.apply(thisArg, _arguments || [])).next());
    });
};
class MoobiAddToCart extends HTMLElement {
    constructor() {
        super(...arguments);
        this.button = null;
        this.labelEl = null;
        this.errorEl = null;
        this.busy = false;
        // ------------------------------------------------------------------ render
        this.render = () => {
            const button = document.createElement('button');
            button.type = 'button';
            // Theme button classes (assets/buttons.css) — follows the theme's button settings.
            const style = this.dataset.buttonStyle === 'secondary' ? 'button-secondary' : 'button-primary';
            button.className = `moobi-add-to-cart__button button ${style} rounded-corners-md ${this.dataset.buttonClass || ''}`.trim();
            button.disabled = !this.variantId;
            const label = document.createElement('span');
            label.className = 'moobi-add-to-cart__label';
            label.textContent = this.label;
            const spinner = document.createElement('span');
            spinner.className = 'moobi-add-to-cart__spinner';
            spinner.setAttribute('aria-hidden', 'true');
            const error = document.createElement('p');
            error.className = 'moobi-add-to-cart__error';
            error.setAttribute('role', 'alert');
            error.hidden = true;
            button.append(label, spinner);
            button.addEventListener('click', this.onClick);
            this.replaceChildren(button, error);
            this.button = button;
            this.labelEl = label;
            this.errorEl = error;
        };
        this.setBusy = (busy) => {
            this.busy = busy;
            this.classList.toggle('is-loading', busy);
            this.setAttribute('aria-busy', String(busy));
            if (this.button)
                this.button.disabled = busy || !this.variantId;
        };
        this.showError = (message) => {
            if (!this.errorEl)
                return;
            this.errorEl.textContent = message;
            this.errorEl.hidden = false;
        };
        this.clearError = () => {
            if (!this.errorEl)
                return;
            this.errorEl.textContent = '';
            this.errorEl.hidden = true;
        };
        this.flashAdded = () => {
            if (!this.labelEl)
                return;
            this.classList.add('is-added');
            this.labelEl.textContent = this.dataset.addedLabel || MoobiAddToCart.DEFAULT_ADDED_LABEL;
            window.clearTimeout(this.labelTimer);
            this.labelTimer = window.setTimeout(() => {
                this.classList.remove('is-added');
                if (this.labelEl)
                    this.labelEl.textContent = this.label;
            }, MoobiAddToCart.ADDED_LABEL_MS);
        };
        // -------------------------------------------------------------------- cart
        this.onClick = () => {
            if (!this.busy)
                this.add();
        };
        /** Same section lookup as xProductForm.handleAddToCart. */
        this.cartSectionId = () => {
            var _a, _b;
            const selector = ((_a = window.Maximize) === null || _a === void 0 ? void 0 : _a.isCartPage) ? '#MainCart__Items' : '#CartDrawer';
            return ((_b = document.querySelector(selector)) === null || _b === void 0 ? void 0 : _b.dataset.sectionId) || false;
        };
        this.sectionsToRender = () => {
            var _a, _b;
            try {
                return (_b = (_a = window.xCartHelper) === null || _a === void 0 ? void 0 : _a.getSectionsToRender(this.cartSectionId())) !== null && _b !== void 0 ? _b : [];
            }
            catch (_c) {
                return [];
            }
        };
        this.add = () => __awaiter(this, void 0, void 0, function* () {
            var _a, _b;
            if (!this.variantId)
                return false;
            this.setBusy(true);
            this.clearError();
            const sections = this.sectionsToRender();
            const body = {
                items: [Object.assign({ id: Number(this.variantId), quantity: this.quantity }, (this.properties ? { properties: this.properties } : {}))],
                sections: sections.map((s) => s.id),
                sections_url: window.location.pathname
            };
            try {
                const root = ((_b = (_a = window.Shopify) === null || _a === void 0 ? void 0 : _a.routes) === null || _b === void 0 ? void 0 : _b.root) || '/';
                const response = yield fetch(`${root}cart/add.js`, {
                    method: 'POST',
                    credentials: 'same-origin',
                    headers: { 'Content-Type': 'application/json', Accept: 'application/json', 'X-Requested-With': 'XMLHttpRequest' },
                    body: JSON.stringify(body)
                });
                const data = yield response.json().catch(() => ({}));
                if (!response.ok || data.status) {
                    const err = data;
                    this.fail(err.description || err.message || MoobiAddToCart.DEFAULT_ERROR, data);
                    return false;
                }
                this.renderSections(sections, data.sections);
                this.afterAdd(data);
                return true;
            }
            catch (error) {
                console.warn('[MoobiAddToCart] add failed', error);
                this.fail(MoobiAddToCart.DEFAULT_ERROR, error);
                return false;
            }
            finally {
                this.setBusy(false);
            }
        });
        this.renderSections = (sections, rendered) => {
            if (!rendered || typeof getSectionInnerHTML !== 'function')
                return;
            sections.forEach((section) => {
                const el = document.querySelector(section.selector);
                const html = rendered[section.id];
                if (!el || !html)
                    return;
                const inner = getSectionInnerHTML(html, section.selector);
                if (inner !== undefined)
                    el.innerHTML = inner;
            });
        };
        /** Mirrors the success branch of xProductForm.handleAddToCart. */
        this.afterAdd = (response) => {
            var _a, _b, _c, _d, _e, _f;
            const detail = { variantId: this.variantId, quantity: this.quantity, response };
            this.flashAdded();
            // Close the host overlay first, so the drawer isn't hidden behind it.
            const closeSelector = this.dataset.closeClosest;
            if (closeSelector)
                (_a = this.closest(closeSelector)) === null || _a === void 0 ? void 0 : _a.remove();
            if (this.dataset.openCartDrawer !== 'false' && !((_b = window.Maximize) === null || _b === void 0 ? void 0 : _b.isCartPage)) {
                const drawer = document.getElementById('CartDrawer');
                if (drawer && ((_c = window.Maximize) === null || _c === void 0 ? void 0 : _c.isEnableCartDrawer) !== false) {
                    drawer.isOpen = true;
                    (_d = document.getElementById('CartDrawer__Wrapper')) === null || _d === void 0 ? void 0 : _d.classList.add('is-visible');
                }
            }
            (_f = (_e = window.xCartHelper) === null || _e === void 0 ? void 0 : _e.updateCurrentCountItem) === null || _f === void 0 ? void 0 : _f.call(_e);
            const cartUpdate = typeof CART_EVENT !== 'undefined' && CART_EVENT ? CART_EVENT.cartUpdate : MoobiAddToCart.CART_UPDATE_FALLBACK;
            document.dispatchEvent(new CustomEvent(cartUpdate, { bubbles: true, detail: { isItemCountChanged: true } }));
            // `this` may be detached by closeClosest — dispatch on document as well.
            document.dispatchEvent(new CustomEvent(MoobiAddToCart.ADDED_EVENT, { detail }));
        };
        this.fail = (message, response) => {
            this.showError(message);
            document.dispatchEvent(new CustomEvent(MoobiAddToCart.ERROR_EVENT, {
                detail: { variantId: this.variantId, quantity: this.quantity, message, response }
            }));
        };
    }
    connectedCallback() {
        if (!this.button)
            this.render();
    }
    disconnectedCallback() {
        window.clearTimeout(this.labelTimer);
    }
    // ----------------------------------------------------------------- options
    get variantId() { return this.dataset.variantId || ''; }
    get quantity() { return Math.max(1, parseInt(this.dataset.quantity || '1', 10) || 1); }
    get properties() {
        if (!this.dataset.properties)
            return undefined;
        try {
            const parsed = JSON.parse(this.dataset.properties);
            return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : undefined;
        }
        catch (_a) {
            console.warn('[MoobiAddToCart] data-properties is not a JSON object', this.dataset.properties);
            return undefined;
        }
    }
    get label() {
        var _a, _b;
        return this.dataset.label || ((_b = (_a = window.Maximize) === null || _a === void 0 ? void 0 : _a.variantStrings) === null || _b === void 0 ? void 0 : _b.addToCart) || MoobiAddToCart.DEFAULT_LABEL;
    }
}
MoobiAddToCart.TAG = 'moobi-add-to-cart';
MoobiAddToCart.ADDED_EVENT = 'moobi:add-to-cart:added';
MoobiAddToCart.ERROR_EVENT = 'moobi:add-to-cart:error';
MoobiAddToCart.DEFAULT_LABEL = '加入購物車';
MoobiAddToCart.DEFAULT_ADDED_LABEL = '已加入購物車';
MoobiAddToCart.DEFAULT_ERROR = '未能加入購物車，請稍後再試。';
MoobiAddToCart.ADDED_LABEL_MS = 2000;
MoobiAddToCart.CART_UPDATE_FALLBACK = 'maximize:cart:updated';
/** Builds a button from options (sets the data-* attributes the element reads). */
MoobiAddToCart.create = (options) => {
    const el = document.createElement(MoobiAddToCart.TAG);
    el.dataset.variantId = String(options.variantId);
    if (options.quantity)
        el.dataset.quantity = String(options.quantity);
    if (options.properties && Object.keys(options.properties).length)
        el.dataset.properties = JSON.stringify(options.properties);
    if (options.label)
        el.dataset.label = options.label;
    if (options.addedLabel)
        el.dataset.addedLabel = options.addedLabel;
    if (options.openCartDrawer === false)
        el.dataset.openCartDrawer = 'false';
    if (options.closeClosest)
        el.dataset.closeClosest = options.closeClosest;
    if (options.buttonClass)
        el.dataset.buttonClass = options.buttonClass;
    if (options.buttonStyle)
        el.dataset.buttonStyle = options.buttonStyle;
    return el;
};
MoobiAddToCart.define = () => {
    if (!customElements.get(MoobiAddToCart.TAG))
        customElements.define(MoobiAddToCart.TAG, MoobiAddToCart);
};
MoobiAddToCart.define();
