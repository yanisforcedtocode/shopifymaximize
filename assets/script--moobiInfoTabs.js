"use strict";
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
    constructor() {
        super(...arguments);
        this.initialized = false;
        this.chips = () => Array.from(this.querySelectorAll('button[data-info-chip]'));
        this.panels = () => Array.from(this.querySelectorAll('[data-info-panel]'));
        this.sectionTabs = (root = this) => Array.from(root.querySelectorAll('button[data-info-section]'));
        this.onSectionClick = (event) => {
            const id = event.currentTarget.dataset.infoSection;
            if (id)
                this.selectSection(id);
        };
        /** ARIA tabs keyboard: ←/→ move between a guide's sections, Home/End jump to the first/last. */
        this.onSectionKeydown = (event) => {
            const current = event.currentTarget;
            const group = current.closest('[data-info-sections]');
            if (!group)
                return;
            const tabs = this.sectionTabs(group);
            const index = tabs.indexOf(current);
            const next = {
                ArrowRight: (index + 1) % tabs.length,
                ArrowLeft: (index - 1 + tabs.length) % tabs.length,
                Home: 0,
                End: tabs.length - 1
            };
            if (!(event.key in next))
                return;
            event.preventDefault();
            const target = tabs[next[event.key]];
            if (target === null || target === void 0 ? void 0 : target.dataset.infoSection) {
                this.selectSection(target.dataset.infoSection);
                target.focus();
            }
        };
        /** Mobile row toggle: expands / collapses one section (independent of the desktop tab selection). */
        this.onSectionToggle = (event) => {
            const id = event.currentTarget.dataset.infoSectionToggle;
            if (id)
                this.expandSection(id, event.currentTarget.getAttribute('aria-expanded') !== 'true');
        };
        this.expandSection = (id, expanded) => {
            var _a;
            const toggle = this.querySelector(`button[data-info-section-toggle="${CSS.escape(id)}"]`);
            if (!toggle)
                return;
            toggle.setAttribute('aria-expanded', String(expanded));
            (_a = toggle.closest('[data-info-section-panel]')) === null || _a === void 0 ? void 0 : _a.classList.toggle('is-expanded', expanded);
        };
        /** Selects a guide section: its tab and panel; the other sections of the same guide are hidden. */
        this.selectSection = (id) => {
            const tab = this.querySelector(`button[data-info-section="${CSS.escape(id)}"]`);
            const group = tab === null || tab === void 0 ? void 0 : tab.closest('[data-info-sections]');
            if (!tab || !group)
                return;
            this.sectionTabs(group).forEach((other) => {
                const on = other === tab;
                other.setAttribute('aria-selected', String(on));
                other.tabIndex = on ? 0 : -1;
            });
            group.querySelectorAll('[data-info-section-panel]').forEach((panel) => {
                panel.hidden = panel.dataset.infoSectionPanel !== id;
            });
        };
        this.onChipClick = (event) => {
            const id = event.currentTarget.dataset.infoChip;
            if (id)
                this.selectBrand(id);
        };
        /** Shows the brand's panel and marks its chip; every other panel is hidden. */
        this.selectBrand = (id) => {
            this.chips().forEach((chip) => chip.setAttribute('aria-pressed', String(chip.dataset.infoChip === id)));
            this.panels().forEach((panel) => { panel.hidden = panel.dataset.infoPanel !== id; });
        };
        /** /cart/add links → <moobi-add-to-cart> buttons, labelled with the link text. */
        this.upgradeCartLinks = () => {
            if (typeof MoobiAddToCart === 'undefined')
                return;
            this.querySelectorAll(MoobiInfoTabs.CART_LINK_SELECTOR).forEach((link) => {
                var _a;
                const variantId = MoobiInfoTabs.variantIdFromLink(link);
                if (!variantId)
                    return;
                const button = MoobiAddToCart.create({
                    variantId,
                    label: ((_a = link.textContent) === null || _a === void 0 ? void 0 : _a.trim()) || undefined,
                    buttonStyle: 'secondary',
                    buttonClass: 'moobi-info-tabs__cart'
                });
                link.replaceWith(button);
            });
        };
        /** Theme editor: the selected Info tab block becomes visible. */
        this.onBlockSelect = (event) => {
            const target = event.target;
            if (!target || !this.contains(target))
                return;
            if (target.dataset.infoChip) {
                this.selectBrand(target.dataset.infoChip);
            }
            else if (target.dataset.infoSection) {
                const guide = target.closest('details');
                if (guide)
                    guide.open = true;
                this.selectSection(target.dataset.infoSection);
                this.expandSection(target.dataset.infoSection, true);
            }
            else if (target instanceof HTMLDetailsElement) {
                target.open = true;
            }
        };
    }
    connectedCallback() {
        if (this.initialized)
            return;
        this.initialized = true;
        this.chips().forEach((chip) => chip.addEventListener('click', this.onChipClick));
        this.sectionTabs().forEach((tab) => {
            tab.addEventListener('click', this.onSectionClick);
            tab.addEventListener('keydown', this.onSectionKeydown);
        });
        this.querySelectorAll('button[data-info-section-toggle]')
            .forEach((toggle) => toggle.addEventListener('click', this.onSectionToggle));
        // script--moobiAddToCart.js may run after this script (both deferred, while readyState is
        // already "interactive"): try now, else once every deferred script ran. Upgrading twice is a no-op.
        this.upgradeCartLinks();
        if (typeof MoobiAddToCart === 'undefined') {
            document.addEventListener('DOMContentLoaded', this.upgradeCartLinks, { once: true });
            window.addEventListener('load', this.upgradeCartLinks, { once: true });
        }
        document.addEventListener('shopify:block:select', this.onBlockSelect);
    }
    disconnectedCallback() {
        document.removeEventListener('shopify:block:select', this.onBlockSelect);
    }
}
MoobiInfoTabs.elementName = 'moobi-info-tabs';
MoobiInfoTabs.CART_LINK_SELECTOR = 'a[href*="/cart/add"]';
MoobiInfoTabs.register = () => {
    if (!customElements.get(MoobiInfoTabs.elementName)) {
        customElements.define(MoobiInfoTabs.elementName, MoobiInfoTabs);
    }
};
/** Variant id from a /cart/add?id=… link, '' when there is none. */
MoobiInfoTabs.variantIdFromLink = (link) => {
    try {
        const id = new URL(link.href, window.location.href).searchParams.get('id') || '';
        return /^\d+$/.test(id) ? id : '';
    }
    catch (_a) {
        return '';
    }
};
MoobiInfoTabs.register();
