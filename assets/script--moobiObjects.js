"use strict";
/* =============================================================================
 * script--moobiObjects.ts
 * Shared types + MoobiUtilities (global, non-module script).
 * Load order: script--moobiObjects.js -> script--moobiQueries.js
 * (loaded from snippets/background-functions.liquid)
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
// ---------------------------------------------------------------------------
// MoobiUtilities
// ---------------------------------------------------------------------------
class MoobiUtilities {
    constructor() { }
    /**
     * Fetches sections through the Section Rendering API and replaces each target's innerHTML
     * with the innerHTML of `sectionidentifier` inside the rendered section.
     */
    // A static method, not an async arrow field: tsc (es2016) emits a global `var _a` class alias
    // for async static arrow fields, which collides across these non-module scripts.
    static renderSection(sectionQuery) {
        return __awaiter(this, void 0, void 0, function* () {
            if (!Array.isArray(sectionQuery) || sectionQuery.length === 0)
                return;
            const ids = sectionQuery.map((query) => query.sectionID);
            const sectionData = yield moobiQueries.renderSection(ids);
            if (!sectionData || typeof sectionData !== 'object')
                return;
            const parser = new DOMParser();
            sectionQuery.forEach((query) => {
                const target = document.querySelector(query.targetIdentifier);
                const sectionString = sectionData[query.sectionID];
                if (!target || typeof sectionString !== 'string')
                    return;
                const template = parser.parseFromString(sectionString, 'text/html').querySelector(query.sectionidentifier);
                if (!template)
                    return;
                target.innerHTML = template.innerHTML;
            });
        });
    }
}
/** Matches the file extension of an image URL path (ignores ?query / #hash). */
MoobiUtilities.IMAGE_EXT_REGEX = /\.(jpe?g|png|gif|webp|avif)(?=($|[?#]))/i;
/** Inserts `suffix` before the image extension. Returns the url unchanged when no known extension is found. */
MoobiUtilities.insertImageSuffix = (url, suffix) => {
    if (typeof url !== 'string' || !url)
        return url;
    const match = MoobiUtilities.IMAGE_EXT_REGEX.exec(url);
    if (!match)
        return url;
    return url.slice(0, match.index) + suffix + url.slice(match.index);
};
MoobiUtilities.listenToElem = (elm, handlers, type, arg) => {
    if (!elm)
        return;
    elm.addEventListener(type, (evt) => {
        handlers.forEach((handler) => {
            try {
                handler(evt, ...arg);
            }
            catch (err) {
                console.warn('[MoobiUtilities.listenToElem] handler failed', err);
            }
        });
    });
};
MoobiUtilities.wait = (time) => {
    return new Promise((resolve) => setTimeout(resolve, time));
};
/**
 * Formats a Shopify price in cents (e.g. 18900 -> "HK$189.00").
 * Uses the storefront's active currency (window.Shopify.currency.active), falling back to USD.
 */
MoobiUtilities.formatShopifyPrice = (price, currency) => {
    var _a, _b;
    const activeCurrency = currency || ((_b = (_a = window.Shopify) === null || _a === void 0 ? void 0 : _a.currency) === null || _b === void 0 ? void 0 : _b.active) || 'USD';
    const amount = Number(price) / 100;
    if (!Number.isFinite(amount))
        return '';
    try {
        return new Intl.NumberFormat('en-US', { style: 'currency', currency: activeCurrency }).format(amount);
    }
    catch (_c) {
        // invalid currency code
        return new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' }).format(amount);
    }
};
/** Shopify CDN width-based resize: "a.jpg" -> "a_{imgRes}x.jpg". */
MoobiUtilities.resizeImageSrc = (src, imgRes) => {
    return MoobiUtilities.insertImageSuffix(src, `_${imgRes}x`);
};
/** Shopify CDN height-based resize: "a.jpg" -> "a_x{res}.jpg". */
MoobiUtilities.resizeImages = (url, res) => {
    return MoobiUtilities.insertImageSuffix(url, `_x${res}`);
};
MoobiUtilities.bulkInsertElm = (target, subject) => {
    subject.forEach((el) => {
        target.insertAdjacentElement('beforeend', el);
    });
    return target;
};
/**
 * Returns the closest element (self included) with `className`.
 * When none is found, returns the top-most ancestor (same fallback as the previous implementation).
 */
MoobiUtilities.findNearestParentByClass = (item, className) => {
    const match = className ? item.closest(`.${CSS.escape(className)}`) : null;
    if (match)
        return match;
    let top = item;
    while (top.parentElement)
        top = top.parentElement;
    return top;
};
/** Full-screen overlay, optionally with a "MOOBI 提提你" notification box and confirm callback. */
MoobiUtilities.renderOverlayCover = (options) => {
    const overlay = document.createElement('div');
    overlay.classList.add('moobi_overLayCover');
    if (options.notification) {
        const notificationBox = document.createElement('div');
        notificationBox.classList.add('moobi_notificationBox');
        if (options.message) {
            const header = document.createElement('h4');
            header.innerText = 'MOOBI 提提你';
            const message = document.createElement('p');
            message.innerText = options.message;
            notificationBox.append(header, message);
        }
        const confirmationButton = document.createElement('button');
        confirmationButton.type = 'button';
        confirmationButton.innerText = '知道了';
        confirmationButton.addEventListener('click', () => {
            overlay.remove();
            if (typeof options.callBack === 'function')
                options.callBack();
        });
        notificationBox.append(confirmationButton);
        overlay.append(notificationBox);
    }
    document.body.insertAdjacentElement('afterbegin', overlay);
};
/** Returns true with the given probability (0-100, clamped). */
MoobiUtilities.setProbability = (probability) => {
    const percentage = Math.min(100, Math.max(0, Number(probability) || 0));
    return Math.random() * 100 < percentage;
};
/** Random integer in [min, max] (inclusive). Throws when min > max. */
MoobiUtilities.randomNumberFromRange = (min, max) => {
    if (min > max) {
        throw new Error("Minimum value cannot be greater than the maximum value.");
    }
    const low = Math.ceil(min);
    const high = Math.floor(max);
    return Math.floor(Math.random() * (high - low + 1)) + low;
};
/** Overlay wrapping an external element; clicking outside that element closes the overlay. */
MoobiUtilities.renderOverlayExternalCover = (options) => {
    const overlay = document.createElement('div');
    overlay.classList.add('moobi_overLayCover');
    overlay.insertAdjacentElement('beforeend', options.externalSection);
    overlay.addEventListener('click', (evt) => {
        const target = evt.target;
        if (target instanceof Node && options.externalSection.contains(target))
            return;
        overlay.remove();
    });
    document.body.insertAdjacentElement('afterbegin', overlay);
    return overlay;
};
MoobiUtilities.removeHtmlTags = (input) => {
    if (typeof input !== 'string')
        return '';
    return input.replace(/<[^>]*>/g, '');
};
// ---------------------------------------------------------------------------
// MoobiProductJsonAdaptor: /products/{handle}.json -> ShopifyProductData
// ---------------------------------------------------------------------------
class MoobiProductJsonAdaptor {
}
/** "139.00" -> 13900. Returns null for "", null, undefined or non-numeric values. */
MoobiProductJsonAdaptor.priceToCents = (price) => {
    if (price === null || price === undefined || price === '')
        return null;
    const value = typeof price === 'number' ? price : parseFloat(price);
    return Number.isFinite(value) ? Math.round(value * 100) : null;
};
MoobiProductJsonAdaptor.toVariantData = (variant) => {
    var _a;
    return {
        id: variant.id,
        title: variant.title,
        price: (_a = MoobiProductJsonAdaptor.priceToCents(variant.price)) !== null && _a !== void 0 ? _a : 0,
        compare_at_price: MoobiProductJsonAdaptor.priceToCents(variant.compare_at_price),
        sku: variant.sku,
        options: [variant.option1, variant.option2, variant.option3].filter((opt) => typeof opt === 'string'),
        imageId: variant.image_id
    };
};
/**
 * Accepts the raw response (`{ product }`) or the inner product object.
 * Returns null when the input is not a product with at least one variant.
 */
MoobiProductJsonAdaptor.toProductData = (input) => {
    var _a, _b, _c, _d, _e, _f;
    const product = input && 'product' in input ? input.product : input;
    if (!product || !Array.isArray(product.variants) || product.variants.length === 0)
        return null;
    const variants = product.variants.map(MoobiProductJsonAdaptor.toVariantData);
    const defaultVariant = variants[0];
    const images = ((_a = product.images) !== null && _a !== void 0 ? _a : []).map((img) => img.src).filter(Boolean);
    const mainImage = (_d = (_c = (_b = product.image) === null || _b === void 0 ? void 0 : _b.src) !== null && _c !== void 0 ? _c : images[0]) !== null && _d !== void 0 ? _d : '';
    const resize = (res) => mainImage ? MoobiUtilities.resizeImages(mainImage, res) : '';
    return {
        id: product.id,
        handle: product.handle,
        title: product.title,
        vendor: product.vendor,
        productType: product.product_type,
        tags: product.tags ? product.tags.split(',').map((tag) => tag.trim()).filter(Boolean) : [],
        currency: product.variants[0].price_currency || ((_f = (_e = window.Shopify) === null || _e === void 0 ? void 0 : _e.currency) === null || _f === void 0 ? void 0 : _f.active),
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
    };
};
