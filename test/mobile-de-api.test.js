import assert from 'node:assert/strict';
import test from 'node:test';

import { buildApiUrl, extractDetailAd, extractSearchResults, readApiError } from '../src/mobile-de-api.js';

const searchUrl = 'https://suchen.mobile.de/fahrzeuge/search.html?ms=3500%3B%3B%3B';

test('builds the encoded API URL for a search page', () => {
    assert.equal(
        buildApiUrl('www.mobile.de', '/consumer/api/search/srp', searchUrl),
        `https://www.mobile.de/consumer/api/search/srp?url=${encodeURIComponent(searchUrl)}`,
    );
});

test('reads search results from the primary response shape', () => {
    const results = extractSearchResults({
        searchResults: {
            page: 2,
            numPages: 50,
            hasNextPage: true,
            searchId: 'abc',
            filters: { ms: [{ make: '3500' }] },
            items: [{ id: 1 }, { id: 2 }],
        },
    });
    assert.equal(results.page, 2);
    assert.equal(results.numPages, 50);
    assert.equal(results.hasNextPage, true);
    assert.equal(results.searchId, 'abc');
    assert.equal(results.items.length, 2);
    assert.deepEqual(results.filters.ms, [{ make: '3500' }]);
});

test('reads search results from a nested data envelope', () => {
    const results = extractSearchResults({
        data: { searchResults: { total: 100, currentPage: 1, maxPages: 5, ads: [{ id: 9 }] } },
    });
    assert.equal(results.page, 1);
    assert.equal(results.numPages, 5);
    assert.equal(results.hasNextPage, true);
    assert.equal(results.items.length, 1);
});

test('reads the applied filters echoed next to searchResults', () => {
    const results = extractSearchResults({
        filters: { ms: [{ make: '3500' }], location: { country: 'DE' } },
        searchResults: { page: 1, numPages: 1, hasNextPage: false, items: [] },
    });
    assert.deepEqual(results.filters.ms, [{ make: '3500' }]);
    assert.equal(results.filters.location.country, 'DE');
});

test('accepts an empty result page', () => {
    const results = extractSearchResults({ searchResults: { page: 1, numPages: 1, hasNextPage: false, items: [] } });
    assert.deepEqual(results.items, []);
    assert.equal(results.hasNextPage, false);
});

test('returns undefined for HTML or unrelated JSON', () => {
    assert.equal(extractSearchResults({ advertisingConfig: {} }), undefined);
    assert.equal(extractSearchResults('<html></html>'), undefined);
});

test('reads an API error payload', () => {
    assert.equal(
        readApiError({ errors: [{ key: '400', args: ['Missing or invalid client header'] }] }),
        '400, Missing or invalid client header',
    );
    assert.equal(readApiError({ error: 'Not found' }), 'Not found');
    assert.equal(readApiError({}), undefined);
});

test('reads a listing detail payload', () => {
    const ad = extractDetailAd({
        ad: {
            id: 459169843,
            title: 'BMW X1',
            htmlDescription: '<p>Text</p>',
            galleryImages: [],
            attributes: [],
        },
    });
    assert.equal(ad.id, 459169843);
});

test('rejects a detail payload without listing fields', () => {
    assert.equal(extractDetailAd({ ad: { title: 'BMW X1' } }), undefined);
    assert.equal(extractDetailAd({ data: { unrelated: true } }), undefined);
});
