"use strict";
/* =============================================================================
 * [LEGACY CODE — OLD THEME] script--moobiElements.ts
 * -----------------------------------------------------------------------------
 * Disabled: these elements target the old (Dawn-based) theme DOM
 * (<cart-notification>, #main-cart-div, old product-card markup) and the legacy
 * Shopify AJAX types/adaptors in script--moobiObjects.ts. They must be rewritten
 * against the Maximize theme (cart drawer, cart:minicart:open events) before use.
 * Not loaded by background-functions.liquid.
 * =============================================================================

declare var gTag_add_to_cartHandler: Function

class AjaxAddToCartButton extends HTMLElement {
    constructor() {
        super();
        const variantid = this.dataset.variantid ? parseInt(this.dataset.variantid) : ''
        const propertyString = this.dataset.property ? this.dataset.property : undefined
        const propertyArray: {key: string, value: string}[] | undefined = propertyString? JSON.parse(propertyString): undefined
        if (!variantid) { this.innerText = '未能加入購物車'; return }
        const self = this

        this.addEventListener('click', async () => {
            try {
                self.showSpinner(this)
                const variantid = this.dataset.variantid ? parseInt(this.dataset.variantid) : ''
                if (!variantid) return
                const response = await moobiQueries.addCartItem([{ variantId: variantid, quantity: 1, property: propertyArray }])
                if (response?.status === 442 || response?.status === 422) {
                    self.hideSpinner(this, '未能加入購物車')
                    return
                }
                self.hideSpinner(this, '已加入購物車')
                const productDataArray = MoobiAdaptors.adaptorShopifyAjaxAddCartResponseToData(response.items)
                CartNotificationModifier.closeNotification()
                const notificationModifier = new CartNotificationModifier(productDataArray)
                gTag_add_to_cartHandler(response.items)
                this.reloadOnCartPage()
            } catch (error) {
                console.log(error)
            }
        });
    }
    private hideSpinner(elm: HTMLElement, innerText: string) {
        setTimeout(() => {
        }, (2000));
        const spinner = elm.querySelector('.loading-overlay__spinner')
        const span = elm.querySelector('span')!
        spinner?.classList.add('hidden')
        span.innerText = innerText
    }
    private showSpinner(elm: HTMLElement) {
        const spinner = elm.querySelector('.loading-overlay__spinner')
        const span = elm.querySelector('span')!
        spinner?.classList.remove('hidden')
        const innerText = span.innerText
        span.innerText = ''
        return innerText
    }
    private reloadOnCartPage() {
        if (window.location.pathname.includes('cart'))
            // window.location.reload()
            moobiQueries.renderMainCart()
    }
}

class MoobiProductCard {
    shopifyProductData: ShopifyProductData
    cardOptions: CardOptions
    constructor(productData: ShopifyProductData, cardOptions: CardOptions) {
        // this.shopifyProductData = {
        //     handle: "",
        //     images: [],
        //     title: "",
        //     vendor: "",
        //     price: 0,
        //     defaultVariantId: 0,
        //     url: "",
        //     image: "",
        //     image_X100: "",
        //     image_X200: "",
        //     image_X300: "",
        //     image_X400: "",
        //     image_X600: ""
        // }
        // console.log(productData)
        // console.log(cardOptions.targetElm)
        this.shopifyProductData = productData
        this.cardOptions = cardOptions
    }

    public createCard() {
        let insertedDataElm = this.insertProductData()
        insertedDataElm = this.initVariantsSelector(insertedDataElm)
        return insertedDataElm
    }

    private initVariantsSelector(elm: HTMLElement) {
        if (this.cardOptions.variantSelector.on) {
            return this.insertVariantSelector(elm)
        } else {
            return elm
        }
    }

    private insertProductData() {
        const options = this.cardOptions
        const data = this.shopifyProductData
        const target = options.targetElm
        const keysArray = Array.from(options.renderMap.keys())
        keysArray.forEach((el) => {
            const identier = options.renderMap.get(el)!.identifier
            const attribute = options.renderMap.get(el)!.attribute
            const subTarget = target.querySelector(identier) as any
            // bypass typecheck to edit attributes
            if (subTarget) {
                let dataValue = data[el]
                // format prices
                if (el.includes('price') && typeof dataValue === 'number') {
                    dataValue = MoobiUtilities.formatShopifyPrice(dataValue)
                }
                // to deal with datasets
                if (attribute.includes('dataset')) {
                    const key = attribute.replace('dataset.', '')
                    subTarget.dataset[key] = dataValue
                } else {
                    if (dataValue) {
                        subTarget[attribute] = dataValue
                    }
                }
            }
        })
        return target
    }

    private insertVariantSelector(target: HTMLElement) {
        if (this.checkVariants()) return target
        const selector = this.createSelectorElm()
        const insertedTarget = this.insertSelectorElm(target, selector)
        return insertedTarget
    }

    private variantSelectorHanlder(idValue: string) {
        // change price
        this.changePriceByVariantId(idValue)
        // change datasetId
        this.changedataSetIdByVariantId(idValue)
    }

    private createSelectorElm() {
        const variants = this.shopifyProductData.variants
        if (!variants) return
        const selector = document.createElement('select')
        const optionsArray = variants.map((el) => {
            const option = document.createElement('option')
            option.value = el.id.toString()
            option.innerText = el.title
            return option
        })
        optionsArray.forEach((el) => {
            selector.insertAdjacentElement('afterbegin', el)
        })
        selector.addEventListener('change', () => {
            const id = selector.value
            this.variantSelectorHanlder.apply(this, [id])
        })
        return selector
    }

    private insertSelectorElm(target: HTMLElement, selector: HTMLElement | undefined) {
        const addButtonIdentifier = this.cardOptions.renderMap.get('defaultVariantId')
        if (!addButtonIdentifier || !selector) { return target }
        const targetElm = target.querySelector(addButtonIdentifier.identifier)! as HTMLElement
        targetElm.insertAdjacentElement('beforebegin', selector)
        return target
    }

    private changePriceByVariantId(idValue: string) {
        const priceIdentifier = this.cardOptions.renderMap.get('price')
        const comparePriceIdentifier = this.cardOptions.renderMap.get('compare_at_price')

        if (!priceIdentifier || !comparePriceIdentifier) return
        const priceElm = this.cardOptions.targetElm.querySelector(priceIdentifier.identifier) as any
        const comparePriceElm = this.cardOptions.targetElm.querySelector(comparePriceIdentifier.identifier) as any

        if (!this.shopifyProductData.variants) return
        const matchingVariant = this.shopifyProductData.variants.filter((el) => {
            if (el.id.toString() === idValue) {
                return true
            }
        })

        const newPrice = { price: matchingVariant[0].price, comparedAt: matchingVariant[0].compare_at_price }

        if (!newPrice) return
        priceElm[priceIdentifier.attribute] = MoobiUtilities.formatShopifyPrice(newPrice.price)
        if (!newPrice.comparedAt) {
            comparePriceElm[comparePriceIdentifier.attribute] = ''
        } else {
            comparePriceElm[comparePriceIdentifier.attribute] = MoobiUtilities.formatShopifyPrice(newPrice.comparedAt)
        }
    }

    private changedataSetIdByVariantId(idValue: string) {
        const addButtonIdentifier = this.cardOptions.renderMap.get('defaultVariantId')
        if (!addButtonIdentifier) return
        const addElm = this.cardOptions.targetElm.querySelector(addButtonIdentifier.identifier) as any
        const key = addButtonIdentifier.attribute.replace('dataset.', '')
        addElm.dataset[key] = idValue
    }

    // checks
    private checkVariants() {
        return (!this.shopifyProductData.variants || this.shopifyProductData.variants.length < 2)
    }

}

class CartNotificationModifier {
    cartNotoficationElm: HTMLElement
    productDataArray: ShopifyProductData[]
    constructor(productDataArray: ShopifyProductData[]) {
        this.productDataArray = productDataArray
        this.cartNotoficationElm = document.querySelector('cart-notification')!
        this.initModification()
    }
    async initModification() {
        const cartItems: ShopifyGetCartResponse = await moobiQueries.getCartItems()
        const dataArray = this.productDataArray
        const clones = dataArray.map((el) => {
            const clone = this.returnNotificationItemClone()
            this.modifyNotificationItemClone(el, clone)
            return clone
        })
        this.clearNotificationItems()
        this.insertModifiedClone(clones)
        this.openNotification()
        this.cleanUpNotification()
        // const renderCart = new RenderCartItems()
    }

    returnNotificationItemClone() {
        const cartNotificationItem = document.createElement('div')
        cartNotificationItem.classList.add('cart-notification-product')

        const imageWrapper = document.createElement('div')
        imageWrapper.classList.add('cart-notification-product__image')
        imageWrapper.classList.add('global-media-settings')
        const image = document.createElement('img')
        image.width = 70
        image.height = 70
        imageWrapper.insertAdjacentElement('beforeend', image)

        const h3 = document.createElement('h3')
        const divElm = document.createElement('div')
        h3.classList.add('cart-notification-product__name')
        h3.classList.add('h4')
        const dl = document.createElement('dl')
        divElm.insertAdjacentElement('beforeend', h3)
        divElm.insertAdjacentElement('beforeend', dl)
        cartNotificationItem.insertAdjacentElement('beforeend', imageWrapper)
        cartNotificationItem.insertAdjacentElement('beforeend', divElm)
        return cartNotificationItem
    }

    modifyNotificationItemClone(productData: ShopifyProductData, clone: HTMLElement) {
        const img = clone.querySelector('img')!
        const title = clone.querySelector('h3')!
        img.src = productData.image_X100
        title.innerText = productData.title
    }

    insertModifiedClone(clones: HTMLElement[]) {
        const header = this.cartNotoficationElm.querySelector('.cart-notification__header')!
        clones.forEach((el) => {
            header.insertAdjacentElement('afterend', el)
        })
    }

    openNotification() {
        const notification = this.cartNotoficationElm as any
        notification.open()
    }

    static openNotification() {
        const notification = document.querySelector('cart-notification')! as any
        notification.open()
    }

    static closeNotification() {
        const notification = document.querySelector('cart-notification')! as any
        notification.close()
    }

    cleanUpNotification() {
        this.observeCartNotificationMutation(this.clearNotificationItems.bind(this))
    }

    observeCartNotificationMutation(handler: Function) {
        const targetNode = document.querySelector('#cart-notification')!;
        const config: MutationObserverInit = { attributes: true, childList: true, subtree: true };
        const observer = new MutationObserver((mutations) => {
            mutations.forEach((mutation) => {
                handler()
                observer.disconnect()
            });
        });
        observer.observe(targetNode, config);
    }

    clearNotificationItems() {
        const items = this.cartNotoficationElm.querySelectorAll('.cart-notification-product')
        items.forEach((el) => {
            if (el.id === 'cart-notification-product') {
                el.innerHTML = ''
            } else {
                el.remove()
            }
        })
    }
}

class BulkAddToCartController {
    button: HTMLButtonElement
    productDataArray: ShopifyProductData[]
    constructor(produtDataArray: ShopifyProductData[], buttonIdentifier: string) {
        this.productDataArray = produtDataArray
        this.button = document.querySelector(buttonIdentifier)!
        this.initBulkAddButton()
    }

    async initBulkAddButton() {
        this.button.addEventListener('click', async () => {
            try {
                this.loadingHandler()
                const response = await this.bulkAddToCart()
                setTimeout(() => {
                    if (response && response.items) {
                        this.loadingCompletedHandler('己加入購物車')
                        const notificationModifier = new CartNotificationModifier(this.productDataArray)
                        gTag_add_to_cartHandler(response.items)
                    } else {
                        console.log(response)
                        this.loadingCompletedHandler('部分貨品暫時售罄，未能加入購物車')
                        this.button.disabled = true
                    }
                }, 150);

            } catch (error) {
                // this.loadingCompletedHandler()
                console.log(error)
                this.loadingCompletedHandler('部分貨品暫時售罄，未能加入購物車')
                this.button.disabled = true
            }
        })
    }

    async bulkAddToCart() {
        const itemsArray = this.productDataArray.map((el) => {
            const item = {
                variantId: el.defaultVariantId,
                quantity: el.quantity || 1
            }
            return item
        })
        const response = await moobiQueries.addCartItem(itemsArray)
        return response
    }

    loadingHandler() {
        const spinner = this.button.querySelector('.loading-overlay__spinner') as HTMLElement | undefined
        if (!spinner) return
        spinner.classList.remove('hidden')
        const span = this.button.querySelector('span')
        if (!span) return
        span.innerText = ''
    }

    loadingCompletedHandler(text: string) {
        const spinner = this.button.querySelector('.loading-overlay__spinner') as HTMLElement | undefined
        if (!spinner) return
        spinner.classList.add('hidden')
        // const span = this.button.querySelector('span')
        // console.log(this.button.innerText)
        // if (!span) return
        this.button.innerText = text
    }
}

customElements.define('ajax-addtocartbutton', AjaxAddToCartButton);

 * ========================= [END LEGACY CODE — OLD THEME] ================== */
