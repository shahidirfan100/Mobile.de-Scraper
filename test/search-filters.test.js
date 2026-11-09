import assert from 'node:assert/strict';
import test from 'node:test';

import { getMobileDeMakeId, MOBILE_DE_MAKE_IDS, normalizeMakeLookupKey } from '../src/mobile-de-makes.js';
import {
    assertSearchUrlFiltersPreserved,
    getExactSearchFilterParameters,
    getListingFilterMismatchReason,
    getServerFilterMismatches,
    normalizeSearchUrl,
    withPageNumber,
} from '../src/search-filters.js';

test('contains the complete make catalog discovered from the Mobile.de selector', () => {
    assert.ok(MOBILE_DE_MAKE_IDS.size >= 180);
    assert.equal(getMobileDeMakeId('BMW'), '3500');
    assert.equal(getMobileDeMakeId('ford'), '9000');
    assert.equal(getMobileDeMakeId('Mercedes-Benz'), '17200');
    assert.equal(getMobileDeMakeId('Audi'), '1900');
    assert.equal(getMobileDeMakeId('Volkswagen'), '25200');
    assert.equal(getMobileDeMakeId('Toyota'), '24100');
});

test('normalizes case, accents, punctuation, spacing, and common aliases', () => {
    assert.equal(normalizeMakeLookupKey('Citroën'), 'CITROEN');
    assert.equal(getMobileDeMakeId('citroen'), '5900');
    assert.equal(getMobileDeMakeId('Mercedes Benz'), '17200');
    assert.equal(getMobileDeMakeId('Lynk & Co'), '31934');
    assert.equal(getMobileDeMakeId('VW'), '25200');
    assert.equal(getMobileDeMakeId('SSANG YONG'), '23100');
    assert.equal(getMobileDeMakeId('3500'), '3500');
});

test('leaves unknown make text out of the exact make filter', () => {
    assert.equal(getMobileDeMakeId('not-a-mobile-de-make'), undefined);
});

test('converts a legacy exact text URL into the numeric make filter', () => {
    const normalized = normalizeSearchUrl(
        'https://www.mobile.de/fahrzeuge/search.html?userInput=ford&s=Car&vc=Car&pageNumber=4',
    );
    const parsed = new URL(normalized);

    assert.equal(parsed.hostname, 'suchen.mobile.de');
    assert.equal(parsed.searchParams.get('ms'), '9000;;;');
    assert.equal(parsed.searchParams.get('userInput'), null);
    assert.equal(parsed.searchParams.get('pageNumber'), null);
});

test('adds only pageNumber during pagination', () => {
    const baseUrl = 'https://suchen.mobile.de/fahrzeuge/search.html?ms=3500%3B%3B%3B&ll=52.5%2C13.4&rd=50&cn=DE';
    const pageUrl = new URL(withPageNumber(baseUrl, 2));

    assert.equal(pageUrl.searchParams.get('ms'), '3500;;;');
    assert.equal(pageUrl.searchParams.get('ll'), '52.5,13.4');
    assert.equal(pageUrl.searchParams.get('rd'), '50');
    assert.equal(pageUrl.searchParams.get('cn'), 'DE');
    assert.equal(pageUrl.searchParams.get('pageNumber'), '2');
});

test('reads the exact filter state from a URL', () => {
    const filters = getExactSearchFilterParameters(
        'https://suchen.mobile.de/fahrzeuge/search.html?ms=3500%3B10%3B%3B&ll=52.532191%2C13.384557&rd=50&fr=2020%3A2024&p=10000%3A30000&cn=DE&pageNumber=2',
    );
    assert.equal(filters.makeId, '3500');
    assert.equal(filters.modelId, '10');
    assert.equal(filters.latLong, '52.532191,13.384557');
    assert.equal(filters.radiusKm, '50');
    assert.equal(filters.country, 'DE');
    assert.equal(filters.pageNumber, '2');
});

test('detects a response that ignored the requested filters', () => {
    const problems = getServerFilterMismatches({
        searchResults: {
            page: 1,
            filters: { ms: [{ make: '1900' }], location: { country: 'AT' } },
        },
        searchUrl:
            'https://suchen.mobile.de/fahrzeuge/search.html?ms=3500%3B%3B%3B&ll=52.532191%2C13.384557&rd=50&cn=DE',
    });
    assert.ok(problems.some((problem) => problem.includes('requested make 3500')));
    assert.ok(problems.some((problem) => problem.includes('requested country DE')));
    assert.ok(problems.some((problem) => problem.includes('location radius was not applied')));
});

test('detects a pagination response for the wrong page', () => {
    const problems = getServerFilterMismatches({
        searchResults: { page: 1, filters: {} },
        searchUrl: 'https://suchen.mobile.de/fahrzeuge/search.html?pageNumber=3',
    });
    assert.ok(problems.some((problem) => problem.includes('requested page 3')));
});

test('accepts echoed year and price ranges', () => {
    const problems = getServerFilterMismatches({
        searchResults: {
            page: 1,
            filters: { fr: { min: '2020', max: '2024' }, p: { min: '10000', max: '30000' } },
        },
        searchUrl: 'https://suchen.mobile.de/fahrzeuge/search.html?fr=2020%3A2024&p=10000%3A30000',
    });
    assert.deepEqual(problems, []);
});

test('accepts the single-value price echo shape', () => {
    const problems = getServerFilterMismatches({
        searchResults: { page: 1, filters: { p: { min: '20000' } } },
        searchUrl: 'https://suchen.mobile.de/fahrzeuge/search.html?p=20000',
    });
    assert.deepEqual(problems, []);
});

test('detects a response that ignored the year and price filters', () => {
    const problems = getServerFilterMismatches({
        searchResults: { page: 1, filters: { fr: { min: '', max: '' }, p: { min: '', max: '' } } },
        searchUrl: 'https://suchen.mobile.de/fahrzeuge/search.html?fr=2020%3A2024&p=10000%3A30000',
    });
    assert.ok(problems.some((problem) => problem.includes('requested year 2020:2024 was not applied')));
    assert.ok(problems.some((problem) => problem.includes('requested price 10000:30000 was not applied')));
});

test('filters a listing outside the requested year and price range', () => {
    const searchUrl = 'https://suchen.mobile.de/fahrzeuge/search.html?fr=2020%3A2024&p=10000%3A30000';
    assert.equal(
        getListingFilterMismatchReason({ attr: { yc: '2018' }, price: { grossAmount: 20000 } }, searchUrl),
        'year 2018',
    );
    assert.equal(
        getListingFilterMismatchReason({ attr: { yc: '2022' }, price: { grossAmount: 9000 } }, searchUrl),
        'price 9000',
    );
    assert.equal(
        getListingFilterMismatchReason({ attr: { yc: '2022' }, price: { grossAmount: 20000 } }, searchUrl),
        undefined,
    );
});

test('detects a redirect that drops exact filters', () => {
    assert.throws(
        () =>
            assertSearchUrlFiltersPreserved({
                requestedUrl:
                    'https://suchen.mobile.de/fahrzeuge/search.html?ms=3500%3B%3B%3B&ll=52.5%2C13.4&rd=50&cn=DE',
                actualUrl: 'https://suchen.mobile.de/fahrzeuge/search.html?s=Car&vc=Car',
            }),
        /redirected away from the filtered search URL/,
    );
});

test('detects a pagination redirect to the wrong page', () => {
    assert.throws(
        () =>
            assertSearchUrlFiltersPreserved({
                requestedUrl: 'https://suchen.mobile.de/fahrzeuge/search.html?ms=3500%3B%3B%3B&pageNumber=2',
                actualUrl: 'https://suchen.mobile.de/fahrzeuge/search.html?ms=3500%3B%3B%3B&pageNumber=1',
            }),
        /pageNumber=2/,
    );
});
