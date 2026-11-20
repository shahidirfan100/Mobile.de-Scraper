import assert from 'node:assert/strict';
import test from 'node:test';

import { Impit } from 'impit';

import { createMobileDeClient, MobileDeApiError } from '../src/mobile-de-api.js';

const searchHtml = `<script>self.__next_f.push([1,${JSON.stringify(
    '1:["$",null,{"searchResults":{"numResultsTotal":20,"listings":[{"id":1,"title":"x"}],"pageNumber":1}}]',
)}])</script>`;
const htmlResponse = () => new Response(searchHtml, { status: 200, headers: { 'content-type': 'text/html' } });

const withFakeFetch = async (handler, run) => {
    const original = Impit.prototype.fetch;
    Impit.prototype.fetch = handler;
    try {
        return await run();
    } finally {
        Impit.prototype.fetch = original;
    }
};

test('escalates to the unblocker proxy when a direct request is blocked', async () => {
    let escalated = false;
    let escalateCalls = 0;
    await withFakeFetch(
        async () =>
            escalated
                ? htmlResponse()
                : new Response('Access Denied', { status: 403, headers: { 'content-type': 'text/html' } }),
        async () => {
            const client = createMobileDeClient({
                sessionPrefix: 'test',
                escalateProxy: async () => {
                    escalateCalls += 1;
                    escalated = true;
                    return {
                        proxyConfiguration: { newUrl: async () => 'http://proxy.invalid:8080' },
                        usesUnblocker: true,
                    };
                },
            });
            const results = await client.fetchSearch({ searchUrl: 'https://suchen.mobile.de/fahrzeuge/search.html?id=1' });
            assert.equal(results.items.length, 1);
        },
    );
    assert.equal(escalateCalls, 1);
});

test('fails fast with a typed error when no proxy can be used', async () => {
    let requests = 0;
    await withFakeFetch(
        async () => {
            requests += 1;
            return new Response('Access Denied', { status: 403, headers: { 'content-type': 'text/html' } });
        },
        async () => {
            const client = createMobileDeClient({ sessionPrefix: 'test' });
            await assert.rejects(
                () => client.fetchSearch({ searchUrl: 'https://suchen.mobile.de/fahrzeuge/search.html?id=1' }),
                (error) =>
                    error instanceof MobileDeApiError &&
                    error.kind === 'blocked' &&
                    /UNBLOCKER/.test(error.message),
            );
        },
    );
    assert.equal(requests, 1);
});

test('retries a server error within the attempt budget', async () => {
    let requests = 0;
    await withFakeFetch(
        async () => {
            requests += 1;
            return requests === 1
                ? new Response('bad gateway', { status: 502 })
                : htmlResponse();
        },
        async () => {
            const client = createMobileDeClient({ sessionPrefix: 'test' });
            const results = await client.fetchSearch({ searchUrl: 'https://suchen.mobile.de/fahrzeuge/search.html?id=1' });
            assert.equal(results.items.length, 1);
        },
    );
    assert.equal(requests, 2);
});

test('stops requesting details after repeated failures', async () => {
    let requests = 0;
    await withFakeFetch(
        async () => {
            requests += 1;
            return new Response('Access Denied', { status: 403, headers: { 'content-type': 'text/html' } });
        },
        async () => {
            const client = createMobileDeClient({ sessionPrefix: 'test' });
            for (let index = 0; index < 8; index += 1) {
                await client.fetchDetail({
                    listingUrl: `https://suchen.mobile.de/fahrzeuge/details.html?id=${index}`,
                });
            }
        },
    );
    assert.equal(requests, 6);
});
