"use strict";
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
var __awaiter = (this && this.__awaiter) || function (thisArg, _arguments, P, generator) {
    function adopt(value) { return value instanceof P ? value : new P(function (resolve) { resolve(value); }); }
    return new (P || (P = Promise))(function (resolve, reject) {
        function fulfilled(value) { try { step(generator.next(value)); } catch (e) { reject(e); } }
        function rejected(value) { try { step(generator["throw"](value)); } catch (e) { reject(e); } }
        function step(result) { result.done ? resolve(result.value) : adopt(result.value).then(fulfilled, rejected); }
        step((generator = generator.apply(thisArg, _arguments || [])).next());
    });
};
class MoobiFreeShipping extends HTMLElement {
    constructor() {
        super(...arguments);
        /** Aborts a refresh still running when the cart changes again. */
        this.abortController = null;
        this.handleCartUpdate = () => {
            void this.refresh();
        };
        /** Section Rendering URL of the product section, e.g. /products/x?section_id=template--1__main */
        this.sectionUrl = () => {
            const { sectionId, url } = this.dataset;
            if (!sectionId || !url)
                return null;
            const separator = url.includes('?') ? '&' : '?';
            return `${url}${separator}section_id=${encodeURIComponent(sectionId)}`;
        };
        this.refresh = () => __awaiter(this, void 0, void 0, function* () {
            var _a;
            const sectionUrl = this.sectionUrl();
            if (!sectionUrl || !this.id)
                return;
            (_a = this.abortController) === null || _a === void 0 ? void 0 : _a.abort();
            const controller = new AbortController();
            this.abortController = controller;
            try {
                const response = yield fetch(sectionUrl, { signal: controller.signal });
                if (!response.ok)
                    return;
                const html = new DOMParser().parseFromString(yield response.text(), 'text/html');
                const fresh = html.getElementById(this.id);
                if (fresh)
                    this.innerHTML = fresh.innerHTML;
            }
            catch (error) {
                if (error.name !== 'AbortError')
                    console.error('[moobi-free-shipping]', error);
            }
            finally {
                if (this.abortController === controller)
                    this.abortController = null;
            }
        });
    }
    connectedCallback() {
        document.addEventListener(MoobiFreeShipping.cartUpdateEvent(), this.handleCartUpdate);
    }
    disconnectedCallback() {
        var _a;
        document.removeEventListener(MoobiFreeShipping.cartUpdateEvent(), this.handleCartUpdate);
        (_a = this.abortController) === null || _a === void 0 ? void 0 : _a.abort();
    }
}
MoobiFreeShipping.elementName = 'moobi-free-shipping';
MoobiFreeShipping.fallbackCartEvent = 'maximize:cart:updated';
MoobiFreeShipping.cartUpdateEvent = () => typeof CART_EVENT !== 'undefined' && CART_EVENT ? CART_EVENT.cartUpdate : MoobiFreeShipping.fallbackCartEvent;
MoobiFreeShipping.register = () => {
    if (!customElements.get(MoobiFreeShipping.elementName)) {
        customElements.define(MoobiFreeShipping.elementName, MoobiFreeShipping);
    }
};
MoobiFreeShipping.register();
