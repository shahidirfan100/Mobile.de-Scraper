import assert from 'node:assert/strict';
import test from 'node:test';

import { hasCustomProxyUrls, isProxyRequested } from '../src/proxy-config.js';

test('recognizes an enabled Apify proxy', () => {
    assert.equal(
        isProxyRequested({ useApifyProxy: true, apifyProxyGroups: ['RESIDENTIAL'], apifyProxyCountry: 'DE' }),
        true,
    );
});

test('recognizes custom proxy URLs separately from Apify proxy settings', () => {
    assert.equal(hasCustomProxyUrls({ proxyUrls: ['http://proxy.example:8000'] }), true);
    assert.equal(hasCustomProxyUrls({ proxyUrls: [] }), false);
    assert.equal(hasCustomProxyUrls({ useApifyProxy: true }), false);
});

test('does not treat a disabled proxy as requested', () => {
    assert.equal(isProxyRequested({ useApifyProxy: false }), false);
});
