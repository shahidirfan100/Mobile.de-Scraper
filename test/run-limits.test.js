import assert from 'node:assert/strict';
import test from 'node:test';

import { resolveRunLimits } from '../src/run-limits.js';

test('an explicit page limit remains the maximum even for a larger result target', () => {
    assert.deepEqual(resolveRunLimits({ max_pages: 1, results_wanted: 50 }), { maxPages: 1, resultsWanted: 50 });
});

test('omitted and invalid limits keep the defaults, and positive values are capped', () => {
    const defaults = { maxPages: 50, resultsWanted: 20 };
    assert.deepEqual(resolveRunLimits({}), defaults);
    assert.deepEqual(resolveRunLimits({ max_pages: -3, results_wanted: '12.5' }), defaults);
    assert.deepEqual(resolveRunLimits({ max_pages: 51, results_wanted: 2001 }), { maxPages: 50, resultsWanted: 2000 });
});
