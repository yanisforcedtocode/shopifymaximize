/* =============================================================================
 * script--moobiInfoTabs.ts  →  assets/script--moobiInfoTabs.js
 * [CUSTOM] <moobi-info-tabs> — the "Info tabs" group of sections/product-details.liquid
 * (markup: snippets/moobi-info-tabs.liquid, styles: compilables/scss/moobi-info-tabs.scss).
 *
 *   - Brand chips: one colour-table panel at a time (aria-pressed on the chip, hidden on the panels).
 *     Guides are native <details>, so they need no script.
 *   - Guide sections: ARIA tabs inside a guide (click, ←/→/Home/End), one panel at a time.
 *     Mobile (CSS): the tabs are hidden and each section is a row, collapsed on load;
 *     its toggle button sets .is-expanded on the panel.
 *   - Colour tables: every <a href="/cart/add?id=…"> becomes a <moobi-add-to-cart> (AJAX add +
 *     cart drawer, secondary button style). Without script--moobiAddToCart.js the plain links stay
 *     and still work (they go to the cart page).
 *   - Theme editor: selecting an Info tab block opens its guide or shows its brand panel.
 *
 * Markup:
 *   <moobi-info-tabs>
 *     <details data-info-tab="{{ block.id }}">…                                     (guides)
 *       <div data-info-sections>
 *         <button role="tab" data-info-section="{{ block.id }}" aria-selected>…</button>
 *         <div role="tabpanel" data-info-section-panel="{{ block.id }}" hidden>…</div>
 *       </div>
 *     </details>
 *     <button data-info-chip="{{ block.id }}" aria-pressed aria-controls>…</button> (brand chips)
 *     <div data-info-panel="{{ block.id }}" hidden>…</div>                          (brand panels)
 *   </moobi-info-tabs>
 * ========================================================================== */

class MoobiInfoTabs extends HTMLElement {
    static readonly elementName = 'moobi-info-tabs'
    static readonly CART_LINK_SELECTOR = 'a[href*="/cart/add"]'

    private initialized = false

    static readonly register = (): void => {
        if (!customElements.get(MoobiInfoTabs.elementName)) {
            customElements.define(MoobiInfoTabs.elementName, MoobiInfoTabs)
        }
    }

    connectedCallback(): void {
        if (this.initialized) return
        this.initialized = true
        this.chips().forEach((chip) => chip.addEventListener('click', this.onChipClick))
        this.sectionTabs().forEach((tab) => {
            tab.addEventListener('click', this.onSectionClick)
            tab.addEventListener('keydown', this.onSectionKeydown)
        })
        this.querySelectorAll<HTMLButtonElement>('button[data-info-section-toggle]')
            .forEach((toggle) => toggle.addEventListener('click', this.onSectionToggle))
        // script--moobiAddToCart.js may run after this script (both deferred, while readyState is
        // already "interactive"): try now, else once every deferred script ran. Upgrading twice is a no-op.
        this.upgradeCartLinks()
        if (typeof MoobiAddToCart === 'undefined') {
            document.addEventListener('DOMContentLoaded', this.upgradeCartLinks, { once: true })
            window.addEventListener('load', this.upgradeCartLinks, { once: true })
        }
        document.addEventListener('shopify:block:select', this.onBlockSelect)
    }

    disconnectedCallback(): void {
        document.removeEventListener('shopify:block:select', this.onBlockSelect)
    }

    private chips = (): HTMLButtonElement[] =>
        Array.from(this.querySelectorAll<HTMLButtonElement>('button[data-info-chip]'))

    private panels = (): HTMLElement[] =>
        Array.from(this.querySelectorAll<HTMLElement>('[data-info-panel]'))

    private sectionTabs = (root: ParentNode = this): HTMLButtonElement[] =>
        Array.from(root.querySelectorAll<HTMLButtonElement>('button[data-info-section]'))

    private readonly onSectionClick = (event: Event): void => {
        const id = (event.currentTarget as HTMLElement).dataset.infoSection
        if (id) this.selectSection(id)
    }

    /** ARIA tabs keyboard: ←/→ move between a guide's sections, Home/End jump to the first/last. */
    private readonly onSectionKeydown = (event: KeyboardEvent): void => {
        const current = event.currentTarget as HTMLButtonElement
        const group = current.closest<HTMLElement>('[data-info-sections]')
        if (!group) return
        const tabs = this.sectionTabs(group)
        const index = tabs.indexOf(current)
        const next: Record<string, number> = {
            ArrowRight: (index + 1) % tabs.length,
            ArrowLeft: (index - 1 + tabs.length) % tabs.length,
            Home: 0,
            End: tabs.length - 1
        }
        if (!(event.key in next)) return
        event.preventDefault()
        const target = tabs[next[event.key]]
        if (target?.dataset.infoSection) {
            this.selectSection(target.dataset.infoSection)
            target.focus()
        }
    }

    /** Mobile row toggle: expands / collapses one section (independent of the desktop tab selection). */
    private readonly onSectionToggle = (event: Event): void => {
        const id = (event.currentTarget as HTMLElement).dataset.infoSectionToggle
        if (id) this.expandSection(id, (event.currentTarget as HTMLElement).getAttribute('aria-expanded') !== 'true')
    }

    public expandSection = (id: string, expanded: boolean): void => {
        const toggle = this.querySelector<HTMLButtonElement>(`button[data-info-section-toggle="${CSS.escape(id)}"]`)
        if (!toggle) return
        toggle.setAttribute('aria-expanded', String(expanded))
        toggle.closest<HTMLElement>('[data-info-section-panel]')?.classList.toggle('is-expanded', expanded)
    }

    /** Selects a guide section: its tab and panel; the other sections of the same guide are hidden. */
    public selectSection = (id: string): void => {
        const tab = this.querySelector<HTMLButtonElement>(`button[data-info-section="${CSS.escape(id)}"]`)
        const group = tab?.closest<HTMLElement>('[data-info-sections]')
        if (!tab || !group) return
        this.sectionTabs(group).forEach((other) => {
            const on = other === tab
            other.setAttribute('aria-selected', String(on))
            other.tabIndex = on ? 0 : -1
        })
        group.querySelectorAll<HTMLElement>('[data-info-section-panel]').forEach((panel) => {
            panel.hidden = panel.dataset.infoSectionPanel !== id
        })
    }

    private readonly onChipClick = (event: Event): void => {
        const id = (event.currentTarget as HTMLElement).dataset.infoChip
        if (id) this.selectBrand(id)
    }

    /** Shows the brand's panel and marks its chip; every other panel is hidden. */
    public selectBrand = (id: string): void => {
        this.chips().forEach((chip) => chip.setAttribute('aria-pressed', String(chip.dataset.infoChip === id)))
        this.panels().forEach((panel) => { panel.hidden = panel.dataset.infoPanel !== id })
    }

    /** Variant id from a /cart/add?id=… link, '' when there is none. */
    static readonly variantIdFromLink = (link: HTMLAnchorElement): string => {
        try {
            const id = new URL(link.href, window.location.href).searchParams.get('id') || ''
            return /^\d+$/.test(id) ? id : ''
        } catch {
            return ''
        }
    }

    /** /cart/add links → <moobi-add-to-cart> buttons, labelled with the link text. */
    private readonly upgradeCartLinks = (): void => {
        if (typeof MoobiAddToCart === 'undefined') return
        this.querySelectorAll<HTMLAnchorElement>(MoobiInfoTabs.CART_LINK_SELECTOR).forEach((link) => {
            const variantId = MoobiInfoTabs.variantIdFromLink(link)
            if (!variantId) return
            const button = MoobiAddToCart.create({
                variantId,
                label: link.textContent?.trim() || undefined,
                buttonStyle: 'secondary',
                buttonClass: 'moobi-info-tabs__cart'
            })
            link.replaceWith(button)
        })
    }

    /** Theme editor: the selected Info tab block becomes visible. */
    private readonly onBlockSelect = (event: Event): void => {
        const target = event.target as HTMLElement | null
        if (!target || !this.contains(target)) return
        if (target.dataset.infoChip) {
            this.selectBrand(target.dataset.infoChip)
        } else if (target.dataset.infoSection) {
            const guide = target.closest<HTMLDetailsElement>('details')
            if (guide) guide.open = true
            this.selectSection(target.dataset.infoSection)
            this.expandSection(target.dataset.infoSection, true)
        } else if (target instanceof HTMLDetailsElement) {
            target.open = true
        }
    }
}

MoobiInfoTabs.register()
