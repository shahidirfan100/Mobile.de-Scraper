import assert from 'node:assert/strict';
import test from 'node:test';

import {
    decodeNextFlight,
    extractDetailAdFromHtml,
    extractSearchResultsFromHtml,
} from '../src/mobile-de-api.js';

const rscHtml = (...rows) =>
    rows.map((row) => `<script>self.__next_f.push([1,${JSON.stringify(row)}])</script>`).join('');

test('joins the Next.js flight chunks', () => {
    const html = rscHtml('1:"hello"', '2:" world"');
    assert.equal(decodeNextFlight(html), '1:"hello"2:" world"');
});

test('extracts search listings from the SSR flight payload', () => {
    const html = rscHtml(
        '85:["$",null,{"searchResults":{"numResultsTotal":100,"listings":[{"id":1,"attr":{},"make":{"localized":"BMW"}}],"searchId":"abc","pageNumber":2}}]',
    );
    const results = extractSearchResultsFromHtml(html);
    assert.equal(results.page, 2);
    assert.equal(results.numPages, 5);
    assert.equal(results.hasNextPage, true);
    assert.equal(results.searchId, 'abc');
    assert.equal(results.total, 100);
    assert.equal(results.items.length, 1);
});

test('ignores tracking arrays that reuse the searchResults key', () => {
    const html = rscHtml(
        '1:["$",null,{"searchResults":[{"id":"54588315030528"}]}]',
        '2:["$",null,{"searchResults":{"numResultsTotal":20,"listings":[{"id":2}],"pageNumber":1}}]',
    );
    const results = extractSearchResultsFromHtml(html);
    assert.equal(results.items.length, 1);
    assert.equal(results.items[0].id, 2);
    assert.equal(results.hasNextPage, false);
});

test('returns undefined for a blocked page', () => {
    assert.equal(extractSearchResultsFromHtml('<html>Access denied</html>'), undefined);
});

test('extracts a detail listing and resolves the description reference', () => {
    const html = rscHtml(
        '1:["$",null,{"eventScope":"page-vip","listing":{"id":9,"title":"BMW X1","images":[{"uri":"img.classistatic.de/a.jpg"}],"attributes":[{"label":"Farbe","value":"Schwarz"}],"contact":{"name":"Dealer"},"htmlDescription":"$76"}}]',
        '\n76:T20,<b>Beschreibung</b>',
    );
    const ad = extractDetailAdFromHtml(html);
    assert.equal(ad.id, 9);
    assert.equal(ad.contactInfo.name, 'Dealer');
    assert.deepEqual(ad.galleryImages, [{ src: 'img.classistatic.de/a.jpg' }]);
    assert.equal(ad.htmlDescription, '<b>Beschreibung</b>');
});

test('returns undefined for a detail page without listing data', () => {
    assert.equal(extractDetailAdFromHtml(rscHtml('1:["$",null,{}]')), undefined);
});
