import assert from 'node:assert/strict';
import test from 'node:test';

import { createMobileDeClient, MobileDeApiError } from '../src/mobile-de-api.js';

const searchHtml = `<script>self.__next_f.push([1,${JSON.stringify(
    '1:["$",null,{"searchResults":{"numResultsTotal":20,"listings":[{"id":1,"title":"x"}],"pageNumber":1}}]',
)}])</script>`;

const htmlResponse = () => ({ status: 200, text: searchHtml });
const blockedResponse = () => ({ status: 403, text: 'Access Denied' });

test('fails fast with a typed error when the request is blocked', async () => {
    let requests = 0;
    const client = createMobileDeClient({
        fetchHtml: async () => {
            requests += 1;
            return blockedResponse();
        },
    });
    await assert.rejects(
        () => client.fetchSearch({ searchUrl: 'https://suchen.mobile.de/fahrzeuge/search.html?id=1' }),
        (error) => error instanceof MobileDeApiError && error.kind === 'blocked',
    );
    assert.equal(requests, 1);
});

test('retries a server error within the attempt budget', async () => {
    let requests = 0;
    const client = createMobileDeClient({
        fetchHtml: async () => {
            requests += 1;
            return requests === 1 ? { status: 502, text: 'bad gateway' } : htmlResponse();
        },
    });
    const results = await client.fetchSearch({ searchUrl: 'https://suchen.mobile.de/fahrzeuge/search.html?id=1' });
    assert.equal(results.items.length, 1);
    assert.equal(requests, 2);
});

test('retries a block when a proxy is configured', async () => {
    let requests = 0;
    const client = createMobileDeClient({
        proxyConfiguration: { newUrl: async () => 'http://user:pass@127.0.0.1:9999' },
        fetchHtml: async () => {
            requests += 1;
            return requests < 3 ? blockedResponse() : htmlResponse();
        },
    });
    const results = await client.fetchSearch({ searchUrl: 'https://suchen.mobile.de/fahrzeuge/search.html?id=1' });
    assert.equal(results.items.length, 1);
    assert.equal(requests, 3);
});
