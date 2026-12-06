import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import test from 'node:test';

test('a filtered-out copy does not suppress a later matching listing', async () => {
    const entry = new URL('../src/main.js', import.meta.url).href;
    const testStateKey = Symbol.for('mobile-de.fixture');
    const state = { requests: [], rows: [], closeCalls: 0 };
    globalThis[testStateKey] = state;
    const moduleUrl = (source) => `data:text/javascript,${encodeURIComponent(source)}`;
    const modules = {
        apify: moduleUrl(`
          const state = globalThis[Symbol.for('mobile-de.fixture')];
          export const Actor = {
            main: (fn) => fn(),
            getInput: async () => ({
                startUrl: 'https://suchen.mobile.de/fahrzeuge/search.html?ms=3500%3B%3B%3B',
                results_wanted: 3,
                max_pages: 2,
                proxyConfiguration: { useApifyProxy: false },
            }),
            isAtHome: () => false,
            getEnv: () => ({}),
            pushData: async (rows) => state.rows.push(...rows),
          };
          export const log = { debug() {}, info() {}, warning() {} };
        `),
        './mobile-de-api.js': moduleUrl(`
          const state = globalThis[Symbol.for('mobile-de.fixture')];
          export class MobileDeApiError extends Error {}
          export const createMobileDeClient = () => ({
              fetchSearch: async ({ searchUrl }) => {
                  state.requests.push(searchUrl);
                  return state.requests.length === 1
                      ? { items: [{id: 77, title: 'Wrong make', make: 'Audi'}], hasNextPage: true }
                      : { items: [
                          {id: 77, title: 'Matching car', make: 'BMW'},
                          {id: 77, title: 'Duplicate matching car', make: 'BMW'},
                          {id: 78, title: 'Matching car two', make: 'BMW'},
                          {id: 79, title: 'Matching car three', make: 'BMW'},
                        ], hasNextPage: false };
              },
              close: async () => { state.closeCalls += 1; },
          });
        `),
    };
    const hooks = registerHooks({
        resolve(specifier, context, nextResolve) {
            if (context.parentURL === entry && Object.hasOwn(modules, specifier)) {
                return { url: modules[specifier], shortCircuit: true };
            }
            return nextResolve(specifier, context);
        },
    });
    try {
        await import(entry);
        assert.deepEqual(
            state.rows.map((row) => row.listing_id),
            [77, 78, 79],
        );
        assert.deepEqual(
            state.requests.map((url) => new URL(url).searchParams.get('ms')),
            ['3500;;;', '3500;;;'],
        );
        assert.equal(state.closeCalls, 1);
    } finally {
        hooks.deregister();
        delete globalThis[testStateKey];
    }
});
