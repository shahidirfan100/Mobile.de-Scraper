import assert from 'node:assert/strict';
import test from 'node:test';

import {
    getMobileDeMakeId,
    MOBILE_DE_MAKE_IDS,
    normalizeMakeLookupKey,
    requireMobileDeMakeId,
} from '../src/mobile-de-makes.js';
import {
    applyLocationFilter,
    assertSearchUrlFiltersPreserved,
    buildBaseSearchUrlCandidates,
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

test('rejects unknown text instead of creating a broad userInput search', () => {
    assert.equal(getMobileDeMakeId('not-a-mobile-de-make'), undefined);
    assert.throws(() => requireMobileDeMakeId('not-a-mobile-de-make'), /Unknown Mobile\.de make/);
});

test('builds one exact URL from all structured filters without startUrl', () => {
    const [{ url }] = buildBaseSearchUrlCandidates({
        filters: {
            make: 'BMW',
            model: '10',
            year: '2020:2024',
            price: '10000:30000',
            country: 'DE',
        },
    });
    const parsed = new URL(url);

    assert.equal(parsed.hostname, 'suchen.mobile.de');
    assert.equal(parsed.searchParams.get('ms'), '3500;10;;');
    assert.equal(parsed.searchParams.get('fr'), '2020:2024');
    assert.equal(parsed.searchParams.get('p'), '10000:30000');
    assert.equal(parsed.searchParams.get('cn'), 'DE');
    assert.equal(parsed.searchParams.get('userInput'), null);
    assert.equal(parsed.searchParams.get('pageNumber'), null);
});

test('applies a resolved location radius without touching other filters', () => {
    const url = applyLocationFilter('https://suchen.mobile.de/fahrzeuge/search.html?ms=3500%3B%3B%3B', {
        latitude: 52.5321914,
        longitude: 13.3845571,
        radiusKm: 50,
        label: '10115, Mitte, Berlin',
    });
    const parsed = new URL(url);

    assert.equal(parsed.searchParams.get('ms'), '3500;;;');
    assert.equal(parsed.searchParams.get('ll'), '52.532191,13.384557');
    assert.equal(parsed.searchParams.get('rd'), '50');
    assert.equal(parsed.searchParams.get('gn'), '10115, Mitte, Berlin');
});

test('rejects an invalid location radius', () => {
    assert.throws(
        () =>
            applyLocationFilter('https://suchen.mobile.de/fahrzeuge/search.html', {
                latitude: 52.5,
                longitude: 13.4,
                radiusKm: 501,
            }),
        /radius_km/,
    );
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

test('keeps an exact make from startUrl when only model is supplied', () => {
    const normalized = normalizeSearchUrl(
        'https://suchen.mobile.de/fahrzeuge/search.html?ms=3500%3B%3B%3B&s=Car&vc=Car',
        { model: '10' },
    );
    assert.equal(new URL(normalized).searchParams.get('ms'), '3500;10;;');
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
