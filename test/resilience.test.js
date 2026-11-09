import assert from 'node:assert/strict';
import test from 'node:test';

import { Impit } from 'impit';

import { createMobileDeClient, MobileDeApiError } from '../src/mobile-de-api.js';

const okBody = JSON.stringify({
    filters: { ms: [{ make: '3500' }] },
    searchResults: { page: 1, numPages: 1, hasNextPage: false, items: [{ id: 1, title: 'x' }] },
});

const htmlResponse = () =>
    new Response('<html>Akamai challenge</html>', { status: 200, headers: { 'content-type': 'text/html' } });

const jsonResponse = (body) => new Response(body, { status: 200, headers: { 'content-type': 'application/json' } });

const withFakeFetch = async (handler, run) => {
    const original = Impit.prototype.fetch;
    Impit.prototype.fetch = handler;
    try {
        return await run();
    } finally {
        Impit.prototype.fetch = original;
    }
};

test('escalates to a proxy when direct responses are challenge pages', async () => {
    let requests = 0;
    let escalated = false;
    let escalateCalls = 0;

    await withFakeFetch(
        async () => {
            requests += 1;
            return escalated ? jsonResponse(okBody) : htmlResponse();
        },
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

            const results = await client.fetchSearch({ searchUrl: 'https://suchen.mobile.de/x' });
            assert.equal(results.items.length, 1);
        },
    );

    assert.equal(escalateCalls, 1);
    assert.ok(requests > 1);
});

test('throws a typed error when direct responses stay blocked', async () => {
    let requests = 0;

    await withFakeFetch(
        async () => {
            requests += 1;
            return new Response('Access Denied', { status: 403, headers: { 'content-type': 'text/html' } });
        },
        async () => {
            const client = createMobileDeClient({ sessionPrefix: 'test' });
            await assert.rejects(
                () => client.fetchSearch({ searchUrl: 'https://suchen.mobile.de/x' }),
                (error) => error instanceof MobileDeApiError && error.kind === 'blocked',
            );
        },
    );

    assert.equal(requests, 10);
});

test('stops requesting details after repeated failures', async () => {
    let requests = 0;

    await withFakeFetch(
        async () => {
            requests += 1;
            return htmlResponse();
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

    assert.equal(requests, 48);
});
