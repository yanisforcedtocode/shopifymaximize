"use strict";
/* =============================================================================
 * script--wiperSearch3M.ts
 * 3M Ultimate / Extreme wiper search — instance of the master WiperSearchController.
 * (Previously created at the bottom of script--wiperSearch.ts.)
 * Requires script--wiperSearch.js to be loaded first.
 * ========================================================================== */
const wiperController = new WiperSearchController({
    collection: 'wiperSearchData',
    sectionsId: {
        brandSelect: 'wiperBrandSelector',
        queryTextField: 'wiperModelQueryInput',
        resultsArea: 'wiperSearchResultsArea',
        queriesVP: 'wiperSearchCurrentQueries_vp',
        resultCount: 'wiperResearchResult_count'
    },
    products: {
        ultimate: WiperSearchController.PRODUCTS.ultimate,
        extreme: WiperSearchController.PRODUCTS.extreme
    }
});
