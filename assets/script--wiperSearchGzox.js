"use strict";
/* =============================================================================
 * script--wiperSearchGzox.ts
 * SOFT99 G'zox wiper search — instance of the master WiperSearchController.
 * Requires script--wiperSearch.js to be loaded first.
 * ========================================================================== */
const wiperGzoxController = new WiperSearchController({
    collection: 'gzoxWiperSearchData',
    sectionsId: {
        brandSelect: 'wiperBrandSelector',
        queryTextField: 'wiperModelQueryInput',
        resultsArea: 'wiperSearchResultsArea',
        queriesVP: 'wiperSearchCurrentQueries_vp',
        resultCount: 'wiperResearchResult_count'
    },
    products: {
        gZox: WiperSearchController.PRODUCTS.gZox,
        // kept from the previous Gzox controller in case 3M / HEPA rows are added to this collection
        ultimate: WiperSearchController.PRODUCTS.ultimate,
        extreme: WiperSearchController.PRODUCTS.extreme,
        '': WiperSearchController.PRODUCTS.hepa
    }
});
