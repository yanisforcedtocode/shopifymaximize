"use strict";
/* =============================================================================
 * script--wiperSearchHepa.ts
 * HEPA King wiper search — instance of the master WiperSearchController.
 * Requires script--wiperSearch.js to be loaded first.
 * The HEPA collection has no "product" value on its documents (key "") and is
 * searched by "model" rather than "code" (as in the previous HEPA controller).
 * ========================================================================== */
const wiperHepaController = new WiperSearchController({
    collection: 'hepaKWiperSearchData',
    queryBy: 'model',
    sectionsId: {
        brandSelect: 'wiperBrandSelector',
        queryTextField: 'wiperModelQueryInput',
        resultsArea: 'wiperSearchResultsArea',
        queriesVP: 'wiperSearchCurrentQueries_vp',
        resultCount: 'wiperResearchResult_count'
    },
    products: {
        '': WiperSearchController.PRODUCTS.hepa
    }
});
